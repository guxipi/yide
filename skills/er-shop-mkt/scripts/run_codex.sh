#!/usr/bin/env bash
# Run one prompt file through codex image_gen and verify refs and order text reached the image model.
# usage: bash run_codex.sh <work_dir> <name> <expected_ref_count>
#   work_dir holds p_<name>.txt (from mkprompt.py); image lands in work_dir/img/<name>.png, log in work_dir/log_<name>.txt
# Run with run_in_background. Up to 3 at once is fine on the fast path (it starts no sandbox process; 3 in parallel measured 2026-12-23);
# the old path stays one at a time (parallel codex exec jams the Windows sandbox, see codex-executor sec 2). Never pipe Chinese through PowerShell.
# stdin is closed (< /dev/null): without it a backgrounded codex exec can sit on "Reading additional input from stdin..." forever (2026-11-23).
#   model: env CODEX_MODEL, default gpt-6.1-sol. Which piece uses which model is stated once in skills/ai-routing/SKILL.md (sec 2 and 8); keep this default in step with it.
set -u
W="$1"; N="$2"; R="$3"
MODEL="${CODEX_MODEL:-gpt-6.1-sol}"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$W" || exit 2
# style lint before spending a call (er-image-gen): geometry words, length, negations, drawing-manner anchor, raw 3D refs.
# Final-look orders (with HOW IT IS DRAWN) only get reminders printed and still go out; STYLE_LINT=strict makes those findings block.
# Exploration orders (no HOW IT IS DRAWN) skip the style checks. More than 5 refs always blocks.
# Paint-over / four-view / cut / green-screen object jobs are skipped by the lint itself. STYLE_LINT=0 bypasses (say why in the report).
if [ "${STYLE_LINT:-1}" != "0" ]; then
  PYTHONIOENCODING=utf-8 py -3 "$HERE/../../er-image-gen/scripts/style_lint.py" "p_$N.txt" || { echo "REJECT $N: style lint failed, fix the prompt (no codex call made)"; exit 3; }
fi
# Fast path (2026-12-23): codex_img.py starts codex slim, has the cell read the prompt from a file and takes the image the moment it lands.
# About 10 s around image_gen instead of 65 s. It checks references and prompt itself and appends one line per image to timing.jsonl.
# Exit 4 = the order has no standard header paragraph: fall through to the old path below. CODEX_IMG_LEGACY=1 forces the old path.
if [ "${CODEX_IMG_LEGACY:-0}" != "1" ]; then
  PYTHONIOENCODING=utf-8 py -3 "$HERE/codex_img.py" . "$N" "$R"; rc=$?
  [ "$rc" != "4" ] && exit "$rc"
fi
codex exec --skip-git-repo-check --enable skip_host_skill_discovery -m "$MODEL" -C "$(cygpath -m "$PWD" 2>/dev/null || pwd)" \
  "$(cat "p_$N.txt")" < /dev/null > "log_$N.txt" 2>&1
PYTHONIOENCODING=utf-8 py -3 "$HERE/check_rollout.py" "log_$N.txt" "$R" || { echo "REJECT $N: refs not passed, order text rewritten or skill loaded, rerun"; exit 1; }
[ -f "img/$N.png" ] || { echo "REJECT $N: no image saved"; exit 1; }
echo "OK $N -> $W/img/$N.png"

"""Assemble sol (codex image_gen) prompt files from templates + character config.

The header (reference paths, "pass verbatim") is er-image-gen's style_blocks.head(); the printed command runs er-shop-mkt's run_codex.sh,
which checks that image_gen really got the references. This script only WRITES prompt files; it never calls sol.

Modes
  fourview  --view front|left|right|back --round r1 --n 2      new views (front: design sheet + format template; others: chosen front + design sheet [+ topdown])
  edit      --view V --input IMG --fixes FILE [--ref IMG2] --round r2 --n 2   image-edit corrections on a chosen view
  struct    --view V --input IMG                                               structure reference (volumetric light) for Tripo geometry
  expr      --input FACE_FRONT_PNG                                             one prompt per expression in cfg.face.expressions (except neutral)

Face, clothes, colours and brush come from the reference images. cfg.fourview.view_notes.<view> says only what differs from the design sheet or cannot be seen in it.

Output prompt files go to {workspace}/prompts/p_{slug}-<mode>-<view>-<round>-<n>.txt,
images to {workspace}/prompts/img/ first, then the printed command copies them to {out_dir}/sheet/ (fourview/edit), {out_dir}/struct/ (struct), {out_dir}/face/ (expr).
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _cfg import SKILL_DIR, load_cfg, vault_path  # noqa: E402

SKILLS = os.path.dirname(SKILL_DIR)
sys.path.insert(0, os.path.join(SKILLS, "er-image-gen", "scripts"))
from style_blocks import head  # noqa: E402

T = os.path.join(SKILL_DIR, "templates")


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def fill(text, mapping):
    for k, v in mapping.items():
        text = text.replace("{" + k + "}", str(v))
    return text


def write_prompt(cfg, name, text, size, out_img, refs):
    pdir = os.path.join(cfg["workspace"], "prompts")
    os.makedirs(os.path.join(pdir, "img"), exist_ok=True)
    os.makedirs(os.path.dirname(out_img), exist_ok=True)
    refs = [os.path.abspath(r).replace("\\", "/") for r in refs if r]
    pp = os.path.join(pdir, f"p_{name}.txt")
    with open(pp, "w", encoding="utf-8") as f:
        f.write(head(refs, name, f"{size[0]}x{size[1]}") + text)
    sh = os.path.join(SKILLS, "er-shop-mkt", "scripts", "run_codex.sh")
    print("PROMPT", pp)
    print("IMAGE ", out_img)
    print("RUN   ", f'bash "{sh}" "{pdir}" {name} {len(refs)} && cp "{pdir}/img/{name}.png" "{out_img}"'.replace("\\", "/"))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mode", choices=["fourview", "edit", "struct", "expr"])
    ap.add_argument("--config", required=True)
    ap.add_argument("--view", choices=["front", "left", "right", "back"])
    ap.add_argument("--round", default="r1")
    ap.add_argument("--n", type=int, default=1, help="how many candidate prompts (each = one image)")
    ap.add_argument("--input", help="image to edit / chosen front / face render")
    ap.add_argument("--fixes", help="text file with numbered fixes (edit mode)")
    ap.add_argument("--ref", action="append", default=[], help="extra reference images")
    a = ap.parse_args()
    cfg = load_cfg(a.config)
    fv = cfg.get("fourview", {})
    W, H = cfg["sheet"]["size"]
    slug, name = cfg["slug"], cfg["name"]
    d = cfg.get("design", {})
    design_sheet = vault_path(cfg, d.get("design_sheet"))
    topdown = vault_path(cfg, d.get("topdown"))
    face_sheet = vault_path(cfg, d.get("face_sheet"))
    common = {"NAME": name, "HEAD_RATIO_LO": cfg["sheet"]["head_ratio"][0], "HEAD_RATIO_HI": cfg["sheet"]["head_ratio"][1]}

    if a.mode == "fourview":
        if not a.view:
            ap.error("--view required")
        views = json.loads(read(os.path.join(T, "fourview", "views.json")))
        if a.view == "front":
            refs, extra = [design_sheet, vault_path(cfg, d.get("format_template_front"))], (face_sheet, "front_face_sheet")
        else:
            if not a.input:
                raise SystemExit("--input <chosen front png> required for side/back views")
            refs, extra = [a.input, design_sheet], (topdown if a.view == "back" else None, "back_topdown")
        text = views[a.view]
        if extra[0]:
            refs.append(extra[0])
            text += views[extra[1]]
        text = fill(text + "\n\n" + read(os.path.join(T, "fourview", "body.txt")), common)
        note = (fv.get("view_notes") or {}).get(a.view)
        if note:
            text += "\nFor 3D: " + note + "\n"
        for i in range(1, a.n + 1):
            out = os.path.join(cfg["out_dir"], "sheet", f"{slug}-{a.view}-{a.round}-{i}.png")
            write_prompt(cfg, f"{slug}-fv-{a.view}-{a.round}-{i}", text, (W, H), out, refs + a.ref)

    elif a.mode == "edit":
        if not (a.view and a.input and a.fixes):
            ap.error("edit needs --view --input --fixes")
        fixes = read(a.fixes).strip()
        t = read(os.path.join(T, "fourview", "edit_fix.txt")).split("HOW TO WRITE")[0].rstrip() + "\n"
        for i in range(1, a.n + 1):
            out = os.path.join(cfg["out_dir"], "sheet", f"{slug}-{a.view}-{a.round}-{i}.png")
            text = fill(t, dict(common, VIEW=a.view.upper(), FIXES=fixes))
            write_prompt(cfg, f"{slug}-edit-{a.view}-{a.round}-{i}", text, (W, H), out, [a.input] + a.ref)

    elif a.mode == "struct":
        if not (a.view and a.input):
            ap.error("struct needs --view --input (the FINAL flat view)")
        out = os.path.join(cfg["out_dir"], "struct", f"{slug}-struct-{a.view}.png")
        text = read(os.path.join(T, "fourview", "structure_ref.txt"))
        write_prompt(cfg, f"{slug}-struct-{a.view}", text, (W, H), out, [a.input])

    elif a.mode == "expr":
        if not a.input:
            ap.error("expr needs --input <face_front.png from face_render.py>")
        t = read(os.path.join(T, "face", "expression_common.txt"))
        for e in cfg["face"].get("expressions", []):
            if not e.get("desc"):
                continue
            out = os.path.join(cfg["out_dir"], "face", f"expr-{e['id']}.png")
            text = fill(t, dict(common, DESC=e["desc"]))
            write_prompt(cfg, f"{slug}-expr-{e['id']}", text, (1024, 1024), out, [a.input] + a.ref)


if __name__ == "__main__":
    main()

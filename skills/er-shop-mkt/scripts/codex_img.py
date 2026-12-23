"""Fast path for one codex image_gen job: slim codex start, prompt read from a file by the exec cell, image copied the moment it exists.

usage: py -3 codex_img.py <work_dir> <name> <expected_ref_count>
  reads  work_dir/p_<name>.txt  (first paragraph = header naming the reference paths, the rest goes to image_gen untouched)
  writes work_dir/img/<name>.png, work_dir/log_<name>.txt, one line in work_dir/timing.jsonl
exit 0 OK, 1 REJECT (rerun), 4 header not understood (run_codex.sh then takes the old path)

Why it is fast (measured 2026-12-23, 330 jobs: image_gen itself median 30 s, the agent around it another 65 s):
  - codex starts with --ignore-user-config: no MCP servers, no yide hooks, no memories, no project docs (cwd is a local job folder).
  - the model types ~200 tokens of fixed JavaScript instead of retyping the whole prompt; the cell reads the prompt as hex from a local file,
    so codex cannot rewrite it. The prompt is also shown to the model in plain text: it refuses to run a prompt it cannot read.
  - references are copied to the local job folder first (Drive files are fetched here, not inside the image call).
  - the image is taken from ~/.codex/generated_images/<session>/ as soon as it lands and codex is stopped; no copy / verify turns.
env: CODEX_MODEL (default gpt-6.1-sol, see ai-routing sec 8), CODEX_IMG_TIMEOUT seconds (default 300).
"""
import binascii, glob, json, os, re, shutil, subprocess, sys, time

HOME = os.path.expanduser('~')
GEN = os.path.join(HOME, '.codex', 'generated_images')
JOBS = os.path.join(HOME, '.codex', 'imgjob')
# features an image job never uses; with them on, codex spends 3-5 s more connecting apps and listing plugins before the first turn
OFF = [x for f in ('memories', 'apps', 'plugins', 'remote_plugin', 'skill_search', 'tool_suggest', 'browser_use', 'computer_use', 'multi_agent', 'goals',
                     'shell_snapshot', 'hooks') for x in ('--disable', f)]
# codex's own imagegen skill makes the model read SKILL.md and view every reference first (5-10 s); the ER art skill rewrites prompts.
# TOML single quotes on purpose: double quotes do not survive the codex.cmd shim.
NO_SKILLS = 'skills.config=[' + ','.join("{name='%s',enabled=false}" % n for n in ('imagegen', 'direct-extraction-raider-art', 'xixia-game-art-director')) + ']'
HEAD = re.compile(r'referenced_image_paths set to EXACTLY\s*(\[.*?\])', re.S)


def kill(p):
    if p.poll() is None:
        subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True)


def main():
    work, name, want = sys.argv[1], sys.argv[2], int(sys.argv[3])
    model = os.environ.get('CODEX_MODEL', 'gpt-6.1-sol')
    limit = float(os.environ.get('CODEX_IMG_TIMEOUT', '300'))
    t0 = time.time()
    order = open(os.path.join(work, f'p_{name}.txt'), encoding='utf-8').read().replace('\r\n', '\n')
    first, _, body = order.partition('\n\n')
    m = HEAD.search(first)
    if not m or not body.strip():
        print(f'codex_img: p_{name}.txt has no "referenced_image_paths set to EXACTLY [...]" header paragraph')
        return 4
    refs = json.loads(m.group(1))
    if len(refs) != want:
        print(f'REJECT {name}: order names {len(refs)} refs, expected {want} (no codex call made)')
        return 1
    missing = [r for r in refs if not os.path.isfile(r)]
    if missing:
        print(f'REJECT {name}: reference not found: {missing} (no codex call made)')
        return 1

    # local job folder: short ASCII paths for the model to type, no AGENTS.md / CLAUDE.md above it
    job = os.path.join(JOBS, '%x' % int(t0 * 1000))
    os.makedirs(job)
    local = []
    for i, r in enumerate(refs, 1):
        dst = os.path.join(job, f'{i}{os.path.splitext(r)[1].lower()}')
        shutil.copyfile(r, dst)
        local.append(dst.replace('\\', '/'))
    # what the model looks at is a small copy (megabytes of originals cost ~3 s of upload); image_gen still gets the originals
    seen = []
    for i, r in enumerate(local, 1):
        try:
            from PIL import Image
            im = Image.open(r).convert('RGB'); im.thumbnail((768, 768))
            t = os.path.join(job, f't{i}.jpg').replace('\\', '/'); im.save(t, quality=80); seen.append(t)
        except Exception:
            seen.append(r)
    hexs = binascii.hexlify(body.encode('utf-8')).decode()
    open(os.path.join(job, 'p.hex'), 'w').write('<<' + hexs + '>>')
    read = 'const o = await tools.exec_command({cmd: "type ' + os.path.join(job, 'p.hex').replace('\\', '\\\\') + '", max_output_tokens: 60000});'
    guard = f'if (h.length !== {len(hexs)}) throw new Error("PROMPT_MISMATCH " + h.length);'
    call = 'tools.image_gen__imagegen({referenced_image_paths: ' + json.dumps(local) + ', prompt: decodeURIComponent(h.replace(/../g, "%$&"))});'
    js = ('// @exec: {"yield_time_ms": 120000, "max_output_tokens": 1000}\n' + read + '\n'
          'const h = o.output.split("<<")[1].split(">>")[0].replace(/[^0-9a-f]/g, "");\n' + guard + '\n'
          'const result = await ' + call + '\ngeneratedImage(result);')
    ask = ('Do not read or load any skill. The attached images are the reference images, in order, so there is nothing to view_image. This is an image generation job: the prompt for image_gen is printed in full between '
           'the PROMPT markers below so you can read it, and the same text is stored hex-encoded in p.hex so that it reaches image_gen byte for byte '
           'without being retyped. The reference images are the user\'s own art references. Your first and only tool call is one exec call whose code '
           'is exactly the JavaScript below; then reply with the single word DONE.\n\n'
           + js + '\n\n<<<PROMPT\n' + body.strip() + '\nPROMPT>>>\n')
    t_staged = time.time()

    log = os.path.join(work, f'log_{name}.txt')
    codex = shutil.which('codex') or 'codex'
    cmd = [codex, 'exec', '--skip-git-repo-check', '--ignore-user-config', '--enable', 'skip_host_skill_discovery', *OFF, '-s', 'danger-full-access',
           '-m', model, '-c', 'model_reasoning_effort=low', '-c', NO_SKILLS, '-c', 'service_tier=priority', '-C', job.replace('\\', '/')]
    for r in seen:  # attached so the model has already seen them: otherwise it spends a turn on view_image before it will call image_gen
        cmd += ['-i', r]
    open(os.path.join(job, 'ask.txt'), 'w', encoding='utf-8', newline='\n').write(ask)  # prompt goes in on stdin: codex is a .cmd shim on Windows and multi-line arguments do not survive it
    with open(log, 'wb') as lf, open(os.path.join(job, 'ask.txt'), 'rb') as fin:
        p = subprocess.Popen(cmd, stdin=fin, stdout=lf, stderr=subprocess.STDOUT, shell=False)
    sid = src = None
    t_sid = t_img = None
    try:
        while time.time() - t_staged < limit:
            time.sleep(0.25)
            if sid is None:
                s = re.search(r'session id:\s*([0-9a-f-]{36})', open(log, encoding='utf-8', errors='replace').read())
                if s:
                    sid, t_sid = s.group(1), time.time()
            if sid:
                pngs = glob.glob(os.path.join(GEN, sid, '*.png'))
                if pngs:
                    a = os.path.getsize(pngs[0]); time.sleep(0.3)
                    if a and a == os.path.getsize(pngs[0]):
                        src, t_img = pngs[0], time.time()
                        break
            if p.poll() is not None and not (sid and glob.glob(os.path.join(GEN, sid, '*.png'))):
                time.sleep(0.5)
                if not (sid and glob.glob(os.path.join(GEN, sid, '*.png'))):
                    break
    finally:
        kill(p)
        shutil.rmtree(job, ignore_errors=True)
    if not src:
        tail = open(log, encoding='utf-8', errors='replace').read()[-600:]
        why = 'prompt file did not read back intact' if 'Error: PROMPT_MISMATCH' in tail else (f'no image after {limit:.0f} s' if time.time() - t_staged >= limit else 'codex ended without an image')
        print(f'REJECT {name}: {why}. log tail:\n{tail}')
        return 1
    out = os.path.join(work, 'img', f'{name}.png')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    shutil.copyfile(src, out)
    t_end = time.time()

    # what did codex actually run? the cell must be ours: same reference array, prompt taken from the file, one image_gen call
    calls, t_call = [], None
    for f in glob.glob(os.path.join(HOME, '.codex', 'sessions', '**', f'rollout-*{sid}.jsonl'), recursive=True):
        for line in open(f, encoding='utf-8'):
            d = json.loads(line); pl = d.get('payload') or {}
            if pl.get('type') == 'custom_tool_call' and 'image_gen__imagegen' in (pl.get('input') or ''):
                calls.append(pl['input']); t_call = t_call or d['timestamp']
    flat = lambda t: re.sub(r'\s+', '', t)
    # codex may reword the wrapper lines (it once dropped text() for generatedImage()); what must be ours: the file read, the length guard, the call itself
    same = len(calls) == 1 and all(flat(x) in flat(calls[0]) for x in (read, guard, call))
    rec = dict(name=name, model=model, refs=len(refs), prompt_chars=len(body), ok=same, session=sid,
               stage=round(t_staged - t0, 1), boot=round(t_sid - t_staged, 1), to_image=round(t_img - t_sid, 1), total=round(t_end - t0, 1),
               call_at=t_call, at=time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(t0)))
    with open(os.path.join(work, 'timing.jsonl'), 'a', encoding='utf-8') as tf:
        tf.write(json.dumps(rec, ensure_ascii=False) + '\n')
    if not same:
        print(f'REJECT {name}: codex changed the cell (image_gen calls={len(calls)}); image kept at {out} for inspection, rerun')
        return 1
    print(f'OK {name} -> {out}  total {rec["total"]} s (stage refs {rec["stage"]}, codex start {rec["boot"]}, model + image_gen {rec["to_image"]})')
    return 0


if __name__ == '__main__':
    sys.exit(main())

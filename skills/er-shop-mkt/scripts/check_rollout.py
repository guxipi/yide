"""Verify a codex image job really passed its reference images and its order text to image_gen and loaded no host skill.

usage: py -3 check_rollout.py <codex exec log file> <expected ref count>
Reads 'session id: <uuid>' from the log, finds ~/.codex/sessions/**/rollout-*<uuid>.jsonl,
counts image paths (.png/.jpg/.jpeg/.webp) inside each tools.image_gen__imagegen({referenced_image_paths:[...]}) call.
Also compares each call's prompt with the order (the user message stored in the same rollout), sentence by sentence: codex may rewrite
a short order and add its own description of the character. Restating size / quality from the order's head is fine (up to SLACK chars).
Exit 0 = every image_gen call carried exactly the expected refs and the order's own words, and no ER art skill was read.
"""
import glob, json, os, re, sys

SLACK = 150
QUOTED = r'([`"\'])((?:\\.|(?!\1).)*)\1'


def literal(js, name):
    """The string given to `name:` in a JS call, or to the const it points at; None if it is built some other way."""
    m = re.search(r'\b' + name + r'\s*:\s*' + QUOTED + r'\s*[,}\n]', js, re.S)
    if not m:
        v = re.search(r'\b' + name + r'\s*:\s*([A-Za-z_]\w*)', js) or re.search(r'[{,]\s*(' + name + r')\s*[,}]', js)
        m = v and re.search(r'\b' + v.group(1) + r'\s*=\s*' + QUOTED + r'\s*[;\n]', js, re.S)
    if not m:
        return None
    esc = {'n': '\n', 't': '\t', 'r': ''}
    return re.sub(r'\\(?:u([0-9a-fA-F]{4})|(.))', lambda e: chr(int(e[1], 16)) if e[1] else esc.get(e[2], e[2]), m.group(2), flags=re.S)


def diff(order, sent):
    """(chars added by codex, chars of the order's body that did not arrive)"""
    flat = lambda t: ' '.join(t.split())
    cut = lambda t: [flat(x) for x in re.split(r'(?<=[.!?;:])\s+|\n+', t) if x.strip()]
    paras = order.split('\n\n')
    n = 0
    while n < min(2, len(paras) - 1) and 'image_gen' in paras[n]:
        n += 1
    o, s = flat(order), flat(sent)
    return sum(len(x) for x in cut(sent) if x not in o), sum(len(x) for x in cut('\n\n'.join(paras[n:])) if x not in s)


log, want = sys.argv[1], int(sys.argv[2])
txt = open(log, encoding='utf-8', errors='replace').read()
m = re.search(r'session id:\s*([0-9a-f-]{36})', txt)
if not m:
    sys.exit(f'FAIL no session id in {log}')
sid = m.group(1)
hits = glob.glob(os.path.expanduser(f'~/.codex/sessions/**/rollout-*{sid}.jsonl'), recursive=True)
if not hits:
    sys.exit(f'FAIL rollout for {sid} not found')
calls, texts, order, skill, via_var = [], [], '', 0, 0
for line in open(hits[0], encoding='utf-8'):
    d = json.loads(line).get('payload', {})
    if d.get('type') == 'message' and d.get('role') == 'user':
        for t in (c.get('text', '') for c in d.get('content', [])):
            if 'image_gen' in t and not t.startswith(('# AGENTS.md', '<')):
                order = t.replace('\r\n', '\n')
    # the skill name always appears in codex's skill catalog; only count it when a tool call actually opens it
    if d.get('type') in ('custom_tool_call', 'function_call') and 'direct-extraction-raider-art' in json.dumps(d):
        skill += 1
    inp = d.get('input') if d.get('type') == 'custom_tool_call' else None
    if inp and 'image_gen__imagegen' in inp:
        arr = re.search(r'referenced_image_paths\s*:\s*\[(.*?)\]', inp, re.S)
        calls.append(len(re.findall(r'\.(?:png|jpe?g|webp)\b', arr.group(1), re.I)) if arr else 0)
        if not arr and re.search(r'referenced_image_paths\s*:\s*[A-Za-z_]', inp):
            via_var += 1
        sent = literal(inp, 'prompt')
        texts.append(None if sent is None else diff(order, sent))
same = bool(order) and all(t is not None and t[0] <= SLACK and t[1] == 0 for t in texts)
ok = bool(calls) and all(c == want for c in calls) and same and skill == 0
print(('PASS' if ok else 'FAIL'), f'image_gen calls={len(calls)} refs={calls} want={want} text={"same" if same else "CHANGED"} er-art-skill-hits={skill}', hits[0])
if calls and not same:
    print('TEXT ' + ('order not found in the rollout' if not order else '; '.join(
        f'call {i}: prompt not written as a literal string, cannot compare' if t is None else f'call {i}: codex added {t[0]} chars, dropped {t[1]} chars of the order'
        for i, t in enumerate(texts, 1))))
if via_var:
    print(f'NOTE {via_var} image_gen call(s) passed referenced_image_paths through a variable / load(): this script cannot count them (shown as 0). '
          'The refs may well have been passed; open the rollout to check, or tell codex to write the paths as a literal array and rerun.')
sys.exit(0 if ok else 1)

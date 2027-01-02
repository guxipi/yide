"""特效三查:白色、实色平涂、描边 / 套色。只管报哪里不合格,好不好看仍要人看。

  py -3 vfx_check.py image --base 无特效.png --fx 枪口.png 弹体.png 命中.png 收尾.png [--out 标注.png]
  py -3 vfx_check.py code  fx.js Foo.cs Bar.shader 目录/

image:所有图必须同机位同尺寸 PNG,base 是关掉特效的同一画面。退出码 0 过,1 不过,2 图不能用。
code:列出写死的近白颜色、不吃光的纯色材质、描边写法,逐条改掉或写明为什么不是特效。
"""
import argparse, os, re, sys
import numpy as np
from PIL import Image

MIN_PX, DIFF, SOLID, DARK = 120, 18, 60, 95   # 比 DARK 暗的是黑烟,明暗差本来就小,不算平涂
LIMIT = {"white": 0.002, "flat": 0.16, "line": 0.40}
LOOK = {"line": 0.10}
NAME = {"white": "白色", "flat": "实色平涂", "line": "描边 / 套色"}
TINT = {"white": (255, 0, 255), "flat": (0, 90, 255), "line": (255, 0, 0)}


def load(path):
    return np.asarray(Image.open(path).convert("RGB")).astype(np.int16)


def box(a, r, fn):
    out = a.copy()
    for axis in (0, 1):
        src = out.copy()
        for d in range(1, r + 1):
            for s in (d, -d):
                out = fn(out, np.roll(src, s, axis))
    return out


def judge(base, fx):
    diff = np.abs(fx - base).max(2)
    mask = diff > DIFF
    mask = box(box(mask, 1, np.minimum), 1, np.maximum)
    n = int(mask.sum())
    if n < MIN_PX:
        return None
    hi, lo = fx.max(2), fx.min(2)
    white = mask & ((lo >= 225) | ((hi >= 217) & ((hi - lo) <= hi * 0.12)))

    spread = (box(fx, 3, np.maximum) - box(fx, 3, np.minimum)).max(2)
    flat = box(box(mask & (diff > SOLID) & (hi > DARK), 3, np.minimum) & (spread <= 5), 3, np.maximum)

    lum = (fx @ np.array([0.299, 0.587, 0.114]))
    line, rim = np.zeros_like(mask), 0
    for axis, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
        at = lambda a, k: np.roll(a, -k * s, axis)
        edge = mask & ~at(mask, -1)
        deep = at(mask, 6) & at(mask, 3)
        outer, inner = at(lum, -3), at(lum, 6)
        ring = np.stack([at(lum, k) for k in (1, 2, 3)])
        hit = edge & deep & ((ring.min(0) < np.minimum(outer, inner) - 25) | (ring.max(0) > np.maximum(outer, inner) + 25))
        calm = (np.abs(at(fx, -4) - at(fx, -2)).max(2) <= 6) & (np.abs(at(fx, 4) - at(fx, 2)).max(2) <= 6)
        step = at(mask, -4) & at(mask, 4) & calm & (np.abs(at(fx, 2) - at(fx, -2)).max(2) > 45)
        line |= hit | step
        rim += int(edge.sum())
    return {"n": n, "maps": {"white": white, "flat": flat, "line": line},
            "white": white.sum() / n, "flat": flat.sum() / n, "line": line.sum() / max(rim, 1)}


def image(args):
    if len(args.base) not in (1, len(args.fx)):
        print("--base 给一张,或者和 --fx 一样多"); return 2
    bad, sheets = False, []
    for i, path in enumerate(args.fx):
        fx, base = load(path), load(args.base[i if len(args.base) > 1 else 0])
        if fx.shape != base.shape:
            print(f"{path}: 和 base 尺寸不同,不能比"); return 2
        r = judge(base, fx)
        if r is None:
            print(f"{path}: 和 base 几乎一样,没拍到特效"); return 2
        fails = [k for k in LIMIT if r[k] > LIMIT[k]]
        bad |= bool(fails)
        print(f"{'不过' if fails else '过  '} {os.path.basename(path)}  特效 {r['n']} 像素  " +
              "  ".join(f"{NAME[k]} {r[k]:.1%}(上限 {LIMIT[k]:.1%}{',放大看一眼' if LOOK.get(k, 9) < r[k] <= LIMIT[k] else ''})" for k in LIMIT))
        mark = fx.copy()
        for k in ("flat", "line", "white"):
            mark[r["maps"][k]] = TINT[k]
        sheets.append(np.concatenate([fx, mark], 0))
    if args.out:
        Image.fromarray(np.concatenate(sheets, 1).astype(np.uint8)).save(args.out)
        print("标注图(品红 = 白,蓝 = 平涂,红 = 边线):", args.out)
    return int(bad)


HEX = re.compile(r"#([0-9a-fA-F]{6})\b|0x([0-9a-fA-F]{6})\b")
RULES = [
    (re.compile(r"\bColor\.white\b|new Color\(\s*1f?\s*,\s*1f?\s*,\s*1f?\s*[,)]"), "白色"),
    (re.compile(r"MeshBasicMaterial|Sprites/Default|Universal Render Pipeline/Unlit|Unlit/Color"), "不吃光的纯色材质"),
    (re.compile(r"\b_?[Oo]utline(?:Color|Width|Mat)?\b|white-hot", ), "描边或白热写法"),
]


def code(args):
    files = []
    for p in args.paths:
        if os.path.isdir(p):
            files += [os.path.join(d, f) for d, _, fs in os.walk(p) for f in fs if f.endswith((".js", ".cs", ".shader", ".hlsl", ".json", ".html"))]
        elif os.path.isfile(p):
            files.append(p)
        else:
            print("找不到:", p); return 2
    hits = 0
    for f in files:
        for i, s in enumerate(open(f, encoding="utf-8", errors="replace"), 1):
            if len(s) > 4000:
                continue
            why = {w for rx, w in RULES if rx.search(s)}
            for m in HEX.finditer(s):
                h = m.group(1) or m.group(2)
                if m.group(2) and not re.search("colou?r|tint", s, re.I):
                    continue
                c = [int(h[k:k + 2], 16) for k in (0, 2, 4)]
                if min(c) >= 225 or (max(c) >= 217 and max(c) - min(c) <= max(c) * 0.12):
                    why.add("近白 #" + h)
            if why:
                hits += 1
                print(f"{f}:{i}  {'、'.join(sorted(why))}  | {s.strip()[:110]}")
    print(f"查了 {len(files)} 个文件,{hits} 行要看")
    return int(hits > 0)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("image"); a.add_argument("--base", required=True, nargs="+"); a.add_argument("--fx", nargs="+", required=True); a.add_argument("--out"); a.set_defaults(run=image)
    b = sub.add_parser("code"); b.add_argument("paths", nargs="+"); b.set_defaults(run=code)
    args = ap.parse_args()
    sys.exit(args.run(args))

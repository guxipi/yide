# -*- coding: utf-8 -*-
"""ER 生图 · 发单前查画法措辞和参考图角色(2026-12-10 勾哥:「总是画风笔触漂移,而且向 lowpoly 漂移」)。

12 月 586 次 image_gen 调用的统计和对照实验见 references/来由.md。定稿单查四类写法:
  1. 几何词:low-poly / facet / polygon / planes of light / flat colour / hard-edged / crisp / two-tone / chunky / blocky / 3D render ...
     正着写、否定着写都拦。「flat colour + hard-edged two-tone + chunky forms」合起来就是 low-poly 的文字定义;
     「NO low-poly, no facets」把这个词又送进去一遍。画法只用 style_blocks 里那一段。
  2. 太长、否定太多:正文超过 3200 字符,或否定词超过 14 个,或 AVOID / Leave out 段超过 450 字符。
  3. 没有画法锚:必须有 HOW IT IS DRAWN 段并点名一张图当画法;没有 PALETTE 段(正面写这张图自己的颜色)。
  4. 3D 截图 / 白模 / 模型渲染当参考,却没写「照画法锚重画」。
  5. 背景只有文字(2026-12-22 勾哥:「背景 AI 感极强,特别如果有地球作为背景的时候」):正文写到 Earth / planet / clouds / sky / space /
     stars 这类大背景,却没有一张 backdrop(背景画法板)参考;或写了 glow / luminous / atmosphere / cinematic / realistic 这类
     把背景推向照片和喷枪的词。手册板全是灰底,背景没有参考时出图模型按它自己默认的画。
警告(从不拦):参考里有自己上一轮的成图(cur_ / _try / _r3 / 出图/img/01_a 这类名字),只有改图单才该出现。

两种单子(SKILL.md 第 1 节):
  探索单 = 没有「HOW IT IS DRAWN:」段。画法方向是模型自己提的,上面四类都不查,只查参考张数。
  定稿单 = 有这一段。查出的问题默认只打印成提醒,退出码 0;环境变量 STYLE_LINT=strict 时照旧算违规,退出码 1。
参考超过 5 张是工具上限,两种单子都算违规。

不查的单子(自动跳过):paint-over 上色单、四视图单、抠图 / 去人改图单、纯绿底物件 / 图标单。它们各有自己的模板。
  py -3 style_lint.py p_*.txt        退出码 0 = 可以发(可能带提醒);1 = 有违规;2 = 没给文件
"""
import os
import re
import sys
from pathlib import Path

GEOM = [r"low[- ]?poly", r"facet\w*", r"polygon\w*", r"\bplanes? of\b", r"\bflat planes?\b", r"\bpolygon planes?\b",
        r"\bflat[- ](colou?r|colou?rs|shad\w*|cel|tone|tones|graphic|brush|blocks?|fills?)\b", r"\bflat,? (opaque|hard)",
        r"hard[- ]edged?", r"\bcrisp\b", r"two[- ]tone", r"cel[- ]shad\w*", r"\bchunky\b", r"\bblocky\b", r"\bangular\b",
        r"\bgeometric\b", r"3D[- ]render\w*", r"\bCG look\b", r"plastic (3D|CG|look)", r"\bcut[- ]paper\b", r"\bposteri[sz]ed\b"]
SKIP = [(r"projected back onto the 3D models", "paint-over 上色单"), (r"orthographic model-sheet|image-to-3D reconstruction", "四视图单"),
        (r"to EDIT the attached image", "改图单(cut / plate)"), (r"#00FF00", "纯绿底物件 / 图标单")]
NEG = re.compile(r"\b(no|not|never|without|nor|don't|do not|must not|avoid)\b", re.I)
ANCHOR = re.compile(r"HOW IT IS DRAWN[^\n]{0,80}\bimages? \d", re.I)
MODEL_REF = re.compile(r"(screenshots? of (our|the) (game|3D)|game[- ]models?|3D models?|untextured model|whitebox|render of the (real )?level)", re.I)
REDRAW = re.compile(r"\b(redraw|draw (it|them|these|him|her)\b[^.\n]{0,60}(manner|way|like) )", re.I)
OWN = re.compile(r"(^|/)(cur_|prev_|src_)|_try\d|_r\d+\.|(^|/)成图/|/出图/img/|/img/\d+b?(_\w+)?\.(png|jpg)$", re.I)
BG_NOUN = re.compile(r"\b(earth|planet|clouds?|sky|skies|outer space|starfield|stars|nebula|horizon|ocean|sea)\b", re.I)
BG_SHEET = re.compile(r"our own background sheet", re.I)
BG_WORD = re.compile(r"\b(glow\w*|luminous|atmospher\w+|cinematic|realistic|volumetric|photoreal\w*|lens flare|bloom)\b", re.I)
MAX_BODY, MAX_NEG, MAX_AVOID = 3200, 14, 450


def body_of(t):
    parts = t.split("\n\n", 2)
    return parts[2] if len(parts) == 3 and "image_gen" in parts[0] else t


def lint(path):
    # 返回 (违规, 画法提醒, 警告, 跳过原因)。违规两种单子都拦;画法提醒只在 STYLE_LINT=strict 时拦;警告从不拦。
    t = Path(path).read_text(encoding="utf-8")
    for pat, why in SKIP:
        if re.search(pat, t):
            return [], [], [], why
    b = body_of(t)
    errs, style, warns = [], [], []
    m = re.search(r"referenced_image_paths[^\[]*\[(.*?)\]", t, re.S)
    refs = re.findall(r'"([^"]+)"', m.group(1)) if m else []
    if len(refs) > 5:
        errs.append(f"参考 {len(refs)} 张,image_gen 一次最多 5 张")
    if not re.search(r"HOW IT IS DRAWN:", b):
        return errs, [], [], "探索单"
    # 照手册画的单子(DRAWN_ER):手册的画法就是硬边两阶,hard-edged / two tones 是它的原话,不算几何词(12-22 四轮对照)
    er = "is the finish to match, for the people and for everything around them" in b
    geom = [p for p in GEOM if not (er and p in (r"hard[- ]edged?", r"two[- ]tone"))]
    hits = sorted({m.group(0).lower() for p in geom for m in re.finditer(p, b, re.I)})
    if hits:
        style.append("几何词(正写否定写都算,删掉,画法只用 style_blocks 里那一段): " + ", ".join(hits))
    max_body = 5000 if er else MAX_BODY   # 照手册画的单子画法段本身 1100 字符,再加四张参考的角色句,3200 放不下
    if len(b) > max_body:
        style.append(f"正文 {len(b)} 字符,上限 {max_body}:布局和造型留下,画法只留 style_blocks 那一段,重复的禁令删掉")
    n = len(NEG.findall(b))
    if n > MAX_NEG:
        style.append(f"否定词 {n} 个,上限 {MAX_NEG}:能改成正面说「画成什么」的都改")
    av = re.search(r"\n(AVOID|Leave out)[^\n]*(?:\n(?!\n)[^\n]*)*", b)
    if av and len(av.group(0)) > MAX_AVOID:
        style.append(f"AVOID / Leave out 段 {len(av.group(0))} 字符,上限 {MAX_AVOID}:只留内容上的排除(字、logo、不该出现的东西),画法不进这段")
    if not ANCHOR.search(b):
        style.append("缺画法锚:要有一段「HOW IT IS DRAWN: image N ...」点名哪张图是画法")
    if not re.search(r"^(PALETTE|TIME AND LIGHT):", b, re.M):
        style.append("缺配色段:要有「PALETTE: ...」正面写这张图自己的颜色(商店 KV 模板的 TIME AND LIGHT 也算),不写画法锚的颜色会串进来")
    if MODEL_REF.search(b) and not REDRAW.search(b):
        style.append("喂了 3D 截图 / 模型渲染,却没写照画法锚重画(Redraw ... in the manner of image N):模型的棱面会被原样画出来")
    if BG_NOUN.search(b) and not BG_SHEET.search(b) and not re.search(r"^WHAT: a background painting", b, re.M | re.I):
        style.append("背景只有文字:写到了 " + ", ".join(sorted({m.group(0).lower() for m in BG_NOUN.finditer(b)}))
                     + ",却没有 backdrop(背景画法板)参考;先按手册画法单出一张背景板给勾哥看过,再当 backdrop 喂")
    bgw = sorted({m.group(0).lower() for m in BG_WORD.finditer(b)})
    if bgw:
        style.append("把背景推向照片和喷枪的词(删掉,改成写形状:几块色、边在哪、哪面受光): " + ", ".join(bgw))
    own = [r.replace("\\", "/").split("/")[-1] for r in refs if OWN.search(r.replace("\\", "/"))]
    if own:
        warns.append("参考里像是自己上一轮的成图(只有改图单才该喂,新图喂了画风会接力漂): " + ", ".join(own))
    return errs, style, warns, None


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    files = [f for a in sys.argv[1:] for f in (sorted(Path().glob(a)) if any(c in a for c in "*?[") else [Path(a)])]
    if not files:
        print(__doc__)
        sys.exit(2)
    strict = os.environ.get("STYLE_LINT", "") == "strict"
    bad = 0
    for f in files:
        errs, style, warns, skip = lint(f)
        if strict:
            errs, style = errs + style, []
        if skip == "探索单":
            print(("✗" if errs else "✓"), f, " 探索单(没有 HOW IT IS DRAWN 段):画法检查不适用,只查参考张数")
        elif skip:
            print(f"- {f}  跳过({skip})")
            continue
        else:
            print(("✗" if errs else "!" if style else "✓"), f)
        for x in errs:
            print("   -", x)
        for x in style + warns:
            print("   ! ", x)
        bad += bool(errs)
    tail = "" if strict else "(定稿单的画法问题只提醒不拦;要拦设 STYLE_LINT=strict)"
    print(f"{len(files) - bad}/{len(files)} 过画法 lint" + tail)
    sys.exit(1 if bad else 0)

# -*- coding: utf-8 -*-
"""ER 生图 · 画法段和参考图角色句的唯一一份(2026-12-10)。KV、过场关键帧、场景插画、带人物的概念帧都从这里取,
不在各自的出图脚本里另写画法段。改画法只改这里,改完跑一次对照(SKILL.md 第 5 节)再提交。

两种单子(SKILL.md 第 1 节):
  定稿 = job 里有 anchor:画法锚当 image 1,套 DRAWN 段,palette、light 必填,输出和以前一样。
  探索 = job 里不写 anchor:不套 DRAWN,不加 LIGHT_TAIL,palette、light 可省(省了就不出那一段),
        方向写在 "style" 里原样成段;refs 照样可以喂,角色句不提画法锚。

用法一(别的脚本取句子):
    sys.path.insert(0, <yide>/skills/er-image-gen/scripts); from style_blocks import DRAWN, role, head
用法二(直接出工单):
    py -3 style_blocks.py job.json OUT_DIR      # 写 OUT_DIR/p_<name>.txt,并跑 style_lint
    job.json = [{"name": "S4-a", "size": "portrait",
                 "what": "一句话:这张图是什么、画面里在发生什么",
                 "anchor": "<画法锚图的绝对路径>",                     # 定稿写,永远是 image 1;探索不写。有 ER 角色的图 = 那个角色的手册定稿板
                 "manner": "er",                                       # 可省,默认 er(照手册画);"kv" = mo.co KV 画法锚,只给商店 KV 线
                 "scene_light": true,                                  # 可省;过场关键帧、KV 这类带颜色的光写 true
                 "style": "探索时自己提的方向,用自己的话写",            # 只对探索,可省;原样成一段
                 "refs": [["<路径>", "film", "只取什么"],               # kind: film / model / bible / sheet / base / finish / backdrop
                          ["<路径>", "model", "这是谁、有哪些部件和本色"]],
                 "layout": "机位、主体位置和大小、安全带",
                 "palette": "正面写这张图的颜色:天、远近的楼、地面、每个主体的本色各是什么,强调色只出现在哪",  # 定稿必填:不写,画法锚的颜色会串进来
                 "light": "主光是什么、从哪来",                         # 定稿必填
                 "leave_out": "text, numbers, logos, UI; cars",        # 只写内容上的排除,不写画法
                 "hard": true}]                                        # 可省,只对定稿;硬物(箱子、装备、载具、机器)写 true,画法段换成硬壳那一句
"""
import json
import os
import subprocess
import sys

SIZE = {"portrait": "portrait 1024x1536", "landscape": "landscape 1672x941", "grid": "landscape 1536x1024", "film": "portrait 941x1672"}

# 画法段。只用正面的话写曲面;几何词(flat / planes / facets / hard-edged / crisp / chunky / low-poly / 3D)
# 正写否定写都不进,style_lint 会拦。image {a} 是画法锚(mo.co 官方 KV 那一家)。
SOFT_FORMS = ("every form is round and soft, shading is a smooth gradient that wraps around the form, shadow shapes have curved edges, "
              "hair is drawn as soft curved locks, cloth as soft rounded folds, faces are drawn with clean simple anime features. ")
# 硬物(箱子、装备、载具、机器、建筑件)用这一句换掉上面那句:SOFT_FORMS 是给人和城市写的,拿去画箱子会画成软塌的一团
# (2026-12-12 勾哥看联邦箱概念图第一版:「不要这种软塔塔的」)。job 里写 "hard": true。
HARD_FORMS = ("this object is a rigid, heavy, manufactured hard shell: thick walls, large calm straight faces that meet at narrow even "
              "bevels, like fired ceramic and milled metal; nothing swollen, puffy, pillowy or squishy; shading is a smooth gradient "
              "across each face. ")
_DRAWN = ("HOW IT IS DRAWN: image {{a}} is the finish to match. It is a 2D anime-style game illustration drawn by one artist: "
          "{forms}"
                   "Colour areas are large and calm; small detail sits only on the focal point. Draw every person, creature, building and "
          "vehicle in this picture the way image {{a}} draws its people and its city. Take only the drawing manner from image {{a}}; "
          "its colours, people and city stay out.")
DRAWN = _DRAWN.format(forms=SOFT_FORMS)
DRAWN_HARD = _DRAWN.format(forms=HARD_FORMS)

# 画面里有 ER 角色的图用这一段,image {a} 是那个角色的手册定稿板(013 美术/角色手册/img/ 的定稿正脸板或全身板)。
# 2026-12-22 勾哥:「画风完全跟人物手册是两个画风和笔触」。查实是 12-10 起把 mo.co KV 当画法锚、手册板只当「是谁」,
# DRAWN 写的又是圆、软、渐变、动漫脸,和手册自己的画法相反。这一段照 Rook 角色手册「画法」一节写,
# 不用 two-tone / hard-edged / angular 这些 lint 拦的词。job 里 "manner": "er"(默认)。
DRAWN_ER = ("HOW IT IS DRAWN: exactly the way image {a} itself is drawn. Image {a} is our approved character sheet and the finish to match, "
            "for the people and for everything around them: a hand-drawn 2D game illustration. Shading is two tones with a hard edge between "
            "them, plus one deeper cast-shadow shape inside the shadow side; inside a tone there are a few smaller hard-edged patches, as on "
            "the hair, cheeks and suit of image {a}. Shadow colours are saturated: skin in shadow is redder, white cloth in shadow is "
            "violet-grey, and a thin blue-violet edge light runs along the shadow-side silhouette. Highlights are small and hard-edged. "
            "There is no outline around the figure; thin dark line appears only locally: the upper eyelid, one side of the jaw, one stroke on "
            "the nose bridge, the edge of the mouth. Hair is a few big pointed clumps with smaller patches inside. Light never fades softly "
            "across a surface: every change of light is a shape with an edge. Everything behind the people is painted by the same hand, "
            "one step simpler than the figures.")

# 每种参考图只说「从它取什么」和「怎么画出来」,不列一串不许学的东西。
ROLE = {
    # 电影帧 / 实景照片:只取机位和布局
    "film": "Image {k} (film still or photo): camera and layout only. {note}",
    # 游戏里的 3D 截图、模型渲染、白模关卡截图:只取它是什么,照画法锚重画
    "model": ("Image {k} (screenshot of our game models): what the thing is: its parts, proportions and base colours. {note} "
              "Redraw it as an illustrated subject in the manner of image {a}, with soft rounded forms."),
    # 角色手册定稿板:身份照它,画法照锚(手册板自己的头发和衣服带棱面,不当画法)
    "bible": ("Image {k} (character sheet): who the character is: face, hair shape, outfit, colours and gear exactly. {note} "
              "Draw him or her in the manner of image {a}."),
    # 2D 造型板(模型截图先按画法锚重画过、勾哥批过的那张):造型和画法都照它
    "sheet": ("Image {k} (our own 2D design sheet, already drawn in our manner): {note} "
              "Every such subject in the picture is drawn exactly as it is drawn in image {k}, in new poses."),
    # 构图底稿(实机截图拼的、白模摆的):锁位置,材质和明暗照锚重画
    # 硬壳质感参考(mo.co 车辆的裁区):只取硬壳怎么收边,不取形状、颜色、光。配 "hard": true 用
    "finish": ("Image {k} (mo.co game vehicle, cropped): only how a hard shell is finished: the large calm top and side faces, "
               "the narrow bevel at each turn, the thick handles and frames. Not its shape, not its colours, not its light. {note}"),
    "base": ("Image {k} (layout draft built from game screenshots): where everything stands and how large it is. {note} "
             "Redraw every surface in the manner of image {a}."),
    # 背景画法板(天、云、星球、太空、远景这类东西先单独按手册画法画一张,勾哥批过):背景长什么样、怎么画都照它。
    # 手册板全是灰底,背景只靠文字写,出图模型就按它自己默认的画(地球 = 卫星照片加喷枪大气光)。
    "backdrop": ("Image {k} (our own background sheet, already painted in our manner): {note} "
                 "Everything behind the people is painted exactly as image {k} is painted: the same few big tone areas, "
                 "the same clean edges, the same amount of detail."),
}
# 探索单没有画法锚,这三种角色句换成不提 image {a} 的说法,画法跟这张图自己的方向走。
ROLE_FREE = dict(ROLE,
    model=("Image {k} (screenshot of our game models): what the thing is: its parts, proportions and base colours. {note} "
           "Redraw it as an illustrated subject in this picture's own style."),
    bible=("Image {k} (character sheet): who the character is: face, hair shape, outfit, colours and gear exactly. {note} "
           "Draw him or her in this picture's own style."),
    base=("Image {k} (layout draft built from game screenshots): where everything stands and how large it is. {note} "
          "Redraw every surface in this picture's own style."))
LIGHT_TAIL = " Everything keeps its own base colour; the light changes brightness only."


def head(refs, out, size):
    return ("Do not read or load any skill. Call image_gen with referenced_image_paths set to EXACTLY "
            + json.dumps(refs, ensure_ascii=False) + " and pass the instructions below to image_gen verbatim. Write the paths as a "
            "literal array directly inside the image_gen call (do not store them in a variable or use load()).\n\n"
            f"Use the built-in image_gen tool (not a CLI fallback). Generate ONE NEW image, {size}, quality high. "
            f"Save it to ./img/{out}.png, then report the real pixel size. Do not touch any other file.\n\n")


def role(kind, k, note="", a=1):
    # a=None:探索单,没有画法锚
    return (ROLE if a else ROLE_FREE)[kind].format(k=k, a=a, note=note.strip()).replace("  ", " ")


def build(job):
    if not job.get("anchor"):
        return build_free(job)
    refs = [job["anchor"]] + [r[0] for r in job.get("refs", [])]
    check_refs(job, refs)
    roles = "\n".join(role(kind, i + 2, note) for i, (_, kind, note) in enumerate(job.get("refs", [])))
    # manner: "er" = 照手册画(默认;anchor 是角色手册定稿板);"kv" = 12-10 的 mo.co KV 画法锚(只剩商店 KV 这条线用)
    manner = job.get("manner", "er")
    if manner == "er" and "角色手册" not in job["anchor"] and not job.get("hard"):
        sys.exit(f"{job['name']}: manner 'er' wants the character's handbook sheet as anchor (013 美术/角色手册/img/...); "
                 "write \"manner\": \"kv\" only for the shop KV line")
    drawn = DRAWN_HARD if job.get("hard") else DRAWN_ER if manner == "er" else DRAWN
    parts = [job["what"].strip(), drawn.format(a=1)]
    if roles:
        parts.append("WHAT EACH OTHER IMAGE GIVES:\n" + roles)
    parts.append("LAYOUT: " + job["layout"].strip())
    if not job.get("palette"):
        sys.exit(f"{job['name']}: 'palette' is required (state the picture's own colours, or the anchor's palette leaks in)")
    parts.append("PALETTE: " + job["palette"].strip())
    # "scene_light": true = 这张图的光带颜色(过场关键帧、KV:金色日光、蓝紫暗部),不加「光只改明暗」那一句
    parts.append("LIGHT: " + job["light"].strip() + ("" if job.get("scene_light") else LIGHT_TAIL))
    parts.append(leave_out(job))
    return head([r.replace("\\", "/") for r in refs], job["name"], SIZE[job.get("size", "portrait")]) + "\n\n".join(parts) + "\n"


def build_free(job):
    # 探索单:方向由模型自己提,这里只拼工具要的头和用户给的内容,不加画法段
    refs = [r[0] for r in job.get("refs", [])]
    check_refs(job, refs)
    roles = "\n".join(role(kind, i + 1, note, a=None) for i, (_, kind, note) in enumerate(job.get("refs", [])))
    parts = [job["what"].strip()]
    if job.get("style"):
        parts.append(job["style"].strip())
    if roles:
        parts.append("WHAT EACH IMAGE GIVES:\n" + roles)
    parts.append("LAYOUT: " + job["layout"].strip())
    if job.get("palette"):
        parts.append("PALETTE: " + job["palette"].strip())
    if job.get("light"):
        parts.append("LIGHT: " + job["light"].strip())
    parts.append(leave_out(job))
    return head([r.replace("\\", "/") for r in refs], job["name"], SIZE[job.get("size", "portrait")]) + "\n\n".join(parts) + "\n"


def check_refs(job, refs):
    if len(refs) > 5:
        sys.exit(f"{job['name']}: {len(refs)} refs, image_gen takes at most 5")
    for r in refs:
        if not os.path.exists(r):
            sys.exit(f"{job['name']}: missing reference {r}")


def leave_out(job):
    return "Leave out: " + job.get("leave_out", "any text, numbers, logos, UI").strip().rstrip(".") + "."

if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    jobs, out = json.load(open(sys.argv[1], encoding="utf-8")), sys.argv[2]
    os.makedirs(out + "/img", exist_ok=True)
    files = []
    for j in jobs:
        p = f"{out}/p_{j['name']}.txt"
        open(p, "w", encoding="utf-8").write(build(j))
        files.append(p)
        print("wrote", p)
    sys.exit(subprocess.call([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "style_lint.py")] + files))

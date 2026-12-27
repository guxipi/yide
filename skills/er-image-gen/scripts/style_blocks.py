# -*- coding: utf-8 -*-
"""ER 生图 · 画法段和参考图角色句的唯一一份(2026-12-10)。KV、过场关键帧、场景插画、带人物的概念帧都从这里取,
不在各自的出图脚本里另写画法段。改画法只改这里,改完跑一次对照(SKILL.md 第 5 节)再提交。

两种单子(SKILL.md 第 1 节):
  定稿 = job 里有 anchor:画法锚当 image 1,套画法段(有人的图 DRAWN_ER,硬物 DRAWN_HARD),palette、light 必填。
  探索 = job 里不写 anchor:不套画法段,除了 name,内容字段全部可省(省了就不出那一段);
        整段正文可以自己写在 "style" 里,原样进工单;refs 的 kind 和说明、size 也可以自己写。

用法一(别的脚本取句子):
    sys.path.insert(0, <yide>/skills/er-image-gen/scripts); from style_blocks import DRAWN_ER, role, head
用法二(直接出工单):
    py -3 style_blocks.py job.json OUT_DIR      # 写 OUT_DIR/p_<name>.txt,并跑 style_lint
    job.json = [{"name": "S4-a", "size": "portrait",
                 "what": "一句话:这张图是什么、画面里在发生什么",
                 "anchor": "<画法锚图的绝对路径>",                     # 定稿写,永远是 image 1;探索不写。有 ER 角色的图 = Rook 正脸定稿板(ANCHOR_ER),画谁都是它;硬物 = mo.co 官方 KV
                 "style": "探索时自己写的方向或整段正文",               # 只对探索,可省;原样进工单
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

# 硬物(箱子、装备、载具、机器、建筑件)的画法段,job 里写 "hard": true。image {a} 是画法锚(mo.co 官方 KV)。
# 几何词(flat / planes / facets / hard-edged / crisp / chunky / low-poly / 3D)正写否定写都不进,style_lint 会拦。
# 硬壳这一句是 2026-12-12 勾哥看联邦箱概念图第一版说「不要这种软塔塔的」之后定的。
HARD_FORMS = ("this object is a rigid, heavy, manufactured hard shell: thick walls, large calm straight faces that meet at narrow even "
              "bevels, like fired ceramic and milled metal; nothing swollen, puffy, pillowy or squishy; shading is a smooth gradient "
              "across each face. ")
_DRAWN = ("HOW IT IS DRAWN: image {{a}} is the finish to match. It is a 2D anime-style game illustration drawn by one artist: "
          "{forms}"
                   "Colour areas are large and calm; small detail sits only on the focal point. Draw every person, creature, building and "
          "vehicle in this picture the way image {{a}} draws its people and its city. Take only the drawing manner from image {{a}}; "
          "its colours, people and city stay out.")
DRAWN_HARD = _DRAWN.format(forms=HARD_FORMS)

# 有 ER 角色的图用这一段,image {a} 永远是 Rook 正脸定稿板(ANCHOR_ER),画面里有没有 Rook 都是它;别的角色的板用 bible 句,只管这是谁。
# 画法全交给 image {a} 自己说明,不写逐条描写。写过硬边、色块、头发分块、暗部颜色,
# 衣褶会被切成大块直边面,删掉后更接近手册;也不说它是 character sheet,说了会把别的角色画成 Rook(2026-12-22,references/来由.md)。
ANCHOR_ER = "expedition_主角定稿_正脸微笑与无表情_1672x941.png"   # 在 013 美术/角色手册/img/
DRAWN_ER = ("HOW IT IS DRAWN: the way image {a} is drawn. Image {a} is the finish to match, "
            "for the people and for everything around them.")

# 每种参考图只说「从它取什么」和「怎么画出来」,不列一串不许学的东西。
ROLE = {
    # 电影帧 / 实景照片:只取机位和布局
    "film": "Image {k} (film still or photo): camera and layout only. {note}",
    # 游戏里的 3D 截图、模型渲染、白模关卡截图:只取它是什么,照画法锚重画。明暗照锚,不写软圆:会和 DRAWN_ER 的硬边两阶打架
    "model": ("Image {k} (screenshot of our game models): what the thing is: its parts, proportions and base colours. {note} "
              "Redraw it as an illustrated subject in the manner of image {a}: keep its shape, and shade it the way image {a} is shaded."),
    # 角色手册的板(全身、表情、第二个角色):这是谁照它,画法照 image 1 那张 Rook 正脸板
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
# 硬物单("hard": true)的 3D 截图句。
ROLE_HARD = dict(ROLE,
    model=("Image {k} (screenshot of our game models): what the thing is: its parts, proportions and base colours. {note} "
           "Redraw it as an illustrated subject in the manner of image {a}, with soft rounded forms."))
# 探索单没有画法锚,这三种角色句换成不提 image {a} 的说法,画法跟这张图自己的方向走。
ROLE_FREE = dict(ROLE,
    model=("Image {k} (screenshot of our game models): what the thing is: its parts, proportions and base colours. {note} "
           "Redraw it as an illustrated subject in this picture's own style."),
    bible=("Image {k} (character sheet): who the character is: face, hair shape, outfit, colours and gear exactly. {note} "
           "Draw him or her in this picture's own style."),
    base=("Image {k} (layout draft built from game screenshots): where everything stands and how large it is. {note} "
          "Redraw every surface in this picture's own style."))
LIGHT_TAIL_HARD = " Everything keeps its own base colour; the light changes brightness only."


def head(refs, out, size):
    return ("Do not read or load any skill. Call image_gen with referenced_image_paths set to EXACTLY "
            + json.dumps(refs, ensure_ascii=False) + " and pass the instructions below to image_gen verbatim. Write the paths as a "
            "literal array directly inside the image_gen call (do not store them in a variable or use load()).\n\n"
            f"Use the built-in image_gen tool (not a CLI fallback). Generate ONE NEW image, {size}, quality high. "
            f"Save it to ./img/{out}.png, then report the real pixel size. Do not touch any other file.\n\n")


def role(kind, k, note="", a=1, hard=False):
    # a=None:探索单,没有画法锚;不认识的种类用一句中性的角色句
    line = ROLE_FREE.get(kind, "Image {k}: reference. {note}") if not a else (ROLE_HARD if hard else ROLE)[kind]
    return line.format(k=k, a=a, note=note.strip()).replace("  ", " ")


def build(job):
    if not job.get("anchor"):
        return build_free(job)
    refs = [job["anchor"]] + [r[0] for r in job.get("refs", [])]
    check_refs(job, refs)
    hard = bool(job.get("hard"))
    roles = "\n".join(role(kind, i + 2, note, hard=hard) for i, (_, kind, note) in enumerate(job.get("refs", [])))
    if not hard and os.path.basename(job["anchor"].replace("\\", "/")) != ANCHOR_ER:
        sys.exit(f"{job['name']}: the anchor must be {ANCHOR_ER} (013 美术/角色手册/img/), other characters' sheets go in refs as bible; "
                 "for crates, gear, vehicles and machines write \"hard\": true")
    drawn = DRAWN_HARD if hard else DRAWN_ER
    parts = [job["what"].strip(), drawn.format(a=1)]
    if roles:
        parts.append("WHAT EACH OTHER IMAGE GIVES:\n" + roles)
    parts.append("LAYOUT: " + job["layout"].strip())
    if not job.get("palette"):
        sys.exit(f"{job['name']}: 'palette' is required (state the picture's own colours, or the anchor's palette leaks in)")
    parts.append("PALETTE: " + job["palette"].strip())
    parts.append("LIGHT: " + job["light"].strip() + (LIGHT_TAIL_HARD if hard else ""))
    parts.append(leave_out(job))
    return head([r.replace("\\", "/") for r in refs], job["name"], SIZE[job.get("size", "portrait")]) + "\n\n".join(parts) + "\n"


def build_free(job):
    # 探索单:方向由模型自己提,这里只拼工具要的头和 job 里写了的内容
    refs = [r[0] for r in job.get("refs", [])]
    check_refs(job, refs)
    roles = []
    for i, r in enumerate(job.get("refs", [])):
        _, kind, note = (list(r) + ["", ""])[:3]
        roles.append(role(kind, i + 1, note, a=None).strip())
    parts = [job.get("what", "").strip(), job.get("style", "").strip(), "WHAT EACH IMAGE GIVES:\n" + "\n".join(roles) if roles else ""]
    for key in ("layout", "palette", "light"):
        if job.get(key):
            parts.append(key.upper() + ": " + job[key].strip())
    if job.get("leave_out"):
        parts.append(leave_out(job))
    size = job.get("size", "portrait")
    return head([r.replace("\\", "/") for r in refs], job["name"], SIZE.get(size, size)) + "\n\n".join(p for p in parts if p) + "\n"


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

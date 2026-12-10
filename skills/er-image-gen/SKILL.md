---
name: er-image-gen
description: ER 用出图模型画插画类图(KV、过场关键帧、场景图、带人物的概念帧)时的画法段、参考图分工和发单前 lint。触发:生图、出图 prompt、画风漂移、笔触漂移、low poly、刻面、棱面、关键帧出图。
---

# ER 生图:画法不漂的写法

管「给出图模型写工单」这一步里和画法有关的部分。通道、参考张数核对、串行规矩在 `er-shop-mkt/references/03-出图管线.md` 和 `codex-executor`;颜色铁规、喂图规矩、AI 味闸在 vault `013 美术/AI记忆/现行口径_生图与概念图.md`。图标走 `er-icon-gen`,头像框走 `er-frame-gen`,paint-over 上色和四视图各有自己的模板,不套这里的画法段。

## 1. 漂移是怎么来的(2026-12-10 查实)

12 月 586 次 image_gen 调用从 codex rollout 里逐条读过:参考图都传到了,工单九成原样到了画图模型,问题在工单内容。

- **我们自己写的画法词就是 low-poly 的定义。** 89% 的工单写了 flat,75% 写了 crisp 或 hard edge,68% 写了 planes、chunky、blocky。「大块平涂色面 + 硬边两阶明暗 + 敦实简化的形」这句话,画图模型读出来就是 low-poly。
- **否定句没用,还把词又送进去一遍。** 「ABSOLUTELY NO low-poly look」出现 110 次,「no flat triangular facets, no polygon planes」70 次,刻面照出。工单否定词中位数 20 个,最多的一张 53 个。
- **3D 截图当参考,棱面被原样画出来。** 僵尸模型截图、白模关卡截图、登陆艇渲染直接喂进场景图,只写一句「NOT their 3D render look」。角色手册定稿板自己的头发和肩甲也带棱面,有工单写过「the sheet has some flat facets」。
- **画法锚被稀释。** 36% 的调用一张画法参考都没有;有的五张里只有一张是画法,其余是电影帧、3D 截图、上一轮自己的成图(143 张次),还写着「不学它的颜色、不学它的人」。
- **工单太长、自相矛盾。** 中位数 4176 字符,最长 9878。同一张里既写「loose visible painterly brush strokes」又写「笔触只在转折处」,既写「glowing rim light edges」又在 AVOID 里禁「每条边都勾亮边」。每条线、每一轮都在重写画法段,没有一份共用的。

对照实验(同一镜 S4,同样的画法锚和电影帧,codex 各出一次):

| 版本 | 工单 | 僵尸参考 | 结果 |
|---|---|---|---|
| A | 旧,7242 字符,53 个否定词 | 3D 模型截图 | 衣服和脸是棱面,整张碎笔触,前景糊 |
| B | 新,3000 字符,不含几何词 | 3D 模型截图 | 碎笔触没了,接近画法锚;胳膊和肩还有棱面,球衣数字被带进来 |
| C | 同 B | 先重画成的 2D 造型板 | 身体、衣服、头发都是弧线和渐变,没有棱面;但画法锚的紫色串进来,皮肤偏黄 |
| D | C 加一段正面写的 PALETTE | 2D 造型板 | 没有棱面,皮肤回到橄榄绿,夜色回到蓝;上衣仍偏紫(造型板那一步就画紫了) |

对照板和四张工单在 vault `013 美术/生图画法排查_20261210/`。

## 2. 六条规矩

1. **画法只用一段,从 `scripts/style_blocks.py` 的 `DRAWN` 取,不自己写。** 这段只用正面的话描述曲面:形是圆的软的,明暗是顺着形走的渐变,阴影边是弧线,头发是一绺绺弯的,布是圆的褶。改画法只改这一处,改完按第 5 节跑对照。
2. **几何词不进工单,正写否定写都不进。** flat colour、planes of light、facets、polygon、low-poly、hard-edged、crisp、two-tone、cel-shaded、chunky、blocky、angular、geometric、3D render、CG look。想说「色面大而干净」写 large calm colour areas;想说「不要 3D 感」就写它该画成什么。
3. **image 1 永远是画法锚,而且只当画法。** 现行画法锚是 mo.co 官方 KV(`013 美术/mo.co截图/KV/`)。别的每张参考只说从它取什么(机位、布局、这是谁),一句话,不列一串不许学的。
4. **3D 截图不直接进场景图。** 模型截图、渲染、白模先单独出一张 2D 造型板(画法锚 + 截图两张参考,让它照锚把模型重画一遍),给勾哥看过,以后这个东西出现在任何图里都喂造型板。造型板和画法锚并排放进 vault 该系统的目录,不放 scratchpad。锁构图用的白模底稿可以喂,角色句用 `base`,写明每个面照锚重画。角色手册定稿板管「是谁」,画法照锚(12-10 勾哥拍板:「以 mo.co KV 为准」),工单里不写「保持手册板的画法」。
5. **短。** 正文 3200 字符以内,否定词 14 个以内,结尾的 Leave out 只写内容上的排除(字、logo、不该出现的东西),450 字符以内。AI 味清单是回图后的验收用的,不抄进工单。

6. **配色正面写一段 PALETTE。** 画法锚只取画法,可它的颜色照样会串进来(对照 C)。每张工单写明这张图自己的颜色:天、楼、地面、每个主体的本色,强调色只出现在哪。不靠「不学它的紫色」。

不拿自己上一轮的成图当新图的参考;只有改图单(在已批的图上改一处)才喂它。

## 3. 怎么出一张

```bash
py -3 <yide>/skills/er-image-gen/scripts/style_blocks.py job.json <工作目录>   # 写 p_<name>.txt 并自动过 lint
bash <yide>/skills/er-shop-mkt/scripts/run_codex.sh <工作目录> <name> <参考张数>   # 发单前再过一次 lint,不过不调 codex
```

job.json 的字段见 `style_blocks.py` 文件头。参考的 kind 五种:`film`(电影帧、实景,只取机位和布局)、`model`(3D 截图,只在出造型板那一张里用)、`sheet`(2D 造型板)、`bible`(角色手册板)、`base`(构图底稿)。商店 KV 和卡面继续用 `er-shop-mkt/scripts/mkprompt.py`,它的画法段已经改成从 `DRAWN` 取。

自己写出图脚本的线(过场关键帧这类)也从 `style_blocks` 取 `DRAWN` 和 `role()`,不再各自维护 BRUSHWORK 段。

## 4. lint 拦什么

`scripts/style_lint.py p_*.txt`,`run_codex.sh` 发单前自动跑,退出码非 0 不调 codex。拦:几何词;正文、否定词、Leave out 超长;没有「HOW IT IS DRAWN: image N」;没有 PALETTE 段;喂了 3D 截图却没写照锚重画;参考超过 5 张。警告不拦:参考里有像自己上一轮成图的文件名。paint-over 上色单、四视图单、抠图改图单、纯绿底物件单自动跳过。确实要绕过时 `STYLE_LINT=0`,回报里写为什么。

颜色铁规 0 的 `er-blender/scripts/imagegen/prompt_lint.py` 照旧另跑,两个 lint 查的不是一回事。

## 5. 回图验收和改画法段的对照

回图先和画法锚同高并排,再把前景裁出来放大看三处:衣服褶是弧线还是折线、头发是一绺绺还是三角片、明暗交界是渐变还是一刀切。有一处是后者就算漂,先查工单过没过 lint、参考里有没有没重画的 3D 截图,不靠加一句「不要 low-poly」去治。

改 `DRAWN` 之前先留一张现行版的图,改完用同样的参考出一张,按上面三处并排,比现行版差就不提交。

---
name: vfx-production
description: 在 Extraction 做成品级 3D 世界空间特效(掉落、拾取、光环、爆开、拖尾、命中)。触发:做 XX 特效 / 视效、vfx 太 cheap、重做掉落 / 拾取光效、加个爆开 / 光环 / 拖尾 / 命中特效、攻击特效、枪口火、爆炸、火焰、烟、光束、拆 VFX 参考、派特效单、把 EpicToon 用起来。
---

# VFX Production (Extraction · EpicToon + URP)

世界空间特效(网格、粒子、材质、动效)从参考到进引擎的做法。界面里的动效归 `ui-visual-rework`。

## 硬规矩(勾哥 2027-01-01:「vfx 绝不允许出现白色，实色，描边，vfx 要 3D 的」)

和别处写的冲突时以这四条为准,包括参考图里看到的、旧规范里写的「硬边主形」「白核」「闪白」。

1. **没有白色。** 火芯、枪口、弹体、命中、尾迹、烟、闪光都不许白或近白。最亮处用本色提亮(暖黄、亮青、亮绿)。叠加发光堆到过曝成白也算。受击用来弹的颜色染被打的那一面,不整个刷白。
2. **没有实色。** 每个形从厚到薄、从受光到背光都有明暗过渡,边上散掉。只有弹壳、碎块、炮弹这类实物可以不透明,而且要吃光。
3. **没有描边。** 深色边、浅色边、轮廓一圈更实或更亮、同心色块一层套一层,都算。
4. **是 3D 的。** 主形是摆在世界里的立体网格,走深度,转 30 度还有厚度。朝镜头的平面片只许当几个像素的火星。

另外:同一个形不许绕圆心复制一圈(勾哥:「AI 感，duplicate 感过强」)。烟从弹着点顺着来弹方向长出来,一次一团,轮廓不对称。

例外只有三处,各有自己的口径:时空裂缝或他点名「cyber psycho」的,先读 `cyber-psycho`(那套的亮边是他批过的,白色照样不许);敌方地面预警的淡底色填充,照现行口径第 7 节;铺满一片的大雾和蒸汽,用柔的体积雾,不要求网格。

配色、节拍、颜色语义、敌方预警读 vault `01 - 星际拓荒重构/013 美术/AI记忆/现行口径_怪Boss与局内VFX.md` 第 6、7 节。验收看动态,录屏逐帧看。特效不盖住角色、怪、血条和敌方预警。

## 为什么会反复犯(派单和自查时防这几处)

- **竞品截图只给得出颜色和大小,给不出做法。** 照着截图写,写出来就是「白芯、橙边、硬边」,执行方照字面画成三层平面色块。竞品和勾哥给的参考里火心本来就过曝成白,那是要换掉的,不是要学的。
- **派单里的词会被照字面做。** 「硬边主形」做成贴纸,「亮核」做成白点,「有体量」做成实心块。
- **默认工具画出来就是违规的。** 程序几何加纯色材质没有明暗;`Lab/LabFx` 默认 `_EdgeAlpha` 1(中间透、轮廓实,看着就是描边)、`_ShadeSoftness` 0.05(硬两阶)、不带噪声撕边;Linear 空间里叠加几层就过曝。
- **画的人知道自己画的是什么,看不出问题。** 所以交件要过脚本和转角度,不靠自己说「立体感出来了」。

## 第一步:先拆参考,再写代码

没有参考图不开工;参考还在别的会话手里就先等它,或者自己先找一张,不许「先照文字做、图来了再对」。逐个特效打开图看,优先找看得见线框或分层拆解的实时 3D 特效(Unity / Unreal 的教程、拆解视频),光有游戏截图不够。写成下表,四栏都填了才动手:

| 栏 | 写什么 |
|---|---|
| 形 | 哪个立体网格给的(锥壳、球、弧条、管、碎块),截面多厚,哪头粗 |
| 面 | 颜色从厚到薄怎么过渡(写两到四个色值),哪里吃光哪里发光,边怎么散(噪声吃掉、变薄、破洞) |
| 动 | 每一拍形怎么变,噪声往哪滚,多少秒 |
| 换掉什么 | 参考里的白芯、硬边、描边、平涂各换成什么 |

前三栏推不出来就写「推」,不许只填颜色和尺寸。

## 第二步:怎么画才有体积

1. **形:** 火焰喷流是弯的锥壳或喇叭壳,爆炸和火球是十来个大小悬殊的圆团融成一团(见下面「火球和烟」),刀光是躺在挥砍平面里的弧条,光束是圆管,枪口焰是小锥加一两根火舌,余火是立在地上的弯曲火舌,烟是一团大中小叠成的不规则体。现成的形先查工程的能力地图。
2. **面:** 着色器按厚薄(法线和视线的夹角)或沿长度取一条渐变色带:厚处亮本色,薄处深一档的同色,再往外透明度到零。轮廓处是最透的,不是最实的。
3. **边:** 两层噪声按不同速度滚,用阈值从边和末端往里吃,吃出缺口和洞;顶点沿法线鼓动,每帧轮廓不一样。
4. **亮:** 叠加发光只给一层,颜色乘下来单通道不封顶也不许三通道一起到顶;要更亮就加饱和、压暗周围,不加白。顶点色写之前先 `((Color)c).linear`。
5. **用 `Lab/LabFx` 时必改:** `_EdgeAlpha` 压到比中心低,`_ShadeSoftness` 放宽,`_RimColor` 的 a 保持 0,`_Unlit` 不设 1。它没有噪声撕边,火、烟、能量要这一项就给它加属性,不另起一套着色器。

### 火球和烟(勾哥 2027-01-01 看榴弹炮车试样:「水泥感和拼接感」,改一版后「又像是棉絮了」)

脚本查不出这几种毛病,六张全过的图照样被否。看到左边的样子,改右边那一处:

| 看着像 | 是哪里错 | 怎么改 |
|---|---|---|
| 水泥、泥塑 | 烟当实体打光,缝里压得太暗,中间一点不透 | 受光主要按「光要穿过多厚的烟」算(薄处亮、厚处暗),表面朝向只占小半;受光面不冲顶;烟冷下来边缘放虚、细的凹凸收掉,只留大团 |
| 拼接 | 火球、小火团、火舌是各自的模型叠在一起 | 全部融进同一团再上色;火舌从团里长出来,跟着火一起收;碰墙按离墙的距离淡掉 |
| 棉絮、絮状 | 细噪声太多、边太碎,整体一起变淡 | 形靠圆团给,噪声只做小起伏;每团从自己中间破开,各团时间错开,整个散开至少占 0.3 秒,不许 0.1 秒内从全挡变成几乎全透 |
| 树莓、熔岩石头 | 鼓包一样大,每个中心各自变灰、缝里留红 | 圆团大小差三倍以上;火成片地退,顶上先变烟,底下最后灭 |
| 剪纸 | 起手那几帧整片匀黄 | 芯亮边深,一开始就带大块的深橙 |

节拍参考(Beyond-FX 塞尔达风格爆炸):头 0.1 秒撑到八成,之后只慢慢鼓;火约 0.5 秒退完;烟再留约 0.5 秒;最后 0.3 秒破开散掉。力气和立体感靠两三块带火尾的碎石往外抛,不靠把火球做大。

战斗里反复出现的命中不照这个时长做:Boom Beach 迫击炮落地逐帧量,黄火约 0.13 秒退完,楼一直看得见。火球盖住目标不超过一半,0.15 秒左右退成半透的烟;上下两团大小不一、往一边歪,不做成正圆(正圆慢慢变大看着像菜花)。

动手前先看这两条:[塞尔达风格爆炸拆解](https://www.youtube.com/watch?v=LzZ_9tmWPS8)(成品从 15:34 起,逐 0.1 秒看)、[卡通烟](https://www.youtube.com/watch?v=dPJQuD93-Ks)。**同一种毛病改两次还被否,就停下来去找拆解视频,不接着调参数。**

样例在 vault `01 - 星际拓荒重构/011_基地星/BB战斗打磨_20270101/试流程_榴弹炮车_20270101/`(`fx.js` 的 `cloud()`)。它是逐像素算的体积,电脑集显上命中那一段只有 27 帧左右,只用来定样子,不许原样搬进手机;进引擎用圆团网格照同样的规矩做,先在真机量过帧率。

## 第三步:先交一个样

一批特效先只做一个,过了下面的门、勾哥看过,再铺开其余的。HTML 打样用同样的网格和着色思路,`MeshBasicMaterial` 和平面图形叠色都不用。

给勾哥看的页面放录好的视频,不让页面现场算:他的默认浏览器是 Edge,显卡绘图一被停,现场算的那半边就整块空白(2027-01-01「我看不到改后」)。录法照试样目录的 `record.py`(每帧都是关键帧,拖动和逐帧才准)。交之前用 Edge 加 `--disable-gpu` 打开,把按钮点一遍。

## 交件门(一项不过就不交,不许自己判「基本可以」)

```bash
py -3 <skill目录>/scripts/vfx_check.py code  <特效代码文件或目录>
py -3 <skill目录>/scripts/vfx_check.py image --base 关掉特效.png --fx 枪口.png 弹体.png 命中.png 收尾.png --out 标注.png
```

1. `code` 列出写死的近白颜色、纯色材质、描边写法,逐行改掉;不是特效的(兵的贴图色、界面)写明。
2. `image` 每一拍都过,原样贴输出。图用同机位的 PNG,背景别选本来就白的地方;JPG 的噪点会让平涂漏报。「放大看一眼」的要打开标注图看红点是不是连成一圈。
3. 镜头转 30 度同一拍再拍一张,形有厚度、前后关系变了才算。脚本查不了这条。
4. 连续 8 帧,没有哪一帧只是另一帧的缩放、平移或淡出。
5. 找一个没参与的 agent 只看图(不给名字和说明),问这几句:哪里发白、哪里是一块平色、哪里有边、哪个像贴上去的平面片;再问一句「哪一格第一眼不像火和烟,像什么」。答出任何一处就改。
6. 和参考同一拍并排,缩到游戏里的实际大小看。

脚本只拦低级错误,过了不等于好看。

## 派单要带的话(整段抄)

> 特效硬规矩,一条不过就不交:没有白色(最亮处用本色提亮,过曝成白也算)、没有实色平涂、没有描边(轮廓不许比中间更实更亮)、主形是立体网格。动手前读 `yide:vfx-production`,先交填好四栏的参考拆解表,再写代码。先只做一个,附 `vfx_check.py` 两条输出、转 30 度的图、连续 8 帧。

派单和拆解里不写「硬边主形」「白芯」「白热」「亮核」「实心」「套色」「描一圈」这类词,要写颜色就写色值,要写形就写是什么网格。总控收件先看转角度那张和标注图,再看好不好看。

---

# 引擎里的工具和坑

## 和界面动效的差别

| 维度 | UI 视效(ui-visual-rework) | **世界 VFX(本 skill)** |
|---|---|---|
| 媒介 | Image/TMP + sliced sprite + 底纹 | ParticleSystem + mesh + 透明/叠加材质 + emission |
| 上色 | sprite 自带色 / Image.color | **运行时 tint**:`ParticleSystem.main.startColor`(Color 模式)+ `MaterialPropertyBlock`(多候选属性) |
| 动效 | DOTween 改 anchoredPosition/scale/alpha | 粒子自演 + DOTween/脚本叠 transform(悬浮/呼吸/pop)+ 一次性 burst |
| 性能 | draw call / 图集 | **粒子数 / overdraw / 叠加混合**;高频生成必须池化,因为特效会被实例化很多份(半透明是默认,控制 overdraw 靠层数、面积和粒子数,不靠改成不透明) |
| 看效果 | F8 截屏(overlay canvas 截图盲) | edit-mode `capture_scene_object`(静态)+ play `ScreenCapture`(运动) |

核心:**VFX 是会动的、会被实例化很多份的、要按类型变色的**。这三点决定了 tint 管线、池化、动效分层是必修。

---

## 盘资产:什么能复用

1. 盘点项目 VFX 包:`Assets/AssetPacks/VFX/Epic Toon FX/`(1300+ prefab:Magic/Sphere・Shield・Aura・Field・Buff・Nova、Explosions/Bubble・Liquid・Sparkle・Glitter、Missiles/拖尾、Environment/Stars・Sparks)+ Hovl Studio 等。
2. **先用 `get_game_object_info(prefabPath=...)` 验单个 ETFX prefab 的结构**:几个 ParticleSystem、`looping`/`playOnAwake`、renderMode(Mesh vs Billboard)、有没有 AudioSource/脚本(ETFX 爆开自带音效+`ETFXPitchRandomizer`,很好用)。单 PS = 轻;多 PS = 注意池化与播放控制。
3. **复用 vs 自建的判断线**:
   - **持续的"形状壳"(泡泡/护盾/水晶外形)→ 自建 mesh**。教训:ETFX 的 MagicShield/AuraSoft 直接当泡泡壳用,渲出来是**一坨软光团**,糊掉模型、读不出"模型在泡泡里"。要读得出形就用球 mesh + 透明材质。
   - **火、爆炸、烟、拖尾、光束这类主形 → 也是自建 mesh**(见上面「怎么画才有体积」)。ETFX 的是朝镜头的软光片和卡通贴图,当主形必犯硬规矩第 4 条。
   - **火星、碎屑这种几个像素的点缀 → 可以用 ETFX 粒子**(Sparkle、Glitter 一类),染成本色,关掉它自带的 Smoke、Glow 和白色子层。
   - 复用范式抄 `MeteorStrikeAttack._impactVfxPrefab`(serialized prefab → Instantiate → Destroy(lifetime))或池化版 `Gameplay.Effects.PoolableVFX`。

---

## tint 管线(按类型变色,有个 alpha 陷阱)

每个 type 一个主色。复用 `Gameplay.Drops.PickupAuraVFX` 的范式(或照抄它):

- **粒子**:只在 `main.startColor.mode == Color` 时改 `startColor`,Gradient/TwoColor 是美术作者意图、不要动。
- **Renderer**:用 `MaterialPropertyBlock` 写**多候选颜色属性**——`_BaseColor`(URP Lit/Unlit)、`_TintColor`(粒子/ETFX)、`_Color`(legacy)、`_EmissionColor`。写一个 shader 没有的属性是无害 no-op,所以全写一遍 = 跨 shader 稳。
- **tint-root 模式**:给一个 `_tintRoot` Transform,`GetComponentsInChildren` 一次性 tint 整个 VFX 子组(壳+光晕)。

⚠️ **三个硬坑:**
1. **tint 无法变色相,只能乘(变暗/滤色)**。蓝球 tint 紫 ≠ 紫。所以**按主色 hue 选最近的颜色变体**(MagicShield 有 Blue/Green/Yellow/**Purple**;AuraSoft 只有 Blue/Green/Yellow),tint 只做微调。
2. **运行时 tint 会把透明材质的 alpha 写成 1 → 泡泡变实心**。解法:**固定类型的透明壳在 build 时烘焙好颜色+低 alpha,放在 `_tintRoot` 之外**(别让运行时 tint 碰它);只有运行时才知道颜色的(装备稀有度)才走 tint。
3. **模型 emission 别太猛**(*1.2 会糊成白球,犯硬规矩第 1 条);*0.4~0.5 让模型显出饱和本色,当泡泡里的"核"。

---

## 掉落物的结构(可作模板)

一个世界拾取物的视觉 rig(全部由 editor builder 幂等装配,**改 builder 不手摆**):
```
root
├── Model (modelContainer)   // mesh,轻 emission(*0.5)显本色;PickupBase 驱动旋转/bob
├── BubbleShell              // 球 mesh + 烘焙染色透明材质(alpha~0.28,轮廓不加亮边,
│                            //   高光不许打成白点);放 _tintRoot 之外避免 alpha 被改实
└── VFX (= _tintRoot)
    └── InnerGlow            // ETFX AuraSoft(按 hue 选变体),小 scale(~0.22)做核心光晕
```
透明材质 URP 设法(脚本):`_Surface=1, _Blend=0, _SrcBlend=SrcAlpha, _DstBlend=OneMinusSrcAlpha, _ZWrite=0, EnableKeyword("_SURFACE_TYPE_TRANSPARENT"), renderQueue=Transparent`。

---

## 动效手段(按需挑)

叠在静态 rig 之上,按物件的作用挑着用,不是越多越好。参考资料 10.7 要求没事发生时画面干净,地上常驻的东西要克制;掉落的出生和拾取那一下要利落(参考资料 10.3:各约 0.2~0.3 秒,不超过 0.5 个角色宽,这些是参考值):
- **原地悬浮**:旋转 + 正弦 bob(`PickupBase` 已有)。
- **呼吸**:模型 scale 叠 `1 + sin(t)*0.06`,有生命感。
- **spawn pop-in**:出生时 scale 0→1 走 `EaseOutBack`(过冲),"有重量地出现"。
- **散射**:从死亡点 ease-out 爆开一小段再停(loot 的手感)。
- **飞向玩家 / 原地等**:磁吸(`_alwaysMagnet` 无限距离 + `_magnetStartDelay` 落地停顿)vs 关磁吸走过拾取——**按掉落物语义分**(钱/经验/loot 飞、补给/buff 原地)。
- **拾取爆开**:在拾取点放一次性 burst(池化),颜色是该物的本色;主形照「怎么画才有体积」自建。

---

## 玩家侧反馈(订阅事件,集中一处,池化)

一个 `*FeedbackController` 订阅领域事件(掉落系统用 `DropEvents.OnPickupCollected(type,amount,worldPos)`),按 type 表驱动:
- **身上光效**:把 tint 后的特效**挂到玩家**(范式抄 `HitFeedback` 的池化 splash)。高频类型(金币/经验)别每次 new 一个光环→**单实例 re-pulse**(`ps.Clear()+Play()` + 重 tint),防刷屏+省。脚环用 `MagicFieldWhite`(素材是白的,必须染成本色才能出现在画面里),build 时把 `main.loop=false` 让它一次性。
- **上升 icon**:world→screen 飘窗,复用 `UIDamagePopupWidget` 范式(池化 + DOTween 上浮 + CanvasGroup fade)。挂 `UICanvasLayerManager.GetLayerContainer(UILayer.HUD)`;`Camera.WorldToScreenPoint` →(behind-camera 判 z<0 跳过)→ `RectTransformUtility.ScreenPointToLocalPointInRectangle`(overlay canvas 传 null camera)。
- 颜色心智:**玩家身上闪红 = 受伤**,所以"回血"光效用**绿**不用红。

池化提示:`PoolService.Get(prefab)` 不存在会自动建池(size 5),burst/popup 低频可懒建;高频(金币)预热。`PoolableVFX` 只 Clear+Play **自身**那个 PS——多 PS 的 ETFX,子粒子要 `playOnAwake=true` 才会在 pool 激活时播,根上设 `_overrideLifetime`。

---

## 在引擎里看效果

**先 edit mode 定静态,再 play mode 验运动+反馈。** 别一上来全在 play 里调——play 有怪/暂停/升级面板/失焦坏帧干扰。

1. **静态(edit mode,最可靠)**:脚本(`unity command script run`,Coplay `execute_script` 兜底)把各 type prefab `PrefabUtility.InstantiatePrefab` 排一行到一个 parent → `capture_scene_object(parent)` 一张图看**颜色对不对、模型读不读得出、壳子在不在**。粒子在 edit 里不自动播没关系,这步只判静态。用完删 parent、别存场景。
2. **运动 + 反馈(play mode)**:走 `playmode-verify-iterate` 的纪律(失焦不冻结、分步驱动、state dump 是权威)。
   - 进局内主玩法走真入口(从主页一路点进远征)。
   - 直接 `PoolService.Get(prefab)+Initialize(pos)` 在玩家周围生成各 type,看悬浮/飞-停/壳子光晕。
   - 验拾取反馈:生成在玩家身上触发 collect,**state dump 数 popup 数 / body-glow 实例 / 玩家 StatusEffectHandler.ActiveEffects**(overlay canvas 的 popup 截图是盲的,只能 dump);`ScreenCapture.CaptureScreenshot` + PowerShell 裁中心区 Read 判 3D 视觉。
3. **对比上线级再迭代**(最终验收走上面的「交件门」):每轮问"差在哪"——糊(光团太大/emission 太猛)、读不出泡泡(壳用了粒子不是 mesh)、色不对(tint 想变色相了→选变体)、没生命(缺呼吸/pop/burst)。一次只改能定位的一项,重跑 builder→重测。

---

## 已验证会翻车的坑速查

| 现象 | 根因 / 修法 |
|---|---|
| 泡泡/护盾是一坨软光团、糊掉模型 | ETFX shield/aura 是软粒子;形状壳改用 **球 mesh + 透明材质** |
| 泡泡 tint 后变实心球 | 运行时 tint 把 `_BaseColor.a` 写成 1;固定类型烘焙颜色 + **壳放 `_tintRoot` 外** |
| tint 想把蓝变紫但变暗了 | tint 是乘法、不能加色相;**按 hue 选最近颜色变体** |
| 特效做成一圈边的贴纸 | `Lab/LabFx` 默认轮廓最实;`_EdgeAlpha` 压到比中心低 |
| 几层发光叠出白心 | Linear 空间叠加过曝;只留一层叠加,别的改半透明 |
| 模型糊成白球 | emission 太强;降到 *0.4~0.5 |
| 高频拾取光环刷屏/掉帧 | 身上光效**单实例 re-pulse**,别每次实例化 |
| 多 PS 的 ETFX 池化后只播一个 | `PoolableVFX` 只控根 PS;子粒子设 `playOnAwake`,根设 `_overrideLifetime` |
| 上升 icon 截图看不到 | GameScene 是 ScreenSpaceOverlay canvas,截图盲;用 **state dump** 数实例 |
| play 里调视效老被打断 | 怪/auto-combat/升级面板/失焦坏帧;静态评估挪 **edit mode** |
| 别人同开编辑器,脚本执行偶发 timeout / play 态被清 | 并发 domain reload;重试 + 关键值 dump 核实,只在别 session 占 Play 时才等 |
| dump 实例 `GameObject.Find("X")` 得 null 假阴性 | `Instantiate` 出的实例名是 `X(Clone)`;用子串匹配或 reflect 控制器持有的实例字段,别用精确 Find |
| dump 池化对象数=0 假阴性 | 池化对象秒级归池,`FindObjects(Exclude inactive)` 漏掉曾生成的;用 `Include` inactive(池对象不销毁=曾用过)或生成后即时 dump |
| 找模型/资产 Glob/Grep/Read 全找不到 + subagent 编造路径 | asset 包常被 `.gitignore` 忽略 → ripgrep 系工具(Glob/Grep/Read)+ Explore agent **全盲**;改用 Unity `AssetDatabase.FindAssets("name t:GameObject")` 经 `unity command script eval`(Coplay `execute_script` 兜底)查真库,渲染 contact sheet 肉眼挑 |

---

## 收尾(同 feature 流程)

编译干净(`unity command console status` + grep 日志 `error CS` 交叉验证)→ edit-mode 静态过 + play-mode 运动/反馈 dump 过 → 按 vault 记忆规矩写进对应系统的 `AI记忆/`(builder 入口、配方、踩坑)→ 推进了产品就 `progress.js bump` → 问勾哥上传 Planyway。配套:`ui-visual-rework`(UI 面)、`playmode-verify-iterate`(测试闭环)、`gaoguang-3d`(AI 模型入库与修观感)。

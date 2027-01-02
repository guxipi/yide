# 进 Unity 时看:体积序列怎么搬、盘资产、tint、掉落物、坑

勾哥批了 HTML 稿才进引擎。坐标、米、秒、色值在起手包里就是 Unity 的,照搬。

## 体积序列落进 Unity

序列图是 1024 见方、8×8 格,R 受光、G 温度、B 不透明度。导入设成线性(不勾 sRGB)、不生成 mipmap、不压到会串色的格式。着色器按 起手包 `kit/lib/soft.js` 里 `paint` 那一段写:温度查 [冷, 中, 热] 三个颜色,受光乘烟色,不透明度乘软粒子(场景深度减自己深度,除以化开的米数)。混合是预乘:源 One,目标 OneMinusSrcAlpha,发光的部分把输出的 alpha 乘小。

**帧号、格号、翻面标记从顶点传到片元以后必须 `floor(x + .5)` 取整再用。** 不取整,插值出来的 2.9999 会取到隔壁格,N 卡上满屏网点,核显上看不出来。

照地和照楼的光在 HTML 里是改模型着色器加的(`F.light`,同时最多 6 盏,取最亮的)。Unity 里要么给 `Lab/LabLit` 传同样的几盏,要么在地上贴一张软光加楼染色,别用实时点光一发一盏。

同屏数量:单个攻击 160 到 190 个粒子以内,几十人混战时同一栋楼的碎石、黑烟按楼限量(`F.ration`、`due`)。手机帧率没有量过,铺开之前先在真机量一种。

用 `Lab/LabFx` 画网格件时:`_EdgeAlpha` 压到比中心低,`_ShadeSoftness` 放宽,`_RimColor` 的 a 保持 0,`_Unlit` 不设 1。默认值画出来就是一圈边的贴纸。顶点色写之前先 `((Color)c).linear`。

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
   - **火、爆炸、烟、拖尾、光束这类主形 → 用体积序列**(见下面「体积序列落进 Unity」)。ETFX 的是软光片和卡通贴图,没有厚度和受光,当主形一定像贴纸。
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
- **拾取爆开**:在拾取点放一次性 burst(池化),颜色是该物的本色;主形用体积序列,不拿 ETFX 顶。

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
3. **对比上线级再迭代**(最终验收走 SKILL.md 的「交件门」):每轮问"差在哪"——糊(光团太大/emission 太猛)、读不出泡泡(壳用了粒子不是 mesh)、色不对(tint 想变色相了→选变体)、没生命(缺呼吸/pop/burst)。一次只改能定位的一项,重跑 builder→重测。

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

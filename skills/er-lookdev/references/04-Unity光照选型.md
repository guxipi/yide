# 04 Unity 光照系统选型和手机成本

来源标记:〔读〕〔测〕〔推〕同 01。主要来源:Unity 6.0 手册的 URP 光照各页、电子书《Introduction to URP for advanced creators (Unity 6 edition)》第 33–104 页、《Optimize your game performance for mobile, XR and the web (Unity 6 edition)》第 50–57 页、Android 开发者站的 Unity 手机光照指南、Riot VALORANT 文章、Unity 的 Survival Kids 文章和 Galactic Colonies 案例。数字是 Unity 6.0 的,换版本要核。第六节是 2026-11-27 在工程的编辑器里(6000.3.5f2 / URP 17.3)用 `scripts/unity_lookdev_lab.cs` 做的实测。

工程当前的渲染设置先读真值再谈方案:`Assets/Settings/` 下的 RP Asset(阴影分辨率、距离、级联、软阴影档、每物体灯数上限、探针系统)和 Renderer(渲染路径、挂了哪些 renderer feature 及其参数),以及 `ProjectSettings/QualitySettings.asset` 里各档用的是哪个 RP Asset。

## 一、每种光用什么实现

| 要的光 | 可选机制 | 手机代价 | 限制 | shader 要接什么 |
|---|---|---|---|---|
| 暖色太阳主光和它的投影 | 实时或混合方向光加阴影图;混合 + Shadowmask(静态影烘、动态影实时);混合 + Subtractive(静态的直接光和影都烘进光照图);全烘加 blob 影 | 主光逐像素是最便宜的实时光。投影代价跟投影物数量(由 Max Distance 决定)、级联数、分辨率、软阴影采样数走 | 只有一盏方向光能投影。Subtractive 下烘焙影和实时影混不对,只有一个 Realtime Shadow Color 可调。Shadowmask 每个像素最多 4 盏混合光重叠,多一张贴图 | 主光阴影关键字、软阴影关键字、`GetMainLight(shadowCoord)`、ShadowCaster pass;烘焙影再加 `LIGHTMAP_SHADOW_MIXING`、`SHADOWS_SHADOWMASK` |
| 冷色天光补光 | 环境光设成 Gradient(天 / 赤道 / 地)或 Color,按 SH 求值;或烘进光照图、探针、APV | SH 求值几乎免费;RP Asset 的 SH Evaluation Mode 可选逐顶点 | 只有 Gradient 和 Color 模式能实时改;Skybox 模式要重烘。环境光本身不认几何遮挡 | `SampleSH` 或 `SAMPLE_GI`;`EVALUATE_SH_*` 关键字 |
| 地面反弹 | 渐变环境光的地面色(免费,但只是给竖直面和朝下的面染一点色,见第六节实测);烘焙 GI;一盏不投影、从下往上的方向光 | 前两种没有运行时灯的代价 | 地面色不随高度变、不认遮挡,竖直墙上只占约 11%;烘焙反弹是静态的;第三种占一个附加光名额,而且不认遮挡 | 烘焙的要光照图关键字和 Meta pass |
| 招牌、路灯的局部有色光 | 烘焙点光 / 聚光 / 面光(面光只能烘);烘焙自发光(材质 Emission GI 设 Baked);不投影的实时附加光;带 cookie 的聚光代替实时影;加色面片、贴花、光晕面片 | 烘的没有运行时代价。点光投影等于六张聚光阴影,文档建议手机上少用或不用 | Forward 路径每个物体最多 8 盏附加光,手机每个相机 32 盏。烘焙光只有漫反射没有高光。烘焙自发光只照亮静态物体,动的要靠探针 | 附加光关键字和循环;烘的要 `LIGHTMAP_ON`、Meta pass 输出自发光 |
| 接触和遮挡的压暗 | 光照图里的烘焙遮蔽;SSAO renderer feature;blob 或投射面片影;画的或顶点色遮蔽 | SSAO 要深度法线预通道,各参数代价见 03 | SSAO 只对不透明物体;After Opaque 会和烘焙遮蔽压两遍 | `_SCREEN_SPACE_OCCLUSION`、DepthNormals pass |
| 玻璃反射 | 烘焙反射探针;天空盒回退;在自己的 shader 里采一张手做的 cubemap 或 matcap | 文档建议低端手机关掉探针混合和 box projection;探针对合批代价高 | 每个物体最多 2 个探针;URP 没有屏幕空间反射 | 探针关键字,或直接采 cubemap |

## 二、数字和上限(Unity 6.0)

灯:

- Forward:每物体 9 盏(1 主 + 8 附加);每相机附加光桌面 256、手机 32、OpenGL ES 3.0 及更早 16。
- Forward+ 和 Deferred:每物体不限。Forward+ 没有逐顶点光、主光关不掉、每物体上限设置无效。Deferred 在手机上「性能影响大」且没有 MSAA。文档推荐手机用 Forward。
- 逐顶点的附加光只在 Forward 下有。

阴影:

- 级联 1 到 4,只给主光。没有面光阴影。
- 软阴影档:Low 是 4 次采样(「手机平衡」),Medium 是 5×5 tent(默认),High 是 7×7 tent。Unity 6 起可以逐灯覆盖。
- 文档例子:把 Max Distance 从 40 砍到 10,1024 的阴影图在近处比 2048 还清楚(级联 1)。电子书:风格化小场景里阴影图超过 1024 反而「太锐」;小场景级联数 1 最好。
- 文档明确认可「低分辨率 + 软阴影」当成一种美术手法,1024 软影和 4096 硬影观感相当。
- 附加光阴影图集最多装 16 张,点光一盏占 6 张。
- Screen Space Shadows feature 观感不变,但强制一次深度预通道,对手机的分块渲染 GPU 不利。

光照图:

- 默认:Progressive CPU、最大反弹 2、边距 2 像素、最大 1024、Directional 模式、带遮蔽。
- Directional 光照图占约两倍显存。Lightmap Resolution 翻倍,像素数变四倍。室外间接采样 128 左右常常够。
- Arm 的建议:Lightmap Resolution 从每单位 5 到 10 像素起步。
- UV:光照图 UV 在第二套(uv2),必须在 0..1 内、面不重叠、岛之间至少隔 2 个完整像素。用 UV Overlap 绘制模式查(红色像素)。

APV:

- 每块 64 个探针,默认间距 1 / 3 / 9 / 27 m,每像素采最近的 8 个探针。
- 没找到任何手机上的性能或内存数字。要用先在目标机上量。

其它:

- Rendering Layers 用于让某盏灯只照某些物体,Forward 下对灯的代价「可忽略」。
- 文档的手机配置建议:关 Depth Priming;附加光关掉或逐顶点;软阴影关掉或降档。

## 三、同类游戏怎么选的

- VALORANT:场景只用离线烘的光照图(存入射光和主方向,只有漫反射);角色吃一盏风格化的方向光加最近的间接光样本并按区域钳制;可玩空间里没有动态投影。
- Survival Kids(Unity 6 URP,Forward):一个太阳;为了能改光的颜色和强度没用光照图,用探针加更重的遮蔽补;从自写探针系统换到了 APV;影子是四分之一分辨率的屏幕空间通道,三种阴影色之间混;后处理只留色调映射、bloom、调色。
- Galactic Colonies(俯视手机游戏,较老的 Unity):每个模块化建筑 prefab 在专门的烘焙场景里烘,光照图、第二套 UV、缩放偏移存进 prefab;每个生态一张共用光照图;假高光用写死的太阳方向;假影子网格。

## 四、烘焙流程和坑

流程:

1. 静态物体勾 Contribute GI;大面选 Receive GI = Lightmaps,小物件和自发光网格选 Light Probes(省图集)。
2. 灯设成 Baked 或 Mixed,选场景的 Lighting Mode。
3. 先用低分辨率和 GPU 烘焙器迭代,定了再提高。
4. 用每个 renderer 的 Scale In Lightmap 给看不到的、平光的、很小的物体少分像素。俯视游戏里朝下和背对镜头的面也算。
5. Generate Lighting。

坑:

- 自写 shader 烘不出东西:先查 `LIGHTMAP_ON` 关键字和 Meta pass。
- 烘焙光没有高光。
- 过滤可能让物体相接处的接触影断开,电子书建议换 A-Trous 滤波。
- prefab 化或运行时生成的静态物体:光照图索引和缩放偏移存在场景的光照数据里,不在 prefab 里。老做法是烘的时候记下 `lightmapIndex` / `lightmapScaleOffset`,实例化后重新赋值,并且这类 prefab 不开 Batching Static(静态合批会改 UV)。这条只有论坛级别的旧资料,Unity 6 上没验证,用之前上真机试。
- 探针组按物体包围盒中心采一次,大物体和多部件物体会出现不连续,用共用的 Anchor Override 修。稀疏的探针会让亮度穿过暗处的缝。
- 叠加加载场景后探针不会自动重新四面体化,加载完调一次 `LightProbes.Tetrahedralize()`。
- APV 是烘好的固定网格。运行时生成的建筑能逐像素吃到 APV 的光,但它自己不挡光、不反弹;生成在烘焙时是空地的位置,采到的是「露天」的探针。〔推〕
- APV 漏光按这个顺序修:加厚墙 → Probe Volumes Options 的各个 bias 和 Leak Reduction Mode → 用 rendering layer 把室内外网格分开 → Dilation 和 Virtual Offset → Probe Adjustment Volume 把探针标为无效。

## 五、手机上的软阴影配方

有出处的设置:

- 只让太阳一盏灯投影,附加光的 Cast Shadows 关掉。
- Max Distance 设成刚好盖住镜头能看到的范围;这个距离小的时候级联数用 1。
- 主光阴影图 1024(高档 2048),开软阴影;低中档用 Low(4 次采样),高档用 Medium。过滤在分块渲染 GPU 上贵,要在真机上量。
- 减少投影物:小物件关 Cast Shadows,复杂的楼和车用简化的「只投影」代理网格。
- 逐灯调 Depth Bias 和 Normal Bias;太大影子会和物体脱开。
- 手机上不用 Screen Space Shadows feature。

补充(第一条已实测,其余推断):

- Max Distance 是从相机量的,不是从角色量的。我们的镜头在 40 m 外,能看到的地面离相机 33 到 52 m,所以贴合值是 53 m 上下,砍不到 10 或 20;设得比最近的地面还小,影子直接全没。级联用 1(第六节)。〔测〕
- 静态楼的影子可以烘(Shadowmask 或 Subtractive,软硬由 Baked Shadow Angle 定,运行时免费,但不会动),也可以留实时(和动态物体的影子完全一致)。
- 低档机上角色和车用 blob 面片影。
- 低分辨率加软阴影会藏住锯齿,代价是细东西(杆、线、招牌)的影子会丢,宽滤波在镜头移动时会闪。

## 六、实测(2026-11-27)

做法:`unity command script run --file scripts/unity_lookdev_lab.cs --entry LookdevLab.Run`,内存编译;在预览场景里搭一个小场景(地面、楼块、细杆、栅栏、球、方块),用 Mobile_RPAsset 和 Mobile_Renderer 的内存副本渲染,打开的场景、工程资产都不动,跑完全部销毁。相机俯角 46 度、FOV 25、离脚下 40 m、1080×2340(屏幕上约 130 像素每米);材质是 URP Lit(去掉高光和反射),不是 CityLit,下面的数说的是 URP 这几个系统本身的行为。Render Scale 0.8、MSAA 4 跟资产一致,后处理关。对照图在 vault `01 - 星际拓荒重构/07 - AI上下文/翼德地编学习_附图/Unity实验1…4`,数字在同目录 `Unity实验_数字.json`。

### 三色渐变环境光的地面色能不能当地面反弹

天色 (0.55, 0.65, 0.95)、赤道色 (0.45, 0.50, 0.70) 不变,只换地面色:

| 地面色 | 背光竖直墙 | 球的背光下侧(法线朝下 30 度) | 影子里的地面 |
|---|---|---|---|
| 等于赤道色(对照) | #616E9C | #737B9C | #4A567F |
| 暖橙 (0.95, 0.60, 0.30) | #74709A | #8F7E90 | #49567F |
| 黑 | #5C6894 | #6C718E | #4A567F |

- 地面色确实会染到竖直面和朝下的面上,朝上的面完全不受影响。把环境探针按方向求值,地面色的占比:法线朝上 0,朝上 30 度 2%,水平(竖直墙)11%,朝下 30 度 29%,正朝下也只有 54%。Unity 把三色投影成了球谐,过渡被抹得很平。〔测〕
- 墙从上到下颜色一样(顶、中、底三个采样点完全相同):它没有距离衰减,30 层楼的顶上和墙根吃到一样多的「地面反弹」;也不认遮挡。〔测〕
- 结论:能用,但它是给背光面整体加一点暖色的染色项,不是反弹。竖直墙上只有 11% 的权重,要看得见就得把地面色给得很饱和很亮(上表暖橙那一行,墙的红通道只从 97 升到 116)。真实反弹「墙根强、往上衰减」的样子它给不出,要靠 03 第三节那层按高度的渐变,或烘焙。〔测;做法推〕

### 阴影 Max Distance 从 90 砍到贴合镜头

镜头能看到的地面离相机 33.4 到 51.9 m,贴合值取 53。硬阴影下量楼块影子边缘的过渡宽度(10% 到 90%),和 6 根 4 cm 宽、间距 16 cm 的栅栏影子能数出几根:

| 距离 | 阴影图 | 级联 | 影边宽 | 栅栏 |
|---|---|---|---|---|
| 90 | 2048 | 1 | 5.5 cm | 4 / 6 |
| 53 | 2048 | 1 | 3.0 cm | 6 / 6 |
| 90 | 1024 | 1 | 11 cm | 2 / 6 |
| 53 | 1024 | 1 | 7 cm | 4 / 6 |
| 90 | 2048 | 2 | 7.5 cm | 糊成一片 |

- 影边宽度和距离成正比(53 / 90 = 0.59,量到 0.55)。砍到 53 之后,1024 的图(7 cm)接近 90 时 2048 的图(5.5 cm),差不多买回一档分辨率,也就是四分之一的阴影图像素。〔测〕
- 因为相机在 40 m 外,这个镜头砍不到文档例子里的 10(那是近景相机的数)。再想清楚只能加分辨率,或把相机拉近。〔测〕
- 两级级联比一级还糊:默认分割把第一级给了离相机最近的那段,而我们最近的地面都在 33 m 外,第一级盖的全是空气,看得见的地面全落在只有一半图集的第二级里。远距离长焦镜头用一级。用多级的话,先算第一级的范围有没有盖到地面。〔测;原因推〕
- 1024 加硬阴影时,10 cm 粗的细杆影子时有时无(这次在 53 / 1024 下整根消失只剩杆尖)。细东西的影子在低分辨率下不可靠。〔测,只有一个样本;原因没查〕

### 软阴影三档在游戏镜头下的差别

距离 53、一级级联:

| 档 | 2048 影边 | 1024 影边 | 栅栏(2048) | 细杆影子对比(2048) |
|---|---|---|---|---|
| 硬 | 3.0 cm | 7 cm | 6 根分明 | 0.38 |
| Low | 5.5 cm | 12 cm | 糊成一片 | 0.33 |
| Medium | 10 cm | 18.5 cm | 糊成一片 | 0.21 |
| High | 13.5 cm | 26.6 cm | 糊成一片 | 0.16 |

- 屏幕上 1 cm 约 1.3 像素:2048 下 Low 的半影约 7 像素、Medium 13 像素、High 18 像素;1024 下各翻一倍。角色肩宽约 60 像素,2048 Medium 的半影是肩宽的五分之一,读起来是「软但有形」;1024 High 的 35 像素已经接近糊成一团。〔测〕
- 档位越高,细东西的影子越淡:10 cm 的杆在 High 下对比只剩硬阴影的四成;栅栏这种密排的细件在任何一档软阴影下都并成一块。要保细影子就用 Low 配 2048,或者这类件不投影、改用别的办法。〔测〕
- 文档说的「1024 软影和 4096 硬影观感相当」没有试 4096。

### SSAO 和烘焙遮蔽叠加

数字和结论在 03 第四节(After Opaque 是相乘,shader 内是取 min;Falloff 按相机距离衰减,60 在我们的镜头距离上只剩一两成)。

## 七、实测(2026-12-12,曼哈顿窄巷街块,真实街区的件,RTX 5080)

工地和脚本:vault `013 美术/城市Lab/Manhattan_精模替换_20261201/polish/softlight_misfitz_20261211/sf/`(`sf_bake.cs`、`sf_lab.cs`)。全在副本场景和副本材质上做。

### 只烘一小块要多久

- 124 米见方的街块,321 个渲染器进光照图(39 万顶点),外围 193 个只投影不占图(`scaleInLightmap = 0`)。Progressive GPU、Shadowmask 模式、直接光 32 采样、间接光 256、环境 256、2 次反弹、遮蔽 1.5 m、不压缩。
- 每米 6 像素、单张上限 2048:生成光照图 UV 8.0 秒(`Unwrapping.GenerateSecondaryUVSet`,逐网格),同步 `Lightmapping.Bake()` 57.9 秒,出 2 张 2048 加 3 张 1024。
- 每米 12 像素、单张上限 4096:80.9 秒,出 2 张 4096 加 2 张 256。
- 所以「局部街块真烘焙做参照」是一两分钟的事,可以随手做,不用回避。

### 烘之前先查的两件事

- **场景里上千米的大片(海面、远景地台)要先设 `scaleInLightmap = 0`。** 第一次没设,海面两个三角形按每米 0.8 像素也占掉一整张 2048,把街块里的地面挤到每米 2 到 4.6 像素(设的是 6),人行道影边成台阶。烘完用「三角形世界面积对光照图 UV 面积」算每个渲染器实际拿到的每米像素数,比设置值低很多就是被挤了(`sf_bake.cs` 的 `Diag`)。
- **不是为光照图做的网格,自动 UV 能烘但有毛病。** 150 米一块、好几层叠着的地面:叠在下面那层整片烘成全影(shadowmask 0,正常,它被上层挡着);图块接缝在人行道上留细黑线。有一层沥青烘出来的数据是对的(取点核对过),画面上却没显示出楼影,原因没查清。

### Unity 的烘焙软影和自己用射线算的对不对得上

太阳 `shadowAngle = 9.2`(度)烘出的 shadowmask,和自己用 `RaycastCommand` 按太阳盘半径 0.08 弧度(直径 9.2 度)算的地面可见度图,在露天铺砖和沥青上随机取 3 万点:判成影还是光一致的占 93.1%,数值平均差 0.096。所以 `shadowAngle` 是太阳盘的直径(度),两条路出的软影形状可以互相替代。〔测〕

### 自写 shader 接 shadowmask 和间接光照图的最小写法

试验 shader(CityLit 的副本)加这几样就能吃 Unity 的烘焙结果,不用整套换成 URP Lit:

- `#pragma multi_compile _ LIGHTMAP_ON`;顶点里 `lmUV = uv2 * unity_LightmapST.xy + unity_LightmapST.zw`。
- 片元:太阳可见度取 `SAMPLE_TEXTURE2D(unity_ShadowMask, samplerunity_ShadowMask, lmUV).r`(太阳占第 0 通道时),环境光换成 `SampleLightmap(lmUV, normalWS)`。
- 加一个 Meta pass(`LightMode = Meta`,顶点用 `UnityMetaVertexPosition(positionOS, uv1, uv2)`,片元把固有色交给 `UnityMetaFragment`),不然反弹光没有颜色。
- 渲染器要 `ContributeGI`、`receiveGI = Lightmaps`,网格要有第二套 UV。

### 编辑器里脚本拍图,新 shader 和新变体的第一拍不可信

刚写出来的 shader,或者第一次用到的关键字组合(这次是第一次带 `LIGHTMAP_ON`),第一拍整片是淡蓝青色:编辑器在后台编译这个变体,先拿占位 shader 画。`ShaderUtil.allowAsyncCompilation = false` 设了也没挡住。做法:同一组参数拍两遍,用第二遍;交图前查整图蓝通道均值是不是比红通道高出一截(这次用的门槛是 15)。

## 没读到、待补

Arm「Real-time 3D Art Best Practices: Lighting」原文(页面空壳);URP light cookie 专页(404);环境光 Gradient / Color 模式的专页;blob 影、加色面片霓虹光晕没找到专门资料。第六节的实测用的是 URP Lit 和预览场景,没有在 CityLit 和真实街区上重复(第七节是在真实街块上做的另一组);4096 阴影图、Shadowmask 和 Subtractive 没试;全部是编辑器里的画面对比,没有真机耗时。

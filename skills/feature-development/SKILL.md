---
name: feature-development
description: 在 Extraction 里把一个功能做完整并自测,外加卡住时的破局。触发:做功能、补全功能、把 XX 功能做完整、实现 XX 系统、这块没接通、卡住了、原地打转、试了几次都不行。
---

# Feature Development (Extraction · 分块 / 规划 / good practice / 卡住急救)

把"做一个大功能 / 调查并补全一个半成品功能"做到**完成度高、测过、可交付**的元流程。本 skill 是**编排层**,具体活儿交给 companion skill,但纪律和顺序在这里。卡住、打转时看文末附录。

> 核心信念:**做完 > 做大;先摸清全局再动手;改真源不打补丁;进 Play 真测;V2 断点专门找。**

---

## 第〇步:先判断这是"建新功能"还是"补全旧功能"

两种入口,流程同源但侦察重点不同:
- **建新功能**:先查同类手游怎么做(默认动作,带引用)。功能做什么、规则和数值以 vault 对应系统的 Anchor / GDD 为准(按 vault `CLAUDE.md` 的路由读);工程侧的实现文档(施工图、HANDOVER)放工程 `Claude Feature Docs/<feature>/`,不在那里另写一份设计结论。
- **补全/调查旧功能**(更常见):假设它是**"写了一半没接通"**。Extraction 里这种标本极多——典型形态见第三步。别假设"没做",先假设"做了一半,断在某处"。

范围/边界拿不准:先查真源(vault 设计文档、Config Hub、引擎实读)。真正影响方案的二选一一次弹窗问全;其余自己定,在交付里写明假设。琐碎可逆的小改直接做。

---

## 第一步:并行侦察建立全局认知(大功能严禁自己一行行读)

大功能的代码/文档面铺得开,**用 subagent 并行 fan-out** 比自己顺序读快一个数量级,且不污染主上下文。实战里一次开了 5 个 `Explore` agent:

| Agent | 任务 |
|---|---|
| A | 深读整个 feature 的实现代码(所有 .cs),产出系统地图 + 数据模型 + 现有数值清单 + 完成度 |
| B | 读 vault 该系统的设计文档(Anchor / GDD)和现行口径,再读工程 `Claude Feature Docs/<feature>/` 的实现文档,产出设计意图 + 已决定/未决 + 文档和代码对不上的地方 |
| C | 摸经济/数值衔接面(这功能产/耗什么货币、与主线怎么挂) |
| D | 摸 UI 层:每个 panel 的 serialized 字段 + public API + 动态内容构建方式 |
| E | 摸服务端:CloudCode 已有/缺哪些端点、部署方式 |

**设计局内机制、表现或 UI 之前先查游戏已有的件**(勾哥 11-30:「你要看游戏内有什么再设计啊，不然每次都相当于设计不同的游戏」)。方案里每出现一个局内表现或 UI 件，先查能力地图(Extraction 仓 `.claude/skills/er-reuse-first/`,按关键词 Grep `map/`、`flows/`、`all/`,读法见同目录 `SKILL.md`),没命中再在 `Assets/Scripts/Gameplay` 按功能词 Grep(armor / shield / friendly / follow / escort / extraction…),按内容和按文件名两种搜;找到现成件就写「复用 X」并给文件名，在它上面设计，不另造一版。HTML 稿复刻这些件照游戏实拍画。

**不是为了改界面而做的 HTML 稿(玩法试玩、引导流程、演出和特效预演、落地稿),界面和场景直接复用游戏里实际的**(勾哥 12-11:「不是以redo UI 为目的的 HTML 就尽量使用 unity 内的实机 UI， 不要自己创新」「如果不是 UI redo HTML 需要直接复用游戏内的实际UI，实际场景，当然之前不存在或是令人 confuse 的 UI component 需要用 CARGO kit 风格，绝区零审美」)。HUD、面板、按钮、图标照 Unity 实机截图和工程里的 sprite 做(版式、位置、配色都照);场景用游戏里那张图的实机画面或已和实机对齐的试玩稿舞台,人物和怪用真模型,不另搭示意场景。只有两种件可以新画:游戏里原来没有的件,和实机有但让人看不懂的件。新画的件用 Cargo Kit 的件和画风、绝区零审美(酷、利落,不可爱),不自己起一套。spec 和派单写明实机截图和 sprite 的来源;交件带一张「稿内 | 实机截图」并排,和一张新画件清单(件名、是原来没有还是看不懂、为什么)。想顺手改的现有界面不放进稿,单独走 `ui-screen-redo`。当时漏掉的例子:`UnitBarView.SetArmor` 早就有护甲牌，方案却另画了一块钢片。

**不是为了改界面而做的 HTML 稿，界面、场景、怪、角色拿实机的东西当 proxy，大概像实机就行**(勾哥 12-11:「不是以redo UI 为目的的 HTML 就尽量使用 unity 内的实机 UI，同时使用实机场景，使用实机怪，角色」;同日看到总控为还原实机拖慢交付后又说:「大概有实机的 proxy 就行，不要在还原实机场景上过度浪费时间」)。玩法试玩稿、引导流程稿、演出和特效预演稿、落地稿都算。做法:有现成实机截图、sprite、模型渲染就直接拿来用，让人一眼认得出是游戏里的那个件;不另起一套画风，也不为了逐件、逐像素对齐实机去补拍、重画或等素材。这类稿要他判的是玩法、流程和演出，先保证能玩、按时交，画面对到「认得出」为止。素材要进 Unity 拍的，一次拍够用的就停，稿子先用现有画法顶着同时推进，不让稿子等素材。游戏里原来没有或让人看不懂的界面件可以新画，按 Cargo Kit 的件和画风、绝区零审美(勾哥同日:「之前不存在或是令人 confuse 的 UI component 需要用 CARGO kit 风格，绝区零审美」)。想顺手改的现有界面不放进稿，单独走 `ui-screen-redo`。

**并行发射**:一条消息里多个 Agent 调用 → 同时跑。每个 agent prompt 要具体到"读哪些文件、报什么结构"。

**铁律:独立核实 agent 输出**。实战里 agent 把 .asset 的 hex 字节解错(把 14400 秒说成 40 秒)。凡是要拿来做决策的关键数值/事实,亲自 Read 原文核实。工具偶发吐 ghost text 假结果,异常即判失败重调。

---

## 第二步:分块列任务清单,先规划再动手

把活儿切成有依赖关系的块,放进任务清单(桌面 app 用 `update_plan`,CLI 用 `TaskCreate`)。实战的 7 块可作模板:
1. **侦察落地**:dump 目标在场景/prefab 里的真实状态(序列化字段哪些 NULL、哪些 panel 存在)——这是"补全"类的真相来源。
2. **备料**(若涉及 UI 视效:提取 SuperCasual 配方,见 `ui-visual-rework`)。
3. **实现主体**(改 prefab / builder / 新代码,按第四步判轨)。
4. **补客户端功能缺口**(接通 V2 断点)。
5. **服务端**:修 + 实现 + 编译(见 `cloud-code-deploy`)。
6. **部署服务端**(只部 `-e development`,见 `cloud-code-deploy`)。
7. **进 Play 端到端验证**(见 `playmode-verify-iterate`,测什么见 Unity 工程里的 `qa-testing`,在工程 `.claude/skills/qa-testing/`,不在翼德里)。

每块实时更新状态,让你和勾哥都看得见"全局还剩什么 + 不漏步"。

---

## 第三步:"V2 写了一半没接通" —— 调查补全的主战场

Extraction 里功能常以"骨架齐、神经没接"的形态存在。**专门搜这几种断点**:
- **Prefab 造好但没 wire**:`*ContentSetup.cs` 造了 prefab/SO,但没人把它们 wire 进主 panel 的 serialized 字段(常见形态:新版面板 prefab 全造好了,旧 builder 还只接旧面板,新面板字段全 NULL)。
- **本地化 key 缺**:UI 调 `Loc.Get/Format(TABLE_X, "key")` 但 key 没进 StringTable → 界面显示原始 key 字符串。批量补:照 `LocalizationTableSetup` 的 `collection.SharedData.AddKey + enTable.AddEntry` 模式。
- **服务端端点客户端调了但没实现**:客户端 `CloudCodeManager` 有调用、服务端没对应 `[CloudCodeFunction]`(或反过来客户端缺 wrapper 方法 → 卡死整个 Unity 编译)。见 `cloud-code-deploy`。
- **buff/产出没接进消费端**:产出资源/buff 算出来了但没人读。先验证管线接没接(grep 消费方),没接就接上或明说欠债。
- **客户端/服务端配置不符**:同一个值两边硬编码且不一致。按 Config Hub 铁规对齐到 Sheet 源头,该是多少以设计文档 / Sheet 为准,别按其中一边猜。

dump 真相的方法:写一次性探针 .cs 放 **Assets 外**(项目根 `Temp/` 或 scratchpad),用 `unity command script eval_file --file <path>` / `script run --file <path> --entry Type.Method` 跑(内存编译,无域重载),递归打印 serialized 字段值(NULL 与否)、hierarchy、tab 顺序,写到 `Temp/*.txt` 再 Read,用完删。不得不走 Coplay `execute_script` 时,临时驱动脚本放 `Assets/Editor/CoplayTemp/`,不进 git、用完删;要留作工具的代码一律放正式目录(`Assets/Scripts/Editor/Setup/` 等),见工程 CLAUDE.md 锁协议第 2 条。

---

## 第四步:实现纪律(贴合 repo,别堆屎山)

- **改真源,不改副本**。UI 先判轨(细则见 `ui-placement`「真源模型」):
  - **已 prefab 化的屏**:直接改 prefab(Prefab Mode / `LoadPrefabContents`),对应 builder 已退役(菜单带 `(retired)`),**禁止重跑**冲掉手工 refine。CARGO 屏的几何、样式、接线都写进 `Cargo<Screen>Setup.cs` builder 重跑,不手摆。
  - **还没迁的旧屏**:改 `Assets/Scripts/Editor/Setup/*Setup.cs` builder + `Tools/Setup/... Rebuild` 菜单,不手摆场景;顺手 prefab 化。新面板一律 prefab,禁止新增场景内联 UI 子树。
  - builder 写法:`SaveAsPrefabAsset` 同路径覆盖保 GUID;`SerializedObject.FindProperty` 带 null 检查 wire 字段;sprite 加载失败 `LogWarning` 路径。
- **复用既有套路保持一致**:`Hex`/`Stretch`/`EnsureDir`/`FindDeep`/`SetRef` 这类建造器 helper 调用能力地图 `map/editor.md` 那一行的共用版本,不把别的文件里的私有副本抄进自己文件;共用版本缺你要的行为就报缺口,不另写。视效走 `ui-visual-rework` 的配方提取法。
- **生产级视效从第一版就上**(项目默认):材质底纹 + 动效,没素材就从别的 feature 借;局内美术不许用代码画占位。
- **新代码贴合周围风格与抽象层级**。Extraction 没有日志封装,直接 `Debug.Log`,别造一个。
- 写 Assets 下 .cs、进 Play、跑 builder、存场景/prefab 前按工程 CLAUDE.md 锁协议 v2 拿锁。

---

## 第五步:验证 → 收尾(不测不算完)

1. **编译干净**:按 `playmode-verify-iterate` 第〇步交叉验证(`console status` + grep `error CS`;`unity recompile` 非 0 当失败)。
2. **进 Play 端到端真测 + 迭代到满分**:这是头号铁律,驱动方法见 `playmode-verify-iterate`,测哪些 flow、过哪些门禁见工程级 skill `qa-testing`——不是截一张图就完,是真点击走全链路、发现问题回来一轮轮修到玩家体验满分。
3. **收尾**:按三层分法回写——这次定下的规则、数值、内容(游戏是什么)改 vault 设计文档;读代码和文档也推不出、不知道会做错的事(引擎和工具的隐藏事实、勾哥对做法的纠正)才写进 vault 对应系统的 `AI记忆/`;进度和状态不记(分法见 vault `07 - AI上下文/AI记忆/工作法/feedback-what-goes-where-skill-memory-gdd-20261127.md`)。推进了 ER 产品就 `progress.js bump`;玩家可见的推进按 `todo-to-planyway` 模式 B 直接上传 Planyway,不用问(工具/文档/纯重构不发)。
4. 非琐碎改动跑一次内置 `/code-review`(或"翼德 评审")让独立上下文挑正确性/耦合。

---

## 附录:卡住急救

意识到自己在打转(同一个动作试第 3 次、改一处冒一处、说不清现在在干嘛)——先停,别蛮干。

1. **STOP**:停止重复失败的动作。工具被 deny 的调用别原样重试(那是反馈,不是噪音);同一个改法失败两次就换思路,带着报错和已试过的上网查,有依据再动。
2. **NAME**:用一句话说清卡在哪一类(下表)。说不清 = 还没真正理解问题,回到侦察。
3. **对症**:

| 卡在… | 信号 | 破法 |
|---|---|---|
| **无从下手**(大/模糊任务) | 面太宽、不知从哪读起 | 侦察先行 + 并行 fan-out(第一步);先分块列清单(第二步);范围模糊先查真源和同类做法 |
| **做了没用**(改了不生效) | 改完现象没变、或变了别的 | 多半改错了层或改在补丁层。先定位根因、引用代码佐证;根修法已存在就传播并删旧补丁;UI 判轨见第四步 |
| **验证不了** | "应该好了吧"、只看了返回值/截图 | state dump 是权威,截图/返回值会骗人;验到副作用真正落地(数据真变了)。服务端"假成功"的鉴别见 `cloud-code-deploy`「血泪前提」 |
| **工具不配合** | ghost text、"成功"但没效果 | 异常即判失败 → 换通道交叉验证(编译看 `console status` + grep 日志;写操作回读确认落盘) |
| **迷失方向** | 忘了目标、清单过时 | 回任务清单对齐;一句话重述目标和完成判据;砍掉跑偏的支线 |

常见 bug 形态,带着找比瞎找快:① 写了一半没接通(第三步)② init-order(异步 spawn 后才有,别在 Start/Awake 缓存,lazy-resolve)③ 场景重载后死掉的一次性初始化服务。换/删资产前先查引用面:`node scripts/guid-find.js <asset路径|GUID> <项目根>`(翼德工具仓)。

**卡太久的出口**:先按成本 × 可逆性把剩下的路排一排,免费可逆的直接试;真需要勾哥拍板的不可逆分岔,一次弹窗问全(说清试了什么、哪里不通、推荐哪条),超 2 分钟没答按制作人判断代拍板继续、事后注明。只有勾哥能测的环(真机/外部服务/人机交互)前置说清。

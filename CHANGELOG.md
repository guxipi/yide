# 翼德 更新记录 Changelog

> 精选高亮日志(非逐版本穷举)。最新在上。

### v0.80.56 — 2027-01-01 vfx-production:白色、实色、描边设成交件门(勾哥:「现在 vfx 一直做的很差，而且会用白色，实色，描边 为什么这些低级错误会出现？」)
- 查出来的原因:skill 指向的规范还写着「硬边主形 + 白核」;竞品拆解只记颜色和大小,抄出来就是白芯硬边;特效线没等参考到就先写完代码;`Lab/LabFx` 默认轮廓最实;交件全靠画的人自己看。
- `vfx-production` 开头换成四条硬规矩、四栏参考拆解表、怎么画出体积、交件门和派单要抄的一段。旧的「主形硬边」「爆开和拖尾直接用 Epic Toon 粒子」删掉。
- 新脚本 `skills/vfx-production/scripts/vfx_check.py`:`image` 拿开关特效两张同机位图量白、平涂、边线;`code` 扫近白颜色、纯色材质、描边写法。拿今天基地突袭的图试过:旧枪口火、榴弹炮的白烟被拦下,改过的枪口火通过。是不是 3D 它查不了,靠转 30 度的图。
- `reference-replicate`、`er-blender`、`lead-orchestration`、`cyber-psycho` 里对应的话一起改。
- 还没有用新流程从头做完过一个特效。

### v0.80.55 — 2027-01-01 er-shop-mkt 两张画风参考图换路径(商店素材目录整理)
- 商店页的图收进 `06 - 发行/0604 - 商店页ASO/StoreListing/<版本>/`,`mkprompt.py` 的 STYLE_KV 两条路径跟着改,图没换。没更新到这一版的机器跑 mkprompt 会找不到这两张图。

### v0.80.54 — 2026-12-28 轮询闸:会话在前台干等,钩子直接改成后台跑(勾哥:「我需要你在 harness level 就解决轮询这个问题，一劳永逸，永久提升效率」)
- 新增 `scripts/wait-gate.js`,接在 PreToolUse:主会话的 Bash / PowerShell 命令最多会睡 30 秒以上的,原样改成 `run_in_background`,条件到了宿主会叫醒会话。不带放行,权限照常审。
- 循环没写次数上限的,第一次打回让它带上限重写(后台命令不认 timeout 参数,没上限会一直挂着);只是去看自己后台任务输出的,第一次打回。原样再提交就转后台。
- 持锁闸放宽一处:还有在等或在用编辑器的后台命令没跑完,回合可以结束。
- 子 agent 和 Codex 不管。关掉或改秒数:`.meta/gates.json` 写 `{"wait":{"mode":"off"}}` 或 `{"wait":{"seconds":60}}`。
- 没有 sleep 的长命令(编译、测试)归 Claude Code 自带的 `CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS`,在 settings.json 的 env 里设 60000。

### v0.80.53 — 2026-12-28 删掉过度测试的规矩:测多少按改动定,一件事只验一次(勾哥:「哪里是 over testing 的 prompt 把他们删掉但是又不影响 delivery 的质量」)
- `playmode-verify-iterate` 加「测多少」一节,别处都指过来:小修只走改的那一屏,新功能走两轮,交易 / 经济 / 存档 / 服务端不减。第二轮从「全量复测」改成只复测修过的加主流程。
- 删掉或改掉:`feature-development` 的「迭代到满分」、总控把子会话测过的再测一遍、反手搓审的第二次和复审。
- 大脑仓常驻准则里的「改一个重跑一轮」「拿不准按要测」、Extraction 仓 `qa-testing` 的「任何功能的验证闸」和「每步都做中断矩阵」同一批改掉。
- 没动:真点击走流程、HTML 和实机并排两轮、UI 稿两轮盲测、三档分辨率、部署后读回、慢审。

### v0.80.52 — 2026-12-28 lead-orchestration:一条线跑过一小时,调度触发 Astra 查为什么慢(勾哥:「分析为什么这个 session 这么慢，有什么步骤不是必要的，有哪些地方有更 efficient 的实现方式」)
- 开一个新 feature 就算长任务,要开 Opus 调度线;`feature-development` 也指过去。
- 新脚本 `session_slow.js`:`watch` 盯着在跑的线,到点叫醒调度;`order` 拉时间账、写审计单、给出 codex 命令。时长从会话创建算起,等锁、等别的会话都算,只扣掉停到勾哥发话才动的那段。每条线审一次。
- 时间账把工具里的干等(sleep、等锁、轮询)单独拆出来,施工板多一栏「慢审」。
- 只读得到本机的会话;只认得出命令里写明的干等。

### v0.80.51 — 2026-12-28 ui-screen-redo:物品品阶只画在切边上,交稿前过品阶门(勾哥:「让未来所有 UI redo 都不再犯这个错误」)
- 有品阶的物品用品阶色切边,货币和无品阶的用白边;底板、格子、边框、光晕不带品阶色。页面卡、主美派单、合成、评审页、落地(`ui-visual-rework`)和问题表派单格都写进了这一条,`ui-screen-redo` 和 `er-shop-mkt` 里「白色模切边」「统一 12 设计像素」的旧说法改掉。
- `check_rarity.js` 重写成硬门:一件物品都没核到、贴纸漏标、切边色不对、切边没画出来、图背后有品阶色底板,都算不过;可以一次核多个状态。简化流程也不免。
- 验过:结算页 12-26、12-27、12-28 三版都被拦下,底板都单独抓到;领奖 C10 的 30 件物品全对,给一张漏标的人物立绘补上 `data-noitem` 后通过。画进位图或 canvas 的底板它查不到。还没有用它完整走过一屏新稿。

### v0.80.50 — 2026-12-27 ER 代码规矩做成钩子:改 ER 游戏代码时查地图、清数字和注释、交代断线重试
- 只管 ER 仓 `Assets/Scripts`、`CloudCode/src` 下的 `.cs`;聊天、出图、写文档、别的项目不出声。规矩正文在 ER 仓的 `er-reuse-first` skill 里,钩子只指路。
- 改之前:这个会话还没查过能力地图就拦下,给五条规矩和去处,最多拦两次。改之后:点出这次改动的行里没名字的数和注释,带编号。收尾:没清的再列一遍,拦到清掉、单独写一行「保留 n3: 原因」(编号换成实际的)、或达到连拦上限为止。
- 改到花钱、领奖、发东西的代码,收尾要写清断线重试会怎样,不写就拦。调服务端最好用统一写法,用别的也行,只提醒一次说明原因。
- 脚本只查得出数字和注释。有没有重复造轮子、断线重试到底对不对、代码有没有用,它判断不了,靠规矩文字和收尾交代。旧代码只查这次改到的行。
- 关掉:大脑的 `.meta/gates.json` 写 `{"ercode":{"mode":"off"}}`;只提醒不硬拦写 `"remind"`,改之前最多拦一次,收尾时同一批只提醒一次,以后的回合不再提。
- 还没在真的 Claude Code 会话、Codex 和 Windows 里试过。

### v0.80.49 — 2026-12-27 改到通用件时提醒谁在用,只提醒不拦(PR #20)
- 第一次改到很多地方在用的 `.cs` 文件,编辑后多一段四行的提醒:几个文件在用、集中在哪些文件夹、它们的结果要和改之前一样、全名单怎么查。同一会话、同一个 agent、同一个文件只说一次。
- 名单由 Extraction 仓的 `Tools/CapabilityMap/who_uses.py` 现查,别的项目没有这个脚本就不出声。不想要:`.meta/gatekeeper.json` 的 `suppressed` 加 `{"rule":"shared-part"}`,可带路径。
- 还没在 Windows、真的 Claude Code 会话和 Codex 里试过。

### v0.80.48 — 2026-12-26 ui-screen-redo:照休闲玩家减负,加第六个设计师 persona(勾哥:「我不能接受降低 UI redo 的 quality，反而是需要增加对每个屏幕信息的理解」)
- 正文加「这些屏给谁用」:新玩家主要是买量来的休闲玩家,扫一眼要知道点哪;减的是同时要处理的信息,画面标准不降;主控可以增减屏、拆屏、并屏,不用先问。两三个 section 写成参考,不是硬规定。
- 第六个 persona 是游戏 UI 设计师,查表意和过载,新稿出来再审一遍。分两条消息派,先盲看第一眼。
- 修卡点先减后加;第二轮过线多看两件事:休闲新手的第一眼,设计师指出的过载有没有交代。页面卡、结构派单、评审页跟着改。
- 拿星图 r1 稿试了一次(设计师和休闲新手各一个 agent):那份稿按旧标准 5/5 过线,新手这次照样点得到 ATTACK,但说首屏「要是没有那个绿键,我就关了」。改后的两条消息派法还没有实跑过。

### v0.80.47 — 2026-12-25 er-character-pipeline:Vesper 重做一遍踩到的 11 条坑进坑表(#151~#161)
- 覆盖脸窄、单侧小件变两只、手指粘连、后颈粘领、动作 FBX 0 段、跑步偏移、小手持枪、低模黑印和材质错位、厚袖穿插、局内连拍时机。
- 都在 Vesper 一个角色上验证过,没在别的角色上复验。

### v0.80.46 — 2026-12-24 codex-executor:派单的工作目录不许设在 C 盘(勾哥:「工作目录不许设在 C 盘，已有的不动」)
- 命令模板里的 `<scratchpad>` 换成 `<jobdir>`,原写法会把工单和报告都写进 C 盘临时目录。要留的产出放 vault,中间文件放 `F:\codex_output\jobs\`。只有代码仓本来就在 C 盘的,`--cd` 才可以指过去。
- 没改 `codex_img.py`:它在 `~/.codex/imgjob` 建的临时目录仍在 C 盘,脚本跑完自己删。

### v0.80.45 — 2026-12-23 codex 出图提速:一张图从中位数 94 秒降到 30~45 秒(勾哥:「拆解这个通路…让出一张图可以稳定在 30秒内」)
- 量了 12-16 到 12-23 的 330 单:image_gen 自己中位数 30 秒(p90 50 秒),codex 代理在它前后又花 65 秒。前面 35 秒是启动(MCP、翼德 hooks 注入 7 万字符、记忆)、模型自己先看一遍参考图、把整份 prompt 重打一遍;后面 31 秒是模型拷图、量尺寸(常失败重试)和写总结。
- 新增 `er-shop-mkt/scripts/codex_img.py`,`run_codex.sh` 默认走它:精简启动、正文从本地文件读、参考图拷到本机并附缩略图、图一落地就拷走并结束 codex。试了 22 张,脚本定型后的 11 张总耗时中位数 38 秒(28~59 秒):2~4 张参考的图标 28~45 秒,5 张参考的大图 38~59 秒;三张并行可行(三张一共 37 秒)。每张图在工作目录 `timing.jsonl` 记一行分段耗时。
- 没做到稳定 30 秒以内:image_gen 自己就要 18~45 秒,这段在 codex 里没有参数可调(工具只收 prompt、参考图、透明底三个参数)。工单里把 quality high 写成 medium 试了三张,只快两三秒,没改。
- 工单头不标准的单子自动退回旧通道;`codex-executor` 的「严格串行」给出图快速通道开了例外(三张并行)。

### v0.80.44 — 2026-12-22 er-image-gen:画法段不再说 image 1 是 character sheet,说了会把别的角色画成 Rook
- `DRAWN_ER` 删掉「our approved character sheet and」。同一张 Vesper 卡面单、同样 4 张参考,删之前出来的人整个是 Rook,删之后是 Vesper。`style_lint.py` 认带人单的标记跟着换。新句子只出过这一张图,这张深色描边偏重,原因没分清。

### v0.80.43 — 2026-12-22 出图 prompt 做减法:带人的图只说「照 Rook 正脸板画」,商店 KV 和角色管线的单子删到原来的一成到六成(勾哥:「我们的 skill prompt 要尽量做减法，如果一个 locate 到一句话影响了生图的某一方面，就先看删掉会不会影响整体，如果不影响就删掉，如果有影响就换一个说法」)
- `er-image-gen`:`DRAWN_ER` 里逐条的画法描写全删,只剩「照 image 1 画」;写过硬边、色块、暗部颜色、头发分块,衣褶会被切成直边碎面。带人定稿单的 image 1 只认 Rook 正脸板,别的角色的板只管是谁(六个角色的板自己不是一种画法,勾哥选「Rook 正脸板当唯一锚」)。带人单不再追加「光只改明暗」。没人再用的 `DRAWN`、`SOFT_FORMS`、`manner`、`scene_light` 删掉,硬物仍用 `DRAWN_HARD`。`SKILL.md` 第 5 节加「改出图 prompt 先做减法」。
- `er-shop-mkt`:KV 和卡面改成人照手册,旧 KV 参考排后面只给暖边光、光晕和渐变底(勾哥选的「人照手册,光用旧的」);大师卡 KV 单 2128 → 1381 字符。`check_rollout.py` 加正文比对,工单被转发的模型改写会拦。物件图标段没动。
- `er-character-pipeline`:四视图、表情、结构参考三类单子删掉把参考图又写一遍的句子、脸型默认、重复禁令;Rook 四视图正面单正文 12082 → 1340 字符。出图改走 `style_blocks.head()` 加 `run_codex.sh` 原样转发(查到短单子被 codex 改写加了上千字符),`sol_image.sh`、`sheet_paste.py`、修圆脸两份模板和 `faceround` 子命令删掉。侧面、背面单和 Rook 以外的角色只试拼过,没出图验。
- `lead-orchestration` 派单一节:调 skill、调 prompt 的单,交付物是改后的文字,完成线不写成出图。`ai-routing`、`reference-replicate` 各跟着改一句。
- 物品图标、头像框、物件的画法和母版没动(勾哥:「物品头像框物件还是遵循原来的画法」)。

### v0.80.42 — 2026-12-22 er-image-gen:有 ER 角色的图画法照角色手册,背景先出背景画法板(勾哥:「画风完全跟人物手册是两个画风和笔触为什么？」「背景 AI 感极强，特别如果有地球作为背景的时候」)
- `style_blocks.py` 加 `DRAWN_ER`(手册「画法」一节的原话),job 里 `"manner": "er"` 是默认值,画法锚换成那个角色的手册定稿板;mo.co KV 画法锚只剩商店 KV 线(`"manner": "kv"`)。加参考角色 `backdrop`(背景画法板)、`"scene_light"`、竖幅过场尺寸 `film`。
- `style_lint.py` 加两项提醒:写到 Earth、planet、clouds、sky 这类大背景却没有背景板参考;写了 glow、luminous、atmosphere、cinematic、realistic。照手册画的单子里 hard-edged、two tones 不算几何词,正文上限放到 5000。
- `SKILL.md` 第 2 节改第 1、3、4 条,加第 7 条(背景画法板)、第 8 条(工单正文内嵌原样转发,不让 sol 自己写 prompt、不让它读网盘文件);第 5 节验收加盲看。来由页记了 645 次调用的统计和四种写法的盲看分数。

### v0.80.41 — 2026-12-22 把 kryst 机上没提交的两处改动收进来(勾哥:「其它的可以先 commit & push」)
- `er-icon-gen` 通道段加 12-19 的例外:金币、钻石、体力三枚主货币不喂资源图标那一家,颜色不锁死,用 ER 自己的标志来想。来由是 vault `013 美术/AI记忆/feedback-icon-brief-style-first-not-props-plus-lore-20261219.md`。
- `ui-screen-redo/scripts/` 加 `rarity_truth.js`(从工程读物品真品阶,写真值表)和 `check_rarity.js`(核对稿里每件物品的切边色)。这两个脚本是 12-19 写的,`SKILL.md` 和 `tooling.md` 里还没有提到它们。

### v0.80.40 — 2026-12-22 反手搓:自己写通用逻辑前先找现成的,方案和产物各让新上下文审一次(勾哥贴的视频笔记:「你来看以下这个怎么来加强一下我们的yide」)
- 工作准则第 9 条从「先查已有依赖,别想当然引新包」改成一条查找顺序:能力地图、引擎自带和已装的包、成熟开源,都没有才自己写;引新包照旧要核许可、体积、维护状态。
- 「评审」动作加「反手搓审」一节:什么算手搓、什么时候审、审稿人指令、最多两轮。`plan` 动作和 `feature-development` 在动手前和交付前各指过去一次。
- `ai-routing` 分工表加一行(反手搓审叫没参与过的 Claude 子 agent),派写码单多带一句「找到写复用 X,没找到写查过哪几处」。
- 没有恢复 11-20 拆掉的开工复用闸 hook,这次只加规矩和审稿步骤。

### v0.80.39 — 2026-12-21 合进 12-19 / 12-20 云端那批整合和架构分支(勾哥:「全合，冲突你可以 call Fable 解决」)
- 红线不再靠 IMPORTANT 标记加载，规矩写成带理由的平句;记下的规矩带上时效，整理时清过期的阶段口径(fix-steering / arch1)。
- 闸门阈值和关键词搬进配置，默认提醒、只在防事故处硬拦;覆盖度闸默认硬拦;自动放行收紧，诚实度闸只认真跑过的命令;Blender skill 闸默认关(fix-gates / arch5 / 整合第 3 步)。
- 每个 PR 跑 CI,测试里加 skill 一致性体检，真实大脑注入有预算(fix-checks / arch4)。
- 工作准则补七条工程取舍原则，第 8 条写明能力地图三层和查的顺序(working-principles)。
- 项目记忆只认一个位置(arch2);sheet_helpers / po_review / hero_swap 脚本去重(整合第 6 步)。
- 带日期的原话、当时的数据移出 skill 正文，进各自 `references/来由.md`;绝对规矩补上原因;互相矛盾以最新拍板为准;模型分工和现行模型名只在 `ai-routing` 写一次(fix-reasons / fix-roles / 整合第 2、4 步)。和 main 上整合第 1/5 步、生图探索、v0.80.38 能力地图指针在 5 个文件上冲突，由 Fable 解:现行口径取 main,搬原话取分支。
- `node test/run.js` 111 过 / 0 败;validate-skills 通过。

### v0.80.38 — 2026-12-20 ER 写代码的 skill 指到能力地图,不再教「查手写注册表」「抄 helper」(勾哥:「把能力地图 properly implemented … no need to invent wheel anymore」)
- 能力地图本体不在本仓:它是 Extraction 仓的项目级 skill `.claude/skills/er-reuse-first/`(`map/` 首选实现、`flows/` 玩法流程入口、`all/` 全量),由 `Tools/CapabilityMap/build.py` 从代码生成。本仓只放指针,不抄内容。
- `ui-placement`:「做任何 UI 先查注册表」改成先查能力地图;手写注册表登记不全,查不到不等于没有,新建 universal 件照旧回填。
- `feature-development`:设计前先查能力地图,没命中再按功能词 Grep;建造器 helper 从「抄最近的同类实现」改成调用 `map/editor.md` 那一行的共用版本,缺行为报缺口。
- `cloud-code-deploy`:端点三件套开头加一行,先查 `map/server.md` 的已定入口(存档读改写、发货币、发物品、序列化、随机)。端点模板本身没改,等确认页上「服务端技能模板」那一项定了再动。
- 大脑仓的 ER 常驻准则(`core/charter-extra-er.md`)同时加了一段,目录不在 Extraction 仓里的会话(比如在 vault)也会被提醒去查。能力地图合进 Extraction main 之前,这些指针指向的目录在工作副本里还不存在。

### v0.80.37 — 2026-12-20 生图分探索和定稿:已批画风的规矩只管定稿
- `er-image-gen` 开头先分两种:探索(用户要新方向、要几个方案、说风格你定)时工单用自己的话写、方向由模型提,不要画法锚、不套画法段、不必写 PALETTE,只守工具上的事;定稿(按已批画风出成品)时原来的六条规矩一条不改。拿不准第一轮按探索出并说明。
- `style_blocks.py`:`anchor` 可选。有 `anchor` 输出和以前逐字节相同;没有就是探索单,可用 `style` 字段写自己提的方向。
- `style_lint.py`:没有「HOW IT IS DRAWN:」段的算探索单,只查参考张数;定稿单查出的问题默认只提醒,`STYLE_LINT=strict` 才和以前一样不过、不发单。参考超过 5 张照旧拦。
- `er-icon-gen`、`er-frame-gen`、`er-shop-mkt`、`cyber-psycho` 各加一行:这份只管按已批画风出成品。画风漂移那次排查的统计和 `cyber-psycho` 被否过的几版从正文搬到各自的 `references/来由.md`,没删。
- 出图模型和 codex 没在这次改动里实跑过;`mkprompt.py` 的卡面模板和 `prompt_lint.py` 没动。

### v0.80.36 — 2026-12-20 整合:删退役描述、重复规矩留一处、清单对齐(咕鸡:「overall yide 不应该限制大模型的发挥」)
- 第 1 步:README、安装说明、brain 模板、brief / prompts 动作里把已退役的功能(教训自动浮现、静默存 prompt 的自动召回、每天自动整理记忆)改成现状;ai-routing、vfx-production 各删一句只讲旧做法的话。
- 第 5 步:说法完全一致的重复规矩只留一处正文,其余改成指针(qa F.7、playmode 两轮落地、er-shop-mkt 的 STYLE_KV、建模的 mo.co 参考)。
- 第 7 步:Codex 清单和 package.json 版本号跟上 plugin.json;README 不再写死动作数和 skill 数;`server-service-pattern.md` 移到 `skills/cloud-code-deploy/references/`。
- 三步各是一个提交,哪一步不对可以单独 revert。第 2、3、4、6 步在 PR 里等勾哥看。

### v0.80.33 — 2026-12-18 新 skill playtest-issue-log:勾哥真机边玩边报,总控录屏回溯、标红框、定级排序记进问题表(勾哥:「我们的这个测试和填表的模式很 OK，然后，但是我怎么样能够 reuse 这个这个这个方式呢？」)
- 整局录屏加 logcat 后台跑;每条消息先截当前屏,再用带时间码的拼图从录屏里往回找;拆条、分 Bug / Refine、定 P0~P2、重排顺序。
- 每条配红框图、动态问题配片段,和一格自带全部上下文的派单(修的会话不读写表)。
- `scripts/sheet_helpers.js`:Google Sheet 页面里合成 paste 写格、图进格、CSV 回读的辅助函数。

### v0.80.32 — 2026-12-17 lead-orchestration:总控拆成 Fable 判断和 opus 调度,交付前 Astra 挑一次错(勾哥:「一般判断是长任务，就别让我提需要开 opus session 做 PM 的事情，你就自己都做好」)
- 新增第 0 节分工:总控自己判断是不是长任务,是就自己开一个 opus 调度会话;调度管开会话、锁、弹窗、查状态、施工板,总控只定方向、写派单目标、看成品。动手前先写三句话。
- 新增第 7c 节:成品交勾哥之前让 Astra(medium)只看原话和成品图挑一次错,额度紧时换没参与过的 opus。
- 第 2、3、5、6、9 节和施工板、spec 模板同步;ai-routing 分工表加调度和挑错两行。

### v0.80.31 — 2026-12-17 ai-routing:进工程的代码归 Opus,概念图和上色改走 sol(勾哥:「因为 codex 喜欢写防御性代码，所以进 unity 的代码有 opus 写」「概念图和上色走 sol，按照这个改」)
- 分工表:Unity C# 和 CloudCode 只给 Opus;侦察、不进工程的脚本、批量处理数据、概念图、paint-over 上色给 sol;强一致改动合入前换一家只读复核。
- 写码单写死「不加没要求的判空、try-catch 和 fallback」,给 Opus 的单也写。
- er-blender 08 / 09、polish、codex-executor、er-icon-gen 同步,上色命令不再带 `CODEX_MODEL`。城市地面铺装、VFX、其余 2D 件、海岸 bake 仍是 terra。

### v0.80.29 — 2026-12-15 共用 Unity 按整块给,不按分钟切;Stop 钩子加持锁闸(勾哥:「给每个 agent 一个很短暂的 Unity 使用时间,可能6分钟、7分钟……一次可能只能发现一个问题」)
- 审计锁日志:11-25 到 12-15 的 624 次进 Play 中位 2.7 分钟,84% 不到 8 分钟,12-12 一天换手 50 次。
- lead-orchestration:编辑器按整块给(一轮清单跑完,通常 25~40 分钟),总控不发几分钟的窗口;并行数按编辑器一天有几块来排;设了操作员其余线一律不拿 Play 锁;QA 拿最长的一块一次测全。
- 锁改成跟着一轮验收走:一个回合里可以跨多条命令持锁、用 `phase` 续 eta,回合结束前必须放。playmode-verify-iterate 第三步同步。
- 新增 `scripts/lock-held.js`,stop-audit 第 ⑤ 道闸:本会话拿过 Unity 锁、收尾时锁还在自己名下就拦(只拦不删锁;包在脚本里拿的锁认不出)。测试 +4。

### v0.80.28 — 2026-12-15 ai-routing:删掉「总控代定前先听 Astra」(勾哥看分工表:「这个没有必要吧?」)
- 分工表去掉这一行;总控代定时自己按上下文判断、当场定,不先发咨询单。创意点对撞和地编问 Astra 两条不变。

### v0.80.27 — 2026-12-15 新 skill ai-routing:三家 AI 的分工和额度(勾哥:「你来决定什么时候调用谁的 CLI」「antigravity 是免费套餐,codex 100 美金(但是 codex 最近 Astra 有 3 倍的周用量),claude 200 美金」)
- 一张表写清每类活默认叫谁(Fable 定方向、Opus 执行、Astra 知情第二意见、Gemini 盲问、sol 侦察粗活、出图按美术口径),一个创意点叫几家,codex 一次一单的槽怎么排。
- 额度闸:各家周额度到多少先停什么;`scripts/quota.js` 读 codex 和 Gemini 的当前额度,`--history` 统计 codex 各模型每单吃多少周额度(sol 0.06%、Astra high 2.5%)。百分比是翼德定的起步数。
- `bench/coding-01`:带 56 项隐藏测试的 C# 对比题,新接一家 CLI 时跑;12-15 Sonnet、Opus、Astra、sol 四家全对。Kimi 当天装好但账号没额度,记在第 6 节。
- lead-orchestration、codex-executor、gemini-blind-idea 各加一句指向它。

### v0.80.26 — 2026-12-15 新 skill gemini-blind-idea:创意环节盲问 Gemini(勾哥:「Claude 很多时候的想法都比较的雷同……让他独立思考,不要给他 brief 你的 perspective」)
- 到了要创意的地方(玩法、视觉方向),用 Antigravity CLI `agy -p` 把一道不带 Claude 观点的题发给 Gemini,原话拿回来和自己的并排给勾哥。一个创意点只问一次,不让它写代码。
- `scripts/ask.js`:题目过 lint(拦倾向和举例)、在空临时目录里跑(不让它看到 vault 和工程)、固定 `--mode plan`、原话和用量落盘;支持看图意见(`--kind critique`)和追问(`--resume`)。

### v0.80.23 — 2026-12-12 er-image-gen:硬物有了自己的画法段(勾哥看联邦箱概念图:「不要这种软塔塔的」)
- style_blocks 加 `DRAWN_HARD`(job 里写 `"hard": true`)和参考角色 `finish`:箱子、装备、载具、机器用「厚壁、平面、窄倒角」那一句,不再套给人和城市写的「形是圆的软的」。原来的 `DRAWN` 一字没动。
- cyber-psycho 第 2.6 节同日的几次改动:图标 glitch 定中档、只给 glitch 专属的物品图标、图标按实际尺寸看。

### v0.80.22 — 2026-12-12 cyber-psycho:界面上的图标和 HUD(勾哥打回泡内 UI r1:「所有物品 icon， 技能 icon, 包括联邦 chip, 都应该是实物 reflect 到 galitch 的画风」)
- cyber-psycho 加第 2.6 节:代表东西的图标画实物再过同一道 glitch 处理,方向和状态才用线稿符号;HUD 不叠同色同形的条,一件信息一种形制;弹窗用图标加数字,不写句子。glitch 做多重等勾哥在对照板上选。

### v0.80.21 — 2026-12-12 cyber-psycho:世界里的特效用大形贴图(勾哥:「这些太碎片了……应该是用 codex 合成一些大片，不同形制的特效」)
- cyber-psycho 加第 2.5 节:界面用程序画的线和半透明面;世界空间的特效主体用出图模型画的大形贴图,一个主形占七成,一种事件一种形制,程序几何只做点缀。

### v0.80.20 — 2026-12-11 新增 cyber-psycho:ER 裂缝特效的风格标杆(勾哥:「下次我只要说 cyber psycho claude 和翼德就能把这个特效美术也许是其它颜色以合适的形式 apply 到目标动作上」)
- cyber-psycho(新):半透明全息线稿加故障。线条和半透明的面是主体,实心色块只在峰值一两格;颜色按角色分(主线色、对色、垫底、峰值色),整套可换;卡帧弹出硬收;六类动作(瞬时、获得、常驻、大范围、转场、面板)各一套节拍和尺寸预算;交前检查表。
- 标杆随 skill 带着:`benchmark/fuse.html` 是 12-11 批过的 FED RIG 合成面板 r4.1(「我天，我看到合成特效，很不错」),`frames/` 里有定帧和两张反例(软光渐变版没被采用;不透明色块版被否:「no no 这些都不是我想要的效果 FED RIG 这种透明的才是」)。
- vfx-production 开头加一句指过去:做裂缝里的特效或者他点名 cyber psycho 时先读它。

### v0.80.19 — 2026-12-11 非改界面的 HTML 稿拿实机的东西当 proxy(勾哥:「大概有实机的 proxy 就行，不要在还原实机场景上过度浪费时间」)
- feature-development:新增一段,玩法试玩稿、引导流程稿、预演稿里的界面、场景、怪、角色用实机现成的截图、sprite、渲染,认得出就行,不逐件对齐、不让稿子等素材;原来没有或看不懂的界面件可以按 Cargo Kit、绝区零审美新画。
- ui-screen-redo「不适用」、lead-orchestration 第 4 节派单各加一句指过去。

### v0.80.18 — 2026-12-10 新增 er-image-gen:治生图画风往 low-poly 和碎笔触漂(勾哥:「总是画风笔触漂移,而且向 lowploy 漂移」)
- 查了 12 月 586 次 image_gen 调用:参考都传到了,问题在工单。89% 写了 flat、75% 写了 crisp / hard edge、68% 写了 planes / chunky,合起来就是 low-poly 的文字定义;「NO low-poly」写了 110 次没用;3D 模型截图直接当参考;工单中位数 4176 字符、否定词 20 个。
- er-image-gen(新):`style_blocks.py` 是画法段 `DRAWN` 和参考图角色句的唯一一份(只用正面的话写曲面,配色必填);`style_lint.py` 发单前拦几何词、超长、否定过多、缺画法锚、缺配色、3D 截图没写重画。3D 截图先重画成 2D 造型板再进场景图。
- er-shop-mkt:`mkprompt.py` 的 KV / 卡面画法段改成取 `DRAWN`,AVOID 缩成一句;卡面和卡包模板里的 sunburst 放射图样删掉(撞日轮红线);`run_codex.sh` 发单前自动跑画法 lint,不过不调 codex。
- 同一镜 S4 四张对照(codex 调了 4 次):旧工单有刻面和碎笔触;新工单 + 造型板 + 配色段后没有刻面、颜色回正;对照板在 vault `013 美术/生图画法排查_20261210/`。

### v0.80.17 — 2026-12-10 skill 描述压缩 + 通用拍板并进正文(勾哥给常驻上下文减负)
- 21 个 skill 的 description 从 13816 字节压到 5304 字节:只留勾哥真会说的触发词,说明性文字和正文已有的分工删掉。ui-placement、ui-screen-redo、ui-visual-rework 按勾哥核准保留各自现有的全部界面触发词;er-icon-gen 删掉过宽的「出图」。删掉的分工说明正文里没有的先补进正文(er-city-map、er-icon-gen、er-frame-gen、er-lookdev、er-shop-mkt、gaoguang-3d);feature-development 里的 `qa-testing` 写明是 Unity 工程级 skill。
- lead-orchestration:列范围每项写来历(12-09);落地批过的稿范围是全量状态清单、缺前置的开工当场弹窗问(12-08);子任务开成侧栏看得到的会话、第三方额度出片只出一次就交(12-07);收尾把欠账登记进欠账表(10-19);art-acceptance 加参考只取感觉按主目标取舍(12-05)、改前改后同一固定机位(12-03),reference-replicate 指过去。
- playmode-verify-iterate:第〇步加进 Play 拍图先开无敌(11-10)、进 Unity 一律在 main 落地和验、会动的件动起来拍(12-04);重编译返回 0 也可能没编(12-03);自写探针只有 QueueStateEvent 有效;坑表加量卡顿不跑 eval 读 Editor.log(12-03)、PlayerPrefs.DeleteAll 清掉所有 UGS 令牌(12-05)。
- ui-screen-redo:要「全新」时上一版只当素材库(12-05)。ui-visual-rework:某屏不对先查已批稿和提交历史、第一句说来历(12-04)。er-city-map:施工板按地理 block 记、每块改前改后(12-03)。

### v0.80.16 — 2026-12-06 新增 er-city-map:新城市地图从城市名到能认出来的可玩图
- er-city-map(新):认城清单、六条并行线、四批进引擎的节拍、每批的闸、城市图常犯毛病检查表、派单骨架和曼哈顿样板脚本清单。5 小时是目标排期，前提写在第 0 节(生成器先参数化、沿用已批的光、有名的楼不超过 6 栋),还没有在第二座城市上跑过。
- lead-orchestration:转述的同意要看到原话;子会话被权限拦下时总控不代跑;新规矩出来后回头扫旧件;数字量玩家看到的那部分、颜色看屏上读数。

### v0.80.15 — 2026-12-03 整理记忆:11-25 以后的做法类记忆并进 skill
- lead-orchestration:接手别的会话先读原始 prompt 全文和它点名的真源;每轮 20 分钟内交图、按单位切补丁并行;批量生成件用近景质检板放行做工。
- er-blender:城市景点雕像走 sol 重画成 ER 风格 → Tripo → lowpoly(03);生成器批量楼的线性构件断点门(04)。
- codex-executor:问 Astra 的咨询单调法和规矩。feature-development:设计局内表现前先查工程已有的件。er-icon-gen:天气 / 昼夜图标平涂不描边。

### v0.80.14 — 2026-11-30 er-shop-mkt KV 参考换成勾哥点名的三张
- `STYLE_KV` 改成 GP 封面「看守者指人_黄昏」(icon_FG重做_2026-11-25/第八版)、「驾驶舱送行」、mo.co 官方 KV 城市天台三人;v0.80.13 里我自己挑的「云海邀请」被勾哥纠正掉。试跑 mkprompt 参考路径齐全。

### v0.80.13 — 2026-11-30 图标和 KV 的喂图改口径(勾哥:「我发现你在做 icon 和 KV 时喂的参考图都不对」)
- er-icon-gen:图标走 codex 或 gemini 都可以,不再写「减少 gemini」;参考图不分通道一律喂资源图标那一家(工程 CurrencyIcons 或 v4 母版),功能入口图标也不喂底栏 tab 图标。
- er-shop-mkt:`STYLE_KV` 从两张 10 月定稿 KV 换成商店页封面横图两张(FeatureGraphic 云海邀请无 logo、驾驶舱送行)加 mo.co 官方 KV 一张,模板里手册图编号顺延成 4、5;KV 只走 codex。试跑 mkprompt 参考路径齐全,还没真出过图。

### v0.80.12 — 2026-11-27 er-blender 新增植物建模页(勾哥看时代广场花坛:「植物这里做的太差了」)
- 新增 references/10-植物建模.md:mo.co 灌木对着原帧看到的四条特征;默认做法是多团相挤、每团一个深色内芯加贴面小叶、法线取自圆壳、叶色从老叶深到新叶浅;七版同机位实测和一次独立盲评的结果(盲评推翻了我自己选的不规则版)。
- 坑:叶片绕序朝里时自定义法线会被翻进去、整团发黑;小灌木上「留飞叶打破轮廓」会变刺球;叶长到团半径 0.6 读成龙舌兰。
- 新增 scripts/kit/shrub_lab.py(对照实验和 `leaf_clump()`)。没进 Unity 验。

### v0.80.11 — 2026-11-27 er-lookdev:高度渐变改成通用规则(勾哥:「可以在其它所有建模上复用,而不是只有车」)
- 03:不逐件设起点和高度,所有 CityLit 材质一组默认值——竖直面离地 2.4 m 以内往偏蓝紫的底色过渡、指数 1.5;货车上实测下 / 上 0.76、误差 0.030。地面类材质(路面、人行道、路沿)关掉,否则路沿变成一条深蓝硬线。限制:假设地面在同一世界高度。

### v0.80.10 — 2026-11-27 er-lookdev:第三层接进 CityLit 后的复核(勾哥:「接进 CityLit」)
- 03 补一节:CityLit 原有的高度渐变已经接近参考(下 / 上 0.74,误差 0.044),差在饱和度不随高度升;新加 `_GradBase` / `_GradFrac` / `_GradPow` 三个参数(Extraction 仓 fb8fc66832,默认值保持旧行为),按车身底边起算、下六成、指数 1.5、更饱和的底色时三项都最接近参考(0.72,误差 0.038)。起点高度要按件设;矮的车身上这层几乎看不出。

### v0.80.9 — 2026-11-27 er-lookdev:第三层进 Unity 实时光下和参考并排(勾哥点名)
- 03 第三层补了实时光下的复核表:三层(贴缝、形体、下六成的高度渐变)在一盏方向光加冷色环境光下和 mo.co 货车侧壁剖面的误差 0.039,40 m 游戏镜头下一样;必须连主光一起压,只压环境光时受光的墙上看不出来(0.95);往黑乘发灰。和参考还差的是光的基线,不是这一层。
- 新脚本 `ao_lab3_export.py`(导出标定货车和遮蔽图)、`unity_layer3_lab.cs`(预览场景里用 `ShaderUtil.CreateShaderAsset` 内存编译的 shader 拍,不写 Assets)。

### v0.80.8 — 2026-11-27 er-lookdev 第二轮:补齐第 5–10 块,第三层和 Unity 四条实测(勾哥:先把地编要的知识装上再干活)
- 新增六页 reference:05 后处理和调色(URP 17.3 源码里的执行顺序、三种 tonemap 的灰阶表、各调色项动不动中灰、LUT、bloom 的遍数和省法)、06 Blender 建模和表面(倒角与加权法线、4.1 之后的平滑 API、模块化套件、trim、贴图密度、顶点色、FBX 导出 Unity)、07 城市专项(玻璃反射、假室内、发光招牌配 bloom、路面贴花;一手资料最少,推断都标明了)、08 地编构图和可读性(十二条截图自查)、09 手机性能、10 three.js 到 Unity 的光照差异(灯强度除以 π、线性雾其实是 smoothstep、两边 Neutral 不是同一条曲线)。
- 03 的第三层从推断改成实测:对着 mo.co 货车参考量出来车顶是平的、渐变在竖直侧壁上(上到下屏幕明度 1 → 0.71,同时变饱和);天穹漫反射烘焙渐变太弱,Dota 的头顶点光照不到盒子的竖直面,「只作用在下六成的高度渐变」和参考剖面的误差最小(0.046,两层配方是 0.146)。`scripts/ao_lab3.py`。
- 04 新增第六节 Unity 实测,02、03 里对应的〔读〕〔推〕改成〔测〕:三色环境光的地面色在竖直墙上只占约 11%、不随高度变;阴影 Max Distance 从相机量,俯视长焦镜头贴合值约 53 m,90 → 53 影边 5.5 → 3 cm,两级级联比一级还糊;软阴影三档的半影宽度;SSAO 的 After Opaque 和烘焙遮蔽是相乘、shader 内是取 min;SSAO 的 Falloff 按相机距离衰减,60 在 35–41 m 的镜头距离上只剩一两成。
- 补读了第一轮没读到的五份资料并进 01 / 02 / 03:Marco Bucci 三支视频的字幕(遮蔽只在看得见环境光的地方、影子里不止一个颜色)、David Briggs 讲光影的九页(RGB 里乘灰不掉饱和,掉饱和是混了灰;取色自查第 2 条的说法跟着改了)、Dota 2「Color Texture Light Baking」官方页全文(各层混合模式和不透明度)、Substance 的 Baked Lighting Stylized 滤镜、NedMakesGames 代码系列(ShadowCaster 偏移写法,点光分支对过 URP 17.3 源码)。
- `scripts/unity_lookdev_lab.cs`:在预览场景里用管线资产的内存副本渲染,不动打开的场景和工程资产,以后验别的 URP 开关在它的拍摄列表里加一行。

### v0.80.7 — 2026-11-27 新增 er-lookdev:光、影、遮蔽、shader 的知识底子(勾哥:AO 说了三遍才去查资料,要先把知识装上)
- 新 skill `er-lookdev`:头号规矩是不熟的技术先查一手资料、在标定件上做小实验再动手,来源分读到 / 实测 / 推断三种照实标。四页 reference:01 光与色原理和五个取色自查、02 风格化着色模型和 URP 手写 shader(pass、关键字、主光 / 点光 / 烘焙光 / SSAO 的函数)、03 遮蔽的烘焙和叠法、04 Unity 光照选型和手机成本。
- 实测进了 03:Blender 5.1 烘 AO 的距离用 `world.light_settings.distance`;降噪开关对烘焙无效;把遮蔽图归一化会让暗部死黑;多次反弹公式在亮色和白色上会把遮蔽抬到几乎看不见;「零件穿插导致发脏」在简单件上没复现。
- `scripts/ao_lab.py`、`ao_lab2.py`:标定货车的遮蔽烘焙实验,换参数或换 Blender 版本时先跑。

### v0.80.6 — 2026-11-27 skill 两轮整理(勾哥:「skill 里面记了很多没有必要的东西」)
- 分层规律:游戏是什么写 vault 设计文档,怎么干一类活写 skill,记忆只记推不出又会做错的事;设计结论、进度、单件选择不进 skill。
- 第一轮(d0ef9fb):共用话题定一个归属、别处改指针;删改口史和一次性复盘;按新记忆改冲突(弹窗用自身关闭键、capture 带宽高、deploy-dev.ps1、scope 不登记、不设等总控的闸、Blender 路径先 ls);check_rollout 认 jpg。
- 第二轮(fc37925):设计结论(枪型、皮肤槽、角色头身、礼包内容、J01 楼体分类等)换成指向 vault 的指针;删日期、会话战绩、机器 / 分支 / worktree 现状、单件选择、J01 坐标;删每类件面数硬上限;CARGO 屏真源是 builder。

### v0.80.5 — 2026-11-27 LabLit 改成「现行默认不是上限」,剩余 skill 去路线禁令(勾哥)
- 大脑模板 executor、actions/polish:「3D 模型一律 / 只用 Lab/LabLit」改成现行默认,别的 shader 可以试、同机位并排比;3D 不描边的结果要求不变。大脑仓 charter-extra-er、projects/extraction、experts/executor 同步改(yide-brain)。
- er-character-pipeline:短裙 SpringBone、Tripo DCC Bridge、CLI / 重定向 API「别再试 / 不用」改成默认做法 + 失败记录,可以换思路再试;pitfalls 里「只用 LabLit」改成现行。
- 扫过 vfx-production、codex-executor、ui-placement、ui-visual-rework、ui-screen-redo、ui-truth-reclaim、er-icon-gen、er-frame-gen、er-shop-mkt:剩下的「只 / 不」都是结果要求、技术坑或单一真源约束,没有手段禁令,没改。

### v0.80.4 — 2026-11-27 美术 skill 去掉堵新技术路线的禁令(勾哥:「把一些可能会 block 新的技术路线尝试的表达都删掉」)
- er-blender:Tripo 只走网页版、地形植物不进 Blender / 不走 Tripo、POI 植物固定做法、「别在会话里再写脚本」「别另写评审」、Tripo 贴图一律 paint-over、「代码不许代画」、LabLit 只吃 BaseMap、Blender 后处理「只有……才试」、每块固有色 2~3 个,全部改成「默认做法 + 别的路线可以试、按实拍并排判」;结果要求(画风、铁规 0、验收门)不动。
- reference-replicate:「描,不要生成」改成默认先描、生成路线过同一套 regress 指标。
- gaoguang-3d:「全程 Unity 内,不回 DCC」改成默认在 Unity 内;LabLit 写明是现行统一 shader 不是上限。

### v0.80.3 — 2026-11-27 er-blender 建筑和物品统一按 mo.co 车辆语言(勾哥给货车参考图)
- 新增 references/00-造型与笔触标准.md,作为建模和 paint-over 唯一画风标准:敦实卡通硬表面、大平面 + 宽而克制的倒角、粗壮附件、三级细节稀疏;paint-over 在干净固有色上加稀疏宽扁的硬边块面;固有色和光照分工(环境 hue、AO、投影、溢光全交 Unity)。基准图存 vault `013 美术/mo.co截图/车辆语言基准_20261127/`。
- 删掉的旧口径:平滑饱满 / 两阶明暗、mo.co 清透感的整面柔渐变 + 全边柔亮带、「混进笔触就重画」、楼体只能顶点色 / AI 只画玻璃招牌、一律不喂 mo.co 图、08 的改口史。
- po_vertex.py:去掉朝向明暗(顶 / 侧 / 底系数 = 烘方向光)和默认整面渐变;倒角改成按整条棱稀疏提亮(约 40%,朝上优先,不出随机斑),新增可选局部面状提亮 `--plane_frac`。
- po_prompts.py:提示词改成稀疏硬边笔触 + BASE COLOUR ONLY(过 prompt_lint);恢复 `prompt.style_refs` 当笔触参考(只学笔触形状和形体语言,不学色和光)。
- po_hardhue.py 说明改成「纠意外色漂的辅助,保留多色分件,不当风格证明;--lock-l 会抹掉笔触」;03 Tripo 正向词、04 刻面门、06、07、09 §四同步。

### v0.80.1 — 2026-11-21 施工板加进度条(勾哥:「施工板最好有进度条」)
- lead-orchestration 第 2 节和 templates/board.md:板头总进度条(已收 / 总条数)、每行进度条(已完成段 / 派单时定的总段数),10 格字符条加百分比,只按做完的段算、返修不倒退。

### v0.80.0 — 2026-11-21 lead-orchestration 改成总控 / PM 主干(勾哥:「PM 的目的是能够高效的 supervise 子 sessions 完成一系列长任务」)
- SKILL.md 重写成 11 节 PM 主干:开工定盘、施工板自动维护(新模板 templates/board.md)、同资源串行一个收干净再开下一个(短活先跑)、派单一回合一段、Monitor + 15 分钟巡查、Unity 弹窗总控自己点掉、验收闸、有参考图 / HTML 的活实机并排两轮收完且完成汇报附最终并排图、子会话失败两次就归档换新、省 token、收尾归档。
- 10-16 荒漠样板的美术验收细则(2b–5 节和 10-17 锁文件排队)原文挪进 references/art-acceptance.md,主干只留指针。
- deliverable_checklist 分成「每条线都要」和「美术线另加」两段。

### v0.79.2 — 2026-11-20 美术 skill 跟着勾哥对「没有定论」的逐条拍板改
- vfx-production、er-blender 06:局内 VFX 默认半透明 / 叠加发光,只有碎片、宝石这类实物做实心(原「硬边主形」「不透明、无 overdraw」作废)。
- polish、codex-executor:美术工具分工改指 vault `现行口径_参考与工具分工.md`(`art-model-tool-routing` 只剩入口);概念图和其余 2D 件走 codex terra,UI 功能图标和头像走 codex。
- er-blender 08:现行上色画法以 vault `现行口径_paintover与上色.md` 为准;06 哨亭四张旧图已挪进 `贴图风格基准/_archive_20261120/`。

### v0.79.1 — 2026-11-20 ui-screen-redo 按星图试跑补工具和坑
- 新增 references/tooling.md:ScreenCapture 拍原分辨率、别直拍进网盘、job wait 比较符、星图 3D 点选走 HandleTap、关全部 Canvas 拍干净场景底 + 导出实机标记数据、codex 3×3 方向板出图标、可点击稿体积、hash 驱动 + Chrome 无头逐状态截图、合成时先查设计文档红线。
- 新增 scripts/cut_grid.py(白底网格切透明图标)、scripts/contact_sheet.py(状态总览)。
- 第二轮只改文案 / 小件可不跑第三轮,评审页写明。

### v0.79.0 — 2026-11-20 新 skill ui-screen-redo:改 UI 屏前的三路独立评审(勾哥:「让整个 work 可以脱离各种 back & forth 一次成形」)
- 流程:页面卡(转化目标、入口、分量、真数据、最新实机图、现有元素全清单)→ 五个 persona 盲看盲玩(搜打撤老玩家 0 氪、新手、小 R、中 R、大 R)、UI/UX lead 重排信息结构、主美按绝区零 + ER 画风审计 visual,三路互不看结论 → 主控合成可点击 HTML(动效、visual 全成品)→ 同一批 persona 第二轮盲测过线 → 六页签评审页交勾哥。
- references:页面卡、persona 卡与派单、UI/UX lead 派单、主美派单、评审页骨架。
- ui-placement、ui-visual-rework、lead-orchestration 开头的「先出 HTML」改成指向本 skill。

### v0.78.2 — 2026-11-20 拆掉参考闸和开工复用闸(勾哥弹窗拍板「两道都拆掉」)
- 删 `scripts/ref-gate.js`、`reuse-gate.js`、`ref-check.js`、`reuse-check.js`,`pre-tool-use.js` 去掉 1d / 1e 两段,测试去掉 13.2 / 13.3(80 过 / 0 败)。`.meta/skill-gates.json` 里的 `refGate` / `reuseGate` 开关和 `YIDE_REF_GATE` / `YIDE_REUSE_GATE` 环境变量不再有任何作用。
- 起因:这两道闸在 kryst 机 11-12 起是关着的(本地没入库的 skill-gates.json),另两台默认开着,红线 4 和 er-blender、reference-replicate 却都写「参考闸会拦」,三台机行为不一样,AI 以为有兜底。
- 规矩没变:mo.co 参考只用登记表本物件那一行、打开原图看、不该拉的不拉;文档改成「没有 hook 兜底,自己做到,验收时拿登记表那一行对」。
- skill 闸(跑 Blender 前要先加载 reference-replicate)保留。

### v0.78.1 — 2026-11-20 理顺会让 AI 拿不准的地方(勾哥:「理顺所有有可能会 confuse AI 的地方,特别是美术方面」)
- er-blender 08 上色章节重排:最前面放「现行口径」(件类 × 上色路线表;上色单派 terra;只喂底稿;发光件只画它自己),画法规矩只留 09 §四一份,10-31 到 11-11 的逐次拍板挪到文末「改口史」。评审门里「发光件有没有周围光晕」改成反过来查有没有往别处染光(11-10 铁规 0)。
- `er-shop-mkt/scripts/run_codex.sh` 支持 `CODEX_MODEL`(默认仍是 sol);08 的上色命令带 `CODEX_MODEL=gpt-6.1-terra`。之前文档写派 terra,照命令跑出去的是 sol。
- UI:ui-placement、ui-visual-rework、mockup 顶部加「先 research → 可点击 HTML → 勾哥批 → 才进 Unity」(11-14)和「这屏用 CARGO kit 还是旧 SuperCasual」的判定;SuperCasual「绝对标准」和 `Button_Back` 放最左标成只对旧屏成立;字体说明改成全部 Saira。
- er-shop-mkt 顶部列出 10-27 之后被改掉的口径(薄荷退休改黄、切边 12 设计像素、异形弹窗、文字不描边、图内嵌、资料放 vault、KV 免拉 mo.co)。
- polish 第 7 节:红线编号、参考规则、POI 植物和 POI 建筑的走法对齐现行;交付目录从 D 盘改 vault;工单模板去掉写死的 opus、旧字体口径和 Coplay 命令。
- er-character-pipeline:坑表表头标出已被取代或互相矛盾的条目和重复编号;归档一节的记忆位置从 C 盘改 vault,不再要求记 Tripo 点数。
- vfx-production 去掉已退役的 arena 进局捷径;er-ground 索引给 A1 人行道砖标上 11-06「J01 沿路粉砖全删」;几处「红线⑥ / ⑧」改成现在的编号。
- 没动、等勾哥拍板的:Tripo 小件上色走投影还是顶点色;概念图走 gemini 还是 codex;角色动作 FBX 的 avatar 设法。

### v0.78.0 — 2026-11-19 会话名改由模型起「系统:具体事」
- 勾哥 11-19:「现在翼德给每个 session 起名的方式不太好读」,同时管很多会话时找不到。原因:10-30 起标题只剩首句前 12 字硬截(「现在翼德给每个sessi」「正常我们竞品的更新频次和」),是半句话不是主题。
- 首句 UserPromptSubmit 重新提醒模型起名(10-30 关掉的那条恢复,写法换了):名字写成「系统:具体事」、不超过 16 字,跑 `session-title.js set --session <sid> "名字"`;桌面 app 里再用 `set_session_title`(self)把完整标题设上,当场生效,不用等下一句(本会话实测可行,不弹确认)。别的会话派出来的子会话跳过。
- 勾哥弹窗拍板:尾巴「_🗡️ 翼德已就位 · 日期」原样保留;旧会话不回改,只管新会话。
- 首句粗取的占位名还在(模型起名之前先顶着),截点落在英文词中间时退到词头,不再留「sessi」这种半个词。`set` 接受最长 24 字,全角冒号归一成半角。
- 测试 82/0(12.1 / 12.2 跟随新行为)。

### v0.77.37 — 2026-11-11 er-blender po_vertex:楼体 paint-over 改走顶点色
- 新增 `scripts/paintover/po_vertex.py`:按 mo.co 建筑笔触在顶点色上算明暗(整组连续渐变 / 倒角柔亮带 / 可选块间差，只改明度不改色相，跑两次结果一样),玻璃 / 屏幕 / 发光 / 招牌跳过。勾哥 11-11「ER 建筑的笔触非常难看」→ 拍板「改走顶点色」。08 顶部 11-11 条写了用法和两个坑(固定层高渐变会切出台阶;块间差只对点名的类开)。

### v0.77.36 — 2026-11-10 gates thresholds:精英位离 navmesh 边 ≥ 0.5(原 1.0 收缩算两遍)

### v0.77.35 — 2026-11-10 gates/navdump_reach:裁框假阳性
- TS 的 NavDump 按中心点裁框,外挂梯下半段在框外,第一版把 2F 判成孤岛。现在碰到导出框边(配置 `dump_box` 或 dump 里的 `box`)的连通块报 `unknown_cropped`,不算孤岛;README 写明导出框要包住入口外 10 m。TS 样例探点改名(真失物间在 (11.2, 9.0))。

### v0.77.34 — 2026-11-10 er-blender 共用寻路闸 gates/
- 新增 `scripts/gates/poi_nav_gate.py`(装机前用 .blend 按 W1 NavMesh 参数离线模拟 Recast:各层走不到的地面、门两侧连通、门宽 / 高 / 墙楣、门口净区、精英位离边)和 `navdump_reach.py`(W1 烘完读真实三角形判入口连通);阈值只在 `gates/thresholds.json`(口径 v2.0)。
- 起因:11-10 五个中 POI 各写一套量法、口径打架;TS 逐门 16/16 全过,用 navdump 一算 2F 整层和失物招领一翼是孤岛。09 §八 指向闸门,离线不过不申请 W1 锁。

### v0.77.33 — 2026-11-10 er-blender 09 §八:入口到每个房间连通性
- TS 逐门全通但失物招领孤岛、2F 上不去:验收改测入口 → 每房间 / 每层 / 精英位 PathComplete + navdump 连通块。

### v0.77.32 — 2026-11-10 er-blender 09:光影口径改成 11-10 新光
- §五「光影不动,按现行光反推材质」换成「在 11-10 新光下按受光面标定」(勾哥推翻 11-09):新件影色 1 / Keep 1、新件不跑 Rebase、投影只压暗不变色相、影子修完还发紫 = 重画。
- §七-2 同步;§六 L5 注明周围的光由 Unity 灯和 emission 给,贴图只画发光件自己。

### v0.77.32 — 2026-11-10 er-blender 09 §八:W1 落位 nav / 材质硬口径
- TS 收完(勾哥验收)提炼:门 1.6×2.3、门不超墙高、小房间收缩后 ≥ 2 m²、梯宽、门口净区、新材质影色、白平衡、同色带同管线、剖面实心、整浇无后贴边、W1 一把锁收完。

### v0.77.31 — 2026-11-10 er-blender 09 §四:重画后先删 prehue
- WS0 踩坑:po_hardhue 沿用旧 prehue 锁色相。

### v0.77.30 — 2026-11-10 er-blender 09 §五:整体只在 W1 点位看 + 审件写两段自然语言
- 勾哥 11-10 看 RES 全景投影、TS 班车:§五加两条(Blender 全景不发勾哥;参考 / 成品两段描述,审方也写;玻璃按参考)。

### v0.77.29 — 2026-11-10 er-blender 09 §四:上色后小件再和参考格并排
- 勾哥 11-10「paintover 之后更要和参考图一起 1:1 对照」:§四加一条,没有上色后并排板不装机。

### v0.77.28 — 2026-11-10 er-blender 09 §四:玻璃 paint-over 要能看穿
- 勾哥 11-10 看 TS 实拍「玻璃的 paintover 要体现出玻璃可以 see through 的那种质感…是所有的玻璃」:§四加一条(后方剪影 + 大渐变 + 斜亮带,不许平涂青块)。

### v0.77.27 — 2026-11-10 er-blender 09 §三:小件并排写不同点 + 单件盲认
- 勾哥 11-10「把建模和参考图放在一起对比,说出哪些点不同」(只管小件)「这种看不出来是什么的不应该给通过」:§三「件」加两条。

### v0.77.26 — 2026-11-10 er-blender 09 §五:W1 里别处试组装也算样板间
- 勾哥 11-10「所有 session 会在 w1 的一个地方先试组装,然后才放到真正的点位上,我不知道这样做的意义是什么」:§五「直接放进实际位置测」补一句,W1 空地 / 原点 / 临时坐标试装同样不许,第一次进引擎就装在设计坐标上。

### v0.77.25 — 2026-11-10 er-blender 09 加桌子算容器 / 室内可走 / 中型 POI 精英 / Play 开无敌真走
- 勾哥 11-10「所有带盖的带门的都要能够打开, 做成 container, 桌子也要做成 container」「角色和怪进去要能走能跑，不要穿模，中型 POI 一般会在室内放置 1 - 2 精英怪」「你进游戏拍的时候给自己做成无敌」:§一 加室内能走能跑 + 1–2 精英;§三 容器条加桌子;§五 加 Play 里玩家和怪真走一遍、容器真开、拍图先 GodOn。

### v0.77.24 — 2026-11-10 盲认闸防泄题 + 色检淡紫门槛
- 09 §二 盲认闸:图先改成中性文件名、目录和提示词不带 POI 名(11-10 子 agent 从文件名读到「LF」)。
- img_colorcheck 淡紫灰改 C* > 6(肉眼可见才算),浅灰件的微弱偏紫不再误报。

### v0.77.23 — 2026-11-10 img_colorcheck 标定
- 中性像素收紧到 C* < 6(沙地 / 土坑本色不再误报);粉紫占比并入低彩度淡紫灰(295°–350°),门槛 8 %。用中 POI r1–r4 实测:r4 全过,r3 紫墙 / r2 冷紫灰拆件 / 紫崖被拦。阴影偏色仍按 07 目检。

### v0.77.22 — 2026-11-10 生图铁规 0:全部物体本色 + 少用粉紫,强制检查
- 勾哥 11-10「生图的时候主体什么颜色就是什么颜色,绝对不要做出,例如灯光使得 F 类楼体是淡紫灰这种事情,强制执行」「仅仅是 F 类楼体吗?」「减少粉色,紫色的使用,这个主要是男生玩的游戏」。
- er-blender 09 加铁规 0(压过全表);§一 风格分类去掉「共用 HEROES 淡紫灰影」和 D 类粉彩楼体;§四 / 08 / po_prompts 发光件只画自己,不往别的面画光晕;07 / SKILL.md / reference-replicate 同步。
- 新增 `er-blender/scripts/imagegen/prompt_lint.py`(发单前查工单)和 `img_colorcheck.py`(回图查中性物体偏色 + 粉紫占比),退出码非 0 不发 / 不交。

### v0.77.21 — 2026-11-10 er-blender 09 加「topdown 一眼认出」
- 勾哥 11-10「所有 POI 从外观的 top down 就要一眼能看出这个是什么 POI」:§二 新增一条——辨识物长在屋顶 / 俯视轮廓上,盲认闸对 topdown.png 单独再跑一次。

### v0.77.20 — 2026-11-10 er-blender 09 POI 检查表补 11-09 晚四条纠正
- 勾哥 11-10「补进去」:§三 新增「屋顶」三条——平顶不做夹心饼干(屋面色铺满到边、5 cm 45° 硬斜棱、雨棚离檐口 ≥ 0.4 m)、屋顶吞没只用立体件不贴平面苔斑、屋顶细件进 W1 关投影;§四 加顶棱不画亮带、投影后跑归属检查防串色(HB `hb_po_owner.py` / `hb_po_bleed.py`)。
- §五 / §七 颜色改成 11-09 最终口径:光影不动,按现行光反推「材质 × 色类」增益到参考色差 ≤ 10;不按法线做顶面补偿;阴影 hue / 立面偏紫 / 顶面过曝的修法归光影会话。§六 加每个屋顶裁出放大看 + 屋顶剖开图查串色。来源索引补 5 条记忆。

### v0.77.19 — 2026-11-09 er-blender paint-over 只喂底稿 + po_hardhue 硬锁色相进 skill
- 勾哥 11-09 晚「不要给 paintover 生图的时候喂 moco 的图」「参考图什么色,paintover 就应该是什么色」「paintover hue 不是你要考虑的事情」:`po_prompts.py` 改为只喂底稿(N=1,移植 WS2 `ws2_po_prompts.py`,加 NO ENVIRONMENT LIGHT、独立灯件不画第二条、木件只留板缝);配置写 `style_refs` / `card` 报错退出。用 WS2 配置实跑,和 WS2 原提示词只差这三处。
- 新增 `scripts/paintover/po_hardhue.py`(移植 WS1):轮廓内 a/b 换回底稿、只留 L,本模型灯保留;取代 po_colorlock 作默认锁色。WS1 五张 sheet 实跑与原脚本输出逐字节一致。
- 08 / 09 / SKILL 同步;M1 样例配置删 card。

### v0.77.18 — 2026-11-09 er-blender 09 POI 交付前检查表;植物 / 颜色 / 地形路由拍板
- 勾哥 11-09「写进 skill」:把 10-31 ~ 11-09 对 J01 POI 的约 60 条纠正整理成 `references/09-POI交付前检查表.md`(设计 / 出图 / 建模 / 上色 / 进 J01 / 交付六段逐条打勾 + 头号四类 + 来源索引);SKILL 工作纪律加「每轮交付前过 09」。
- 同日拍板三条路由:POI 灌木 Blender 逐片叶建、树冠走 Tripo;颜色从没有 hue 的概念图本色取(不再以邻居 POI 实机色为目标);地形植物和崖走 Unity 编辑器 + codex。SKILL 路由表同步。
- 08 顶部加过时说明:生图只喂底稿一张、不喂 mo.co 图,画完 hardhue 硬锁色相(`po_prompts.py` 默认仍喂三张,脚本未改)。

### v0.77.13 — 2026-11-09 er-blender 高模烘低模 bake_hi_to_lo.py + 总装导出样板
- 勾哥 11-09「高模烘到低模」:新增 `scripts/blender/bake_hi_to_lo.py`(Cycles selected-to-active,顶点色件走 EMIT、带材质件走 DIFFUSE/COLOR;由 ArtWork 一次性 refine_flora.py 通用化)。PARK 圆花坛 32k → 282 三角。
- 07 加「高模烘低模 + 总装导出」节:总装导出样板 park_final.py、预算门顺序、hide_render 坑、复用库先渲一眼。

### v0.77.12 — 2026-11-09 er-blender 面数预算门 + 低面数植物单元 + 长凳四版复盘
- 勾哥 11-09「要需要面数预算的限制」:07 加面数预算节(S ≤ 300 / M ≤ 1200,超了不交);PARK 实测 look-dev 版花坛 32k、低面数长凳 276 合格、花坛压到 300 掉质量待定。
- `plants.py` 加 `leaf_card` / `flower_star` / `dome` / `mound_lp` / `vine_lp` / `tris`。
- 07 加「长凳为什么四版没做对」六条根因与对应规矩。

### v0.77.11 — 2026-11-09 er-blender 单件精度为目的;POI 植物改 Blender 建;plants.py
- 勾哥 11-09:这套工具 / skill 的目的是单个物件建模精准、细节还原(PARK 石木长凳、高脚圆花坛被点名);概念图永远是概念图,摆位小偏差不纠结、不同步设计数据;植物建模也由 Blender 做。
- 07 加「单件精度」节:裁格 → 单件拆解卡 → 取色 → 每件一个函数 → 按格角度单独渲并排;PARK 实测瓶颈 = 凭眼睛读比例(4 轮不收敛),下一步量化对位 `item_fit.py`(待勾哥同意)。15 分钟节的冲突口径改为「小偏差不纠结」。
- 新增 `scripts/kit/plants.py`(尖头叶片 / 五瓣花 / 叶团 / 垂藤,v0 未验收);SKILL 路由表:POI 植物进 Blender,地形树草崖是否也改待确认。

### v0.77.10 — 2026-11-09 er-blender PARK 实跑一轮后补口径;kitlib 加 vcyl / vring / beam
- PARK 公园花园第一次按「小 POI 一轮 15 分钟」完整跑完:开工到出图约 7.5 分钟,叠图第 2.5 分钟就暴露了 6 处设计坐标和概念图的冲突。
- `07` 补:看板 topdown 是 V5 46° 视角要用 `--view g46`、位置检查点标脚点 z=0、ref-mask 只圈渲染了的东西、评审图用 Workbench FLAT 看本色、自查四条(细长件成片、屋顶坡度、穿插、颜色被光压暗)。
- `kitlib` 新增 `vcyl` / `vring` / `beam`;`blockout.py` 加 `shape: cone` 和 `seg`(八角亭这类正多边形)。

### v0.77.9 — 2026-11-09 er-blender 小 POI 一轮 15 分钟:拆解单 → 体块 → 叠图
- 勾哥 11-09:POI 建模返工多是"对参考的观察、理解、解构不到位就开建";要求每个小 POI 一轮建模 15 分钟内回截图。做法:把"看图"换成能核对的产物——拆解单(每件写用途、格号、参考里没有什么)、体块、叠到概念图上量偏差。
- 新增 `er-blender/scripts/kit/blockout.py`(parts JSON → 体块 .blend,约 3 秒)、`scripts/kit/overlay.py`(对应点配准相似 / 仿射 / 单应,三联叠图板 + 闪烁 gif、IoU、检查点偏差;≥4 个同高对应点时反推概念图相机,估"概念图把它画了多高",透视不自洽时标 UNRELIABLE)、`scripts/blender/overlay_render.py`(Workbench 只渲一个集合 + 导出投影矩阵,视角 top / g46 / cam / concept)。
- `reference-replicate/refkit.py` 加 `cells`:参考图打字母 + 数字格号,拆解单 / 观察表用格号指位置。
- `07-建筑部件拼装` 加「小 POI 一轮 15 分钟」节(时间表、命令、叠图怎么读、AI 概念图透视不自洽的处理、LH 河口灯标试跑样例);SKILL 脚本表和工作纪律同步,Blender 路径两处都找。

### v0.77.7 — 2026-11-05 er-blender 颜色从参考受光面直取、不混灰;小件走顶点色不投影
- 勾哥 11-05:「发黄发灰」「直接提取参考图的颜色」「未来所有 session 的 paintover 都直接从参考图上提取色,不要自己混入灰色」「哪怕直接全部绿色通刷」。三矿点查实:色板取整件中位 + 锁色压 chroma 0.7 + K 压暗 = 掺灰,暖太阳再把饱和色色相带偏。
- `08-干净上色paintover`:顶部加两条拍板——取色表(参考受光面亮度前 25 % 中位,hex + 来源进 `palette`)、引擎闭环标定(探针算传递、材质色 = 参考色 ÷ 传递,不手调 K)、装饰做不干净就通刷;小件 / 圆件 / 斜放件不走三视角投影(图集烘明暗 + 斜面拉伸 + PaintUV 重叠),改 Col 顶点色 + LabLit,样板 J01v7_Mines `gen_common/vcol_rules.py`。
- `po_colorlock.py` K_DEFAULT 0.7 → 1.0(不压 chroma;纯中性灰仍 0.35);SKILL 路由表同步。

### v0.77.6 — 2026-11-05 本机附加脚本 local-hooks(DuckCenter 跑 ER 记忆清单生成器)
- 勾哥 11-05:"挂进 yide 插件自己的 hook"(Claude Code 用户级 settings 加 hook 被 auto 模式拦)。新增 `scripts/local-hooks.js`:读本机私有 `~/.yide-local/local-hooks.json`,按事件把配置里的 node 脚本分离到后台跑,不等结果、异常全吞;没有这个文件就什么都不跑,所以只影响配了的那台机器。
- `session-start.js` 开头 `fire('SessionStart')`,`stop-audit.js` 开头 `fire('Stop')`(Stop 和 SubagentStop 都走它);两处都包在 try 里,不改简报和审计的输出。
- 第一个用户:DuckCenter 配了 vault `07 - AI上下文/AI记忆/_tools/er-memory-regen.js`,每个会话开始和每轮结束重建 ER 的 MEMORY.md。新增测试 local-hooks(没配置 0 条 / 只拉起存在的脚本 / 后台真跑并拿到参数)。

### v0.77.5 — 2026-11-05 er-blender paint-over 旧笔触画法残留全清,锁色进 skill
- 勾哥 11-05:"我要求你强制清除这次"(11-04 已拍板 J01 建筑拆件一律干净上色、完全抹除旧图记忆)。er-blender 的 description、Trigger 词和路由表不再写"手绘质感 / 加 mo.co 笔触",改成"干净上色 paint-over:底稿 → sol 干净上色 → 配准 → 锁色 → 投影回 UV → 图集";`03-道具风格化` 第 4 条改为 paint-over 干净上色。
- `08-手绘paintover.md` 改名 `08-干净上色paintover.md`,标题和正文去掉"手绘 / 笔触"口径;原理写清 sol 只喂三类参考(画布 / 06 整图 + 哨亭裁区 / 本件设计格);3.5 锁色给出真命令;坑表加 WS 测候站 11-05 六条和 M2 矿点黄绿凝胶一条。
- 新增 `scripts/paintover/po_colorlock.py`(从 WS 工地 color_lock.py 通用化):色板从配置新字段 `palette` 读,L 跟底稿、a/b 跟色板,中性灰压到 0.35,glow 跳过。
- `po_register.py` 加两个开关,默认行为不变:`--strict-key`(背景只认近纯 #00FF00,去溢不碰高红像素,给绿色 / 黄绿物件)、`--identity`(不跑 ECC,给稀疏侧视 sheet)。
- examples 只留新样板:哨亭 `j01v7_bh_booth.json` 补 `palette`,新增矿点 `j01v7_mine_m1.json`(card / extra / palette,无 style_refs / marks)。

### v0.77.4 — 2026-11-05 专家卡同步按内容比,测试不再写真实 ~/.claude/agents
- 勾哥 11-05 发现全局 executor 还是旧版。根因:`test/run.js` 没隔离用户主目录,跑 session-start 时把模板专家卡写进了真实 `~/.claude/agents`(10-31 12:35 那次);`sync-experts.js` 只在"大脑比副本新"时才拷,副本时间戳更新,大脑里的新卡就一直过不去。
- `sync-experts.js` 改成内容不同就用大脑覆盖(忽略 CRLF 差异),不再看 mtime;测试把 HOME / USERPROFILE 指到临时目录;新增测试 14.1(换回旧脚本会失败)。

### v0.77.3 — 2026-11-05 gaoguang-3d 补 LabLitMaterial
- 勾哥 11-05:"全局都是使用同一种 shader LabLit"。gaoguang-3d §1 第 4 步写明工程代码取 shader 走 `Gameplay.Rendering.LabLitMaterial`,并提醒它 `Create` 的默认值是旧参数换算来的,建完要按 battery_goblin 那组覆盖。大脑仓 ER 常驻注入、项目事实、executor 卡同步写入"3D 只用 LabLit"。

### v0.77.2 — 2026-11-05 3D 材质做法统一改 Lab/LabLit
- 勾哥 11-05:旧 skill 还在教老 toon 材质 remap,纠正为 LabLit。原 ToonLit 已于 2026-10-30 换成 LabLit。
- gaoguang-3d §1 改成 LabLit 材质 + remap,参数表以 `J01Creatures_20261030/battery_goblin_revised.mat` 为准,remap 样板指 `doe_natural.fbx.meta`;10-07 Wren 那组旧参数删除。
- er-character-pipeline:`materials_setup.cs` 改 `Shader.Find("Lab/LabLit")`,参数 BASE/THRESH/SOFT/TINT/AMB/RIM/RIMPOW,发光走 `_UseEmissionMap` + `_EMISSION` + `_EmissionMap` + `_EmissionColor`,描边和旧暗部键全删;`spring_spec.py` 读配置 `unity.lablit`(原 `unity.toon`),渲染目录 `_toon` 改 `_lit`;`char_config.example.json` 材质段同步;SKILL 阶段 8、07、05、pitfalls、REVIEW 同步。
- executor 模板红线 8 改为"3D 模型用 Lab/LabLit,本身没有描边"。

### v0.77.1 — 2026-10-31 开场瘦身(6878 → 5237 字)
- 勾哥 10-31:"不要给翼德开场太多负担"。张飞情境台词保留,说明压成两行;scope 契约压成两行。
- 交易 / 异步 PvP 写法挪进 cloud-code-deploy「强一致核心的写法」;启动场景键、domain reload 关闭挪进 playmode-verify-iterate 第〇步。
- UI 分工(勾哥手摆、我接线)从开场删除:CARGO 屏一律改 `Cargo<Screen>Setup.cs` builder 重跑(ui-placement 等同步)。
- 红线⑥ 改叫"mo.co 参考红线"(大脑仓红线合并后编号变了)。

### v0.77.0 — 2026-10-31 参考闸:mo.co 参考按物件锁定,登记的图要真打开过
- 勾哥 10-31:mo.co 前置参考"有时拉不相关的截图;同一个物品前后拉不同的截图;明显不需要时也拉"。审计 25 个会话:三张整帧被不同活当默认开场;同一张水面帧在 lineup 里叫 16 和 28、结论互相矛盾;出 icon 也拉;ref 笔记引用了库里不存在的文件。
- 根因:红线⑥只要求"开过 mo.co 图",不管开的是哪张;10-16 丛林 Lab 已有的按物件锁参考登记表(Sheet「jungle lab」组件清单 I 列)没人用。
- `scripts/ref-check.js`:`lock --object … --refs "<文件名> 裁 …"` / `lock --none …` / `exempt --why "<类别>:<说明>"`,校验格式(refs 最多 3 张;免参考类别:不改外观/图标头像框/商店营销/UI/Tripo生成/只写文档派单/非ER)。
- `scripts/ref-gate.js`(PreToolUse 调用):每轮第一次跑 Blender、Blender MCP、派 codex 出图、Coplay 生成图片 / 3D 前,本轮必须有一条合格登记;lock 的每个文件本会话必须真用 Read 打开过原图(读 ref/ 拷贝不算)。图标 CLI、codex 写代码不拦;读不到 transcript 不拦;Codex 跳过;`YIDE_REF_GATE=0` 或 `.meta/skill-gates.json` 的 `{"refGate":{"enabled":false}}` 可关。
- reference-replicate §0、er-blender 第 0.5 步、08-手绘paintover 改为从登记表取参考。新增测试 13.3。

### v0.76.0 — 2026-10-31 开工复用闸:每轮开工前先查现成 skill / 做法 / 可复用件
- 勾哥 10-31:"不止是这一个 skill,我需要一个通用的开始做之前的 gate 来检查这个是否已经有可以使用的 skill 或是做法,是否有东西可以直接复用。"
- 病根:选 skill、找现成件只在接活那一刻做一次;活中途变了样不再回头查,就自己临时写脚本绕远路(10-31 stage.py / refkit.py 现成不用;10-24 Lab 做法卡零使用)。
- `scripts/reuse-gate.js`(PreToolUse 调用):每轮用户消息之后,第一次"开工动作"前,本轮必须先有查找(Grep/Glob/Skill/读 SKILL.md/ls·grep·find),再跑 `reuse-check.js record --task --skills --reuse` 登记;登记里写要用的 skill 必须本会话真加载过。没做就 deny,拦截消息里附全部可用 skill 清单和登记命令。
- 开工动作 = 新建代码文件、跑 Blender 脚本、派 codex、派子 agent(Explore/Plan 等只读的除外)、起 Workflow、Coplay execute_script/create_/generate_。改已有文件不拦;后台任务通知不算新一轮;读不到 transcript 不拦;Codex 跳过;`YIDE_REUSE_GATE=0` 或 `.meta/skill-gates.json` 的 `{"reuseGate":{"enabled":false}}` 可关。
- hooks.json PreToolUse matcher 加 `Agent|Task|Workflow`。新增测试 13.2。

### v0.75.1 — 2026-10-31 skill 闸:跑 Blender 前必须已加载 reference-replicate
- 勾哥 10-31 问"总是不加载 skill 的根本原因、怎么保证"。会话记录:14 个跑过 Blender 的会话,0 个加载过 reference-replicate;er-blender 里早写了"走 reference-replicate",照样没加载。文字规矩靠不住,改成机器拦。
- `pre-tool-use.js` 新增 skill 闸:Bash / PowerShell 里跑 `blender -b … -P/--python`,或调 Blender MCP 的 execute_blender_code,本会话 transcript 里没有真实的 `Skill(reference-replicate)` 调用就 deny,提示先加载。加载一次本会话放行;读不到 transcript 不拦;Codex 跳过。可用 `~/.yide/.meta/skill-gates.json` 覆盖。
- er-blender 工作纪律第 0 步改为加载 reference-replicate;07 补"先量比例、先复述打回、白模没过不画"。

### v0.75.0 — 2026-10-31 er-blender:部件化建模 + paint-over 手绘质感管线
- 勾哥 10-30/31:J01 POI 建筑和小件"建模非常棒","painter over 的把控尤其好,需要未来根据不同的场景不断复用"。
- er-blender 新增 `07-建筑部件拼装`(先做墙、门框、屋顶、壳段再按设计坐标拼,不做地板,Claude 直接做)和 `08-手绘paintover`(底稿 → sol 手绘 → 配准 → 投影回 UV → 图集;游戏镜头固定所以只画 G 视角 + E/W 侧视;三道门 + 10 条实测坑)。
- 新脚本:`scripts/kit/`(J01 有顶屋 / 母舱 / 遗址 / 16 种小件 / 家具生成器)、`scripts/paintover/po_*.py`(配置驱动,换场景只写一个 JSON;`examples/` 有 J01 三份)。在 J01 props 上复跑,打包布局与原版一致,投影和评审图正常。
- 03 道具风格化:自建件那条从"未实测"改为指向 07/08。

### v0.74.0 — 2026-10-30 skill / agent 去冲突与合并
- 勾哥 10-30 让盘点翼德全部 skill 和 agent。按他的拍板:Fable/Opus 分工不再写进 skill / agent(他每次对话自己说);红线⑥加 Tripo 生成免前置拉 mo.co;图标头像框走 gemini 工具箱;Planyway 默认发不问。
- 合并:`unstuck-playbook` 并进 `feature-development` 附录;项目 skill `ui-design-match` 并进 `ui-visual-rework/references/design-match-parity.md`;个人 skill `codex-executor` 挪进插件(三台机同步)。
- 去冲突:Unity 通道统一 CLI 为主、Coplay 兜底(ui-placement / ui-visual-rework / ui-truth-reclaim / feature-development / gaoguang-3d / vfx-production / cloud-code-deploy / plan / ui / qa / review);临时脚本落点对齐 CLAUDE.md 锁协议;UI 改动先判轨(已 prefab 化改 prefab、禁重跑退役 builder);画布 Match 按 YAML 实读(HomeScreen 主 canvas = 0);polish 删掉 10-06 作废的美术分工和 Brawl Stars 标尺;er-character-pipeline / lead-orchestration 去掉写死的模型名。
- plan(闭环造鸭):检查点改成里程碑原子 commit + `git revert` 回滚,不再 stash、不再建分支。
- er-icon-gen / er-frame-gen:bash 里读不到 `ER_IMAGEGEN_DIR` 时从注册表补读。
- 测试断言 1 条跟随 plan 新行为。

### v0.73.0 — 2026-10-30 去掉让模型变慢、不按指令、过度设计的几处
- 勾哥 10-30 让查本机翼德。会话记录里的证据:每条用户消息平均外包 0.53~0.72 次(9 月前 0.19),sleep 轮询 10-24 后一周 378 次;scope 收尾闸累计拦了约 160 次;关键词推荐模板 84 次,多数和当下任务无关。
- 派活(大脑 charter):改成主会话自己执行,只有能并行的大批量活和出图才派,派单带原话和参考图,等结果走后台通知。
- scope:简报从「多步任务必用」改成可选,只在勾哥要求把清单做完时登记;删留尾闸(它逼模型不问就接着干)。覆盖度闸、诚实度闸保留。
- 简报去杂事:删「静默存 prompt」;记忆整理到期不再「回应前先做」,改成勾哥说了才做;删战绩判据;开场问候只在第一条回复带一句。
- UserPromptSubmit:prompt 推荐默认关(`YIDE_PROMPT_RECALL=1` 才开);不再让模型另跑命令起会话名。prompt 匹配只看 keywords,ASCII 词按整词匹配。
- 「顺手补」:大脑 charter 和 ER 段改成看到缺口列出来问,不自己扩。
- 测试 77/0(改了 3 条断言跟随新行为),validate 通过。

### v0.72.0 — 2026-10-30 撤掉 patri 机 10-24 后的省限额 / 拆 session 改动
- 勾哥 10-30:10-24 后 patri 机对翼德的省限额改动让 Fable 和 Opus 都变傻,以抹除为主还原到 10-24 前;只留「隔夜后在同一 session 发消息的拦截」(那条在 patri 机 `~/.claude/settings.json` 的 context_guard,不在本仓)。
- 删 session-relay mod(v0.71.4/0.71.5):不再自动开续篇、不再自动压缩;`hooks.json` 去掉 `modules`,`plugin.json` 去掉 `types`,README 去掉对应行。
- lead-orchestration 撤 10-25 的 8c「lead≤200K、子会话 45 分钟收回合、过大换 lead」和派单里的 45 分钟条。
- v0.71.7 / v0.71.8 已在 10-30 合并时丢弃;版本号跳到 0.72.0,让各机插件缓存不再停在旧的 0.71.8 目录。

### v0.71.6 — 2026-10-29 gemini 工具箱入 git,duck center 也能出 icon/头像框
- 工具箱 `F:\AI\Claude\ER` 建私有仓 `guxipi/er-imagegen`(只收 .py 和文档,产物/队列/key 不进)。CLI 里写死的 vault `I:` 和 Unity `F:` 路径改为先认 `ER_VAULT` / `ER_UNITY_PROJECT`,否则扫盘。
- er-icon-gen / er-frame-gen:工具目录改读 `ER_IMAGEGEN_DIR`(默认 `F:/AI/Claude/ER`),开工先 pull;er-icon-gen 加第 0 节新机器安装。key 由勾哥自己在每台机 setx。

### v0.71.5 — 2026-10-28 session-relay:auto mode 下开续篇被拒的修复
- 真机报错:`$.mcp.call(ccd_session, start_session) refused: The server-side auto mode classifier gave no verdict ... the request that produced this action did not ask for one`(原因码 `server_not_requested`)。mod 自己发的调用不在任何模型回复里,auto mode 的服务端审核没有结论,一律拒;冷 session 自动续篇、按钮、`/relay-now` 全受影响,和 `initiation` 填什么无关。
- 勾哥拍板:mod 用 `tool.check` 放行自己发起的 `start_session` / `get_session` / `detach_session` 三个调用,只限 `next.origin.plugin === 'yide'`;模型自己发的这三个调用照旧走审核(加了一条测试守住)。
- 离线测试工具里 `$.mcp.call` 不经过 `tool.check`,放行这一半只能在真 session(auto mode)里验。

### v0.71.4 — 2026-10-28 session-relay mod 并进翼德:冷 session 不唤醒,自动开续篇
- 原先只装在一台机器(`~/.claude/mods/session-relay`,靠 `settings.json` 的 `env.CLAUDE_CODE_PLUGIN_DIRS` 加载),现在源码放 `mods/session-relay/`,由 `hooks/hooks.json` 的 `modules` 加载,三台机器装翼德就带上。
- 两件事:闲置 ≥1h(缓存已过期)的 session 收到子会话 / 子 agent / 任务通知这类自动回报时不唤醒它,用它最后一条汇报 + 这条回报自动开一个续篇 session(开完 detach,回报 drop);上下文 ≥400K 时输入框上方出「开新 session 续」按钮,`/relay-now` 同效。
- state 归属从 `session-relay` 改成 `yide`(`types` 契约同步),行为不变;测试文件补正类型(`claude plugin test` 5 个全过,tsc 零错)。
- 已经用 `CLAUDE_CODE_PLUGIN_DIRS` 装过旧 mod 的机器,要把那一项从 `settings.json` 删掉,否则两份都加载、按钮和续篇会重复。

### v0.71.3 — 2026-10-27 er-shop-mkt:skill 不再规定具体某一屏
- 勾哥:"skill 不需要规定具体某一屏幕是什么,整理 skill 所有对某一屏幕细节的规定都删除"。删掉 SKILL 第 2 节每类礼包版式表和 BP / 7 日 / 成长基金 / 充值卡 / 新手礼包的屏级口径;02 章只留跨屏复用的部件(gun badge、角标、价值贴纸、两段式价值句、人物出框、挂板、任务行)和人物插画画面规则;03 章模板用途改成通用说法。屏级拍板改记项目记忆和评审稿。

### v0.71.2 — 2026-10-27 er-shop-mkt:充值卡只留可复用规则
- 勾哥问"这些为什么要写入 skill"。月卡 / 免广告这两张卡的具体画面(谁拿什么、A/B 版选了哪个、成图路径)挪去项目记忆;skill 只留规则:一眼读出卖什么、动作合人设和 Gen Z 语感、肢体对手册、画里只留完整的关键字、道具位置写死在 prompt。

### v0.71.1 — 2026-10-27 er-shop-mkt:充值卡卡面第三轮(W4 转)
- 月卡改双手举 "30" 台历(原版一只胳膊从身后伸出且露臂,勾哥:"月卡的胳膊是从身后伸过来的"),prompt 加 ANATOMY 段;免广告一拳打穿作废("这个是 Gen Z,想想 gen Z 会怎么做"),定 A 版刷手机 + 一指弹飞 AD;GUARANTEE 角标改深墨底 + 错位品牌色边 + 硬投影("角标根本看不出来");道具位置写死在 prompt 里,不靠事后挪图。

### v0.71.0 — 2026-10-27 er-shop-mkt 整理:去掉矛盾和重复,UI 规则统一指向 CARGO_tokens 第十七节
- 勾哥拍板丰富度最后两条:网点"下面大、opacity 低,越往上或越靠近视觉中心点越小、越趋近透明";BP 付费格"使用紫色炫彩,opacity 低一些"。同时要求把 skill 和 UI_CARGO 一起整理。
- vault `CARGO_tokens.md` 重排成 10-27 整理版(旧全文存 `CARGO_tokens_存档_2026-10-26版.md`):开头散段合并为第一到第七节,第八到第十六节保留节号,新增第十七节"丰富度:底纹、渐变、半透明、投影"。
- SKILL 第 1 节重写为合并后的现行口径 + "被否过"清单,不再重复 tokens;版式表和 02 章的 BP / 7 日 / 成长基金 / 任务行 / 新手礼包按样板屏改写;检查单删掉过时的第 7、8 条,改为指向第十七节。

### v0.70.7 — 2026-10-27 er-shop-mkt:纹样只用点阵、只放装饰带;BP 改整行卡
- 勾哥:"KV 上不要加 pattern;需要阅读的内容不加;一般是这种地方加,加点阵就好";BP 多色浅彩付费列"依然丑的令人无语"。SKILL 口径写明点阵只放装饰带、一张表不混多种底,BP 按 7 日的整行卡写法。

### v0.70.6 — 2026-10-27 er-shop-mkt:渐变底纹走浅色大块面,禁高饱和炫彩细菱格
- 勾哥给三张参考(30-DAY 補給品卡 / 共和国デッキ / ミッションパス付费列),否掉紫→品红→青炫彩 + 细菱格线:"太难看了,删掉永远不要这么做"。SKILL 口径写明浅底、轻渐变、大块半透明几何面 + 渐隐网点;品阶包边按游戏实装 4px@1080、无墨线。

### v0.70.5 — 2026-10-27 er-shop-mkt:7 日布局定为商业屏样板
- 勾哥:"7 日任务这一屏的 layout ok 了,主要 item 要用贴纸包边来展示品阶,而不是 item frame……其他的也参照这个来"。SKILL 口径补这句,并指向 v3 样张(Claude 版与 codex 版)。

### v0.70.4 — 2026-10-27 er-shop-mkt:充值卡卡面要一眼读出卖什么
- 勾哥 10-27(W4 会话转):"卡面的内容跟月卡和免广告需要有联系,目前读不出来"。过稿做法写进 02 章:月卡 Vesper 撕 "30" 台历变宝石,免广告 Rook 一拳打穿 "AD" 弹窗("AD" 完整不被挡);关键道具卡中央约 45% 卡高;HTML 卡面图左移避开角标和卖点面板。mkprompt.py 加 `prop`、`text` 字段(text 只放行 STORY 点名的字)。

### v0.70.3 — 2026-10-27 er-shop-mkt:丰富度第三轮意见 + codex brief
- 勾哥对 v2:品阶仍走模切描边;带描边 item 可以不放格子;勾不能灰;不是所有纯色都换渐变+底纹,要写清纯色/渐变/mix 的使用逻辑;不要折角丝带;字标不立细规范;列头行要和内容分开;7 日方向对了。写进 SKILL 第 1 节和检查单第 7 条;v3 交 codex,brief 在 vault `UI_CARGO/handoff_2026-10-27/research/BRIEF_codex_cargo_rich_2026-10-27.md`。

### v0.70.2 — 2026-10-27 er-shop-mkt:丰富度方向定为"贴纸 flat + 底纹/渐变/半透明/投影"
- 勾哥否了 v1 丰富度提案的厚度按钮、高光弧、立体勾章:"之前的贴纸、flat 风格很好,我希望通过底纹、渐变、半透明、drop shadow 来做出不同"。SKILL 第 1 节口径和检查单第 7 条改成这个方向;样张改指 `research/cargo_rich_proposal_v2_2026-10-27.html`。

### v0.70.1 — 2026-10-27 er-shop-mkt 补勾哥第二轮意见:组件要有材质
- 勾哥看 First Extract 改版 mock:"修改后依然不够有游戏感""背景都有 pattern 和装饰,不是平面色""每一个 component 或每一行都有一个 visual"。写进 SKILL 第 1 节口径和第 3 节检查单第 7 条;12 个组件的提案在 vault `UI_CARGO/handoff_2026-10-27/research/cargo_rich_proposal_2026-10-27.html`,未拍板前不当规范。

### v0.70.0 — 2026-10-27 新 skill er-shop-mkt:商店礼包 MKT visual + 商业化 UI
- 起因:W4 商业卡 9 屏迭代到 v4,勾哥每轮都要重新给意见。把历次改稿口径写死:gacha 不要宝箱改卡包/点数卡、包装是以当周枪为主的营销画面(彩色枪 + 白边 + 品阶外描 + 错位影子 + 放射底,剪影实测糊)、物件图只喂 v4 icon 母版禁材质词、有 key art 的屏都要人物、选项用图不用字、BP 竖排三列付费列炫彩大格 PLUS 改 MAX、充值卡横版人物卡面 + 价值句 + GUARANTEE 角标且不要黄描边。
- references/02 版式配方:七类屏(卡包、点数卡、横版充值卡、新手礼包、BP、7 日、成长基金)的骨架和 W4 现行 CSS 函数(foilPack / stk / giftCard / kvOof / peg)。03 出图管线:KV、卡面、物件、抠人物四类模板分开喂参考。
- scripts:mkprompt.py(jobs.json → codex prompt,拦材质词、kv 必填 TIME AND LIGHT、参考图存在性检查)、run_codex.sh(关 host skill 跑 image_gen)、check_rollout.py(查 rollout 里 image_gen 真带的参考张数、是否打开过全局 ER 美术 skill;W4 四份真 log 回测通过)、key.py(收紧阈值抠绿)。
- 配套报告 vault `UI_CARGO/handoff_2026-10-27/research/game_feel_2026-10-27.html`:Pinterest ui_reference 板 50 张学习 + CARGO 为什么不像游戏;SKILL 第 3 节"像游戏检查单"由此来。

### v0.69.0 — 2026-10-26 角色皮肤按部件换:底模冻结 + 拆件对齐适配
- Coda 实测:Tripo 每次整身重生成脸都会变(寸头版脸前部对定稿 mean 2.95 mm),并按总高归一化缩放身体(寸头版大 1.65%),所以皮肤不能整身重生成。改为每个英雄冻结一个底模(定稿脸 + 打底衣 + 寸头),发型/帽子/上衣/下装/鞋各自从新生成里用 Detailed 拆件挑出来,相似变换对齐后适配到底模。槽位五个(勾哥定)。
- 上衣(夹克):贴回后四条边界环最大缝 ≤ 0.154%H,穿模 789→10。发型(卷发):只推不拉 + 焊接平滑 + 补推,头发在头皮里 0%,剪影 IoU 0.97~0.999。
- 老英雄剃头:定稿模型沿光滑场等值线切掉头发、桥接寸头头皮,脸一个顶点不动,开放边 0;六轮弯路(锯齿洞边、位置焊接、钳制区定错、桥面 UV 跨缝)写进 10 章。老英雄发型槽不能空。
- 新增 references/10-部件换装.md 和 scripts/blender/part_align、part_pick、part_graft、part_fit、head_shave;四个 part 脚本在 Coda 上复跑和实验逐项对上。没实测:下装/鞋/帽子、绑骨后形变、Unity 槽位挂件。

### v0.68.0 — 2026-10-26 角色保脸减面换算法:身体 meshoptimizer、头 collapse
- 衣服正背侧逐方向查出纯 collapse 把马甲包边、扣环、衬衫揉软后,第三轮比了缩小手保护、折痕保护权重、meshoptimizer 属性感知简化、65k 四条路。胜出:身体用 meshoptimizer simplifyWithAttributes(硬边结构线不被揉软)、头用 Blender collapse(圆形不出锯齿)、脸前部和手(0.45 头高)锁定。Coda 对 20 万原模:上身白模 SSIM 0.884→0.938、下身 0.912→0.943、脸 0.9745,背面扣环拖影消失。折痕保护权重全面变差(星状长条三角),纯 meshoptimizer 脸 0.928 不过门。
- meshoptimizer 1.3.0 简化器(MIT)vendored 进 er-character-pipeline/scripts/blender/vendor,只要 node;--method collapse 保留旧做法。

### v0.67.0 — 2026-10-26 角色管线:头小的角色改走"整身 20 万面 + 保脸减面",不再默认分头
- 诊断(Wren 与之后 6 个角色逐阶段对照):Wren 之后人物精度掉下来,根因是 6.5 头身角色整身 6 万面生成时头只分到 3~6 千面,于是改走分头换头,而领口碎片、脸岛、耳洞、颈断口、长发融壳、鸟嘴下巴大多出在换头这一步。10-24 写进 SKILL 的"head_ratio ≤ 0.17 直接分头"来自 LOG 把一句条件句记成了定论。
- 新做法:阶段 3 整身一次生成 200,000 面(网页价格仍是 30 点),上贴图后跑新脚本 scripts/blender/protect_decimate.py:焊 UV 缝 → 几何圈脸前部+双手硬保护 → DECIMATE collapse 到 58,000 → 投原模法线 → validate 去重复面。Coda 实测 194,895 → 57,997,头 11,113 面(6 万直出 6,205)、脸前部 2,468(直出 782,Wren 1,710),脸特写对 20 万原模 SSIM 0.973,无拼缝。只验证到模型阶段,绑骨/换脸/入库待跑;剩下与 Wren 的差距在 Tripo 烘进脸部皮肤的明暗斑,靠 tex_clean 和脸图集。
- 改动:SKILL 总纪律、00 章第 3 步、03 章面数设置与贴图页换图步骤、pitfalls 116。分头换头降为备选。

### v0.65.0 — 2026-10-26 tripo-blender-stylize 扩成 er-blender;er-character-pipeline 迁入本仓
- tripo-blender-stylize 改名扩成 er-blender:ER 所有非角色 Blender 活的总入口。references 分 01 通道(官方 Blender Lab MCP v1.0.3,社区版已卸)/02 bpy 5.1 坑表/03 道具风格化/04 验收门/05 导出 Unity/06 离线件;scripts/blender 带公共库 _er_bl.py 和评审台 stage.py(V5 46° 镜头 + 正交 + 128px 游戏尺寸,lablit/white 两模式)。
- 03 改口:10-26 两把通用枪两轮 A/B,十个变体没有一个全面赢过 Tripo 原模,旧"减面→平滑→倒角→色彩归并"五步不再默认跑;改成生成端先做对、Unity importer 零成本层、Blender 只按症状修。
- Tripo 只用网页版(10-26 勾哥定),actions/polish.md 里 10-06 的"用 tripo cli"原话后补了改口。
- er-character-pipeline 从 kryst 机本地迁入本仓(三机同步、可回退),绑骨阶段新增 deform_gates.py:手臂钻躯干 ≤15% + 小幅度姿势拉伸两道数字门,Tuba 坑 77 能抓到,Wren/Rook2 不误报。

### v0.64.0 — 2026-10-26 新 skill er-icon-gen:icon 走 gemini 工具箱 CLI
- ER 所有 icon 需求改走勾哥本机的 gemini 生图工具箱(`F:\AI\Claude\ER\er_icon_cli.py`,工具本身不在本仓):先入队攒批,一张网格出 9~12 件,程序抠框切图、自动 QA,对照板在 Claude 窗口给勾哥点选,点过的才入 Unity。
- skill 写死了这几条:队列只收勾哥原话要的;默认参考 v4 母版样张;每批 1K 约 $0.067,已授权按批出;同件两轮不对就停;一物多图由勾哥选;装备/枪械/glyph/buff 还在 GUI,CLI 没接。

### v0.63.0 — 2026-10-15 会话按主要目标命名
- 会话标题从固定的"🗡️ 翼德已就位 · 日期"改成"<目标名>_🗡️ 翼德已就位 · 日期",底标和日期原样保留。新增 scripts/session-title.js。
- 首句 UserPromptSubmit 先从 prompt 粗取一个名字(去掉"我想要/帮我"这类口头前缀,截到第一个标点,最多 12 字),同时提醒模型按主要目标起 2-8 字正式名,跑 `session-title.js set --session <sid> "名字"`。Claude Code 只在 SessionStart / UserPromptSubmit 认 sessionTitle,所以模型起的名在下一句生效。
- 底标在会话第一次 SessionStart 时记下,resume / compact 再触发 SessionStart 不再把标题打回当天的"已就位",目标名也带回来。状态落 ~/.yide-local/session-titles.json(本机私有,留最近 200 个会话)。Codex 不认 sessionTitle,照旧跳过。

### v0.62.0 — 2026-10-15 Codex 两道闸 + 推理强度 high + UI skill 合并瘦身
- 勾哥反馈 Codex"开发时不尊重既有逻辑""常不查证、拿旧信息作答"。根因之一:Codex 10 月全部会话跑在 low 推理强度;勾哥拍板改 high,install-codex.js 同步写入。
- 改写闸(PreToolUse,仅 Codex):一个 apply_patch 删改 ≥60 行既有代码(Delete File 按原文件行数),而本回合用户话里没有重构/重写/替换/换成/精简/删等意思 → 拦下，要求先读懂现有实现、能增量改就增量改、要推倒先说明并等同意。实测拦住"整文件推倒",放行小改和明说的整体替换。
- 查证闸(Stop,仅 Codex 交互会话):本回合零工具调用却给了 ≥200 字的答复 → 拦一次，要它回真源核对项目事实并标出处/未核实。codex exec 派单和子 agent 不管;用户说"不用查/随便聊"豁免。
- Codex 版诚实度闸门:读 rollout,改了代码 + 声称完成 + 本回合没跑编译/测试/引擎验证 → 拦。
- 新 scripts/codex-turn.js:解析 Codex rollout 的本回合用户原话、工具调用和会话来源(exec / vscode / 子 agent)。
- Codex 个人 skill er-ui-refine 删除(与 ui-visual-rework 重复，且字号、START 字体、canvas match 三处已被工程规则推翻);仅剩的项目约定和 09-04 宽度实测并入 ui-visual-rework/references,按"只留事实"瘦身。

### v0.61.0 — 2026-10-15 翼德装进 Codex,与 Claude Code 共用记忆
- 一键装:`node scripts/install-codex.js [--trust <项目目录>]`。注册本仓为 Codex 本地 marketplace(guji-tools)并装 yide;config.toml 加 `project_doc_fallback_filenames = ["CLAUDE.md"]`(Codex 读 CLAUDE.md,与 Claude Code 共用项目说明)、writable_roots 补大脑 / ~/.yide-local / Claude 项目记忆;写后让 Codex 自解析一遍,坏了自动还原。装完要在 Codex 里 /hooks 逐条 trust。
- 新 scripts/memory-bridge.js(只挂 Codex SessionStart):按 cwd 找 Claude Code 的项目记忆,把 MEMORY.md 索引 + 写回规则 + 宿主差异注入 Codex;Codex 学到的东西写回同一目录,不另存。
- hooks.codex.json 重写:命令改 `node -e` 读 PLUGIN_ROOT,不依赖 shell 展开;显式设 YIDE_HOST=codex;注入不截断(additionalContextLimit 0);补 Stop 闸。插件清单带上 skills。
- Codex 协议差异三处修复(均实测):简报带 Claude 专有的 sessionTitle 会让 Codex 判整个 hook 失败;PreToolUse 裸 allow 在 Codex 判失败,改为静默 defer;apply_patch 当作 Write/Edit 匹配红线,file_path 取补丁内全部文件(此前第三方包红线在 Codex 下拦不住)。
- scope.js check 在 Codex Windows 沙箱里起不了子进程(cmd/powershell 都 EPERM):条目不判 fail,保持原状并提示"自己跑 verify 再 attest"。
- Stop 闸读 Codex 的 last_assistant_message;Codex 下诚实度闸门③不触发(读不懂 rollout 的工具调用,只会漏拦不会误拦)。

### v0.60.1 — 2026-10-13 ui-visual-rework 加「逐屏优化实战套路」
- 从礼包弹窗 + 选弹药两屏实战沉淀:先实读现状、方向定后只改真 prefab 用 Play 截图迭代;kit 现成件清单(Popup09 壳 / 黄按钮 / 倒计时套件 / 角标 / 分隔 / 焦点框);物品格用背包同款通用件;每功能主题色进配置;Saira 字号下限指向工程 CLAUDE.md;红点语义;九条踩实的坑。
- description 加触发词"逐屏优化 / 优化这个 screen / 更有商业化成品感"。

### v0.60.0 — 2026-10-12 全面清理:翼德只放事实、放权、高代价禁令和带脚本的流程
- 原则换了:翼德不再是"要乖"的训话集。发货红线从 4 条砍到 2 条(可逆性划线、不编造),"别加屎山 / 修根因"交还模型原生;charter 从"先调研 / 先写快照测试 / 先说计划"改成"prompt 是意图不是规格、approach 自选、拍板不再问、做完才算完"。
- 红线 1 改为按可逆性划线:能 git 回退的直接做,只有 push / 改历史 / 删资产 / 动线上 / 部署 / 花钱 / 缩范围才先问。
- 删 4 个随星球战役退役的 skill:arena-boss-content、arena-minion-content、campaign-map-build、planet-dressing;gaoguang-3d / tripo-blender-stylize 里的交叉引用改成文字。
- ui-placement 加「手摆接线套路」节(从 ER charter 迁来)和分工提醒;ui-visual-rework 加分工提醒;playmode-verify-iterate 改为 Unity CLI 首选、Coplay 备用。
- qa 动作的行为快照测试改为可选(只在点名或改强一致核心时做);record 分流表措辞对齐新原则。
- Stop 诚实度闸门只盯代码与引擎资产,改 .md / .json / .html 等文档不再触发;PreToolUse 规则新增 `fields` 限定(只匹配 file_path 等指定键),不再对文件内容误拦。
- README 补 polish 行、charter 行;战绩段压缩。

### v0.59.0 — 2026-10-12 ER 画风改为对标 mo.co 游戏内画面的质量和质感
- 总纲是 vault `01 - 星际拓荒重构/013 美术/ER美术规范.md`:只定水准和验收,不定做法;七条结果红线(3D 世界看不到黑描边、阴影不灰黑、学质感不抄细节、镜头俯角不动、图标保持现有画风、蓝色不满屏、UI 不 busy 不圆润)。
- `gaoguang-3d` / `tripo-blender-stylize` / `planet-dressing` 去掉 Archero、Brawl Stars 低多边形、硬刻面、engineer.mat 描边 20 的旧口径,原有做法保留但标成"一种验证过的做法";`vfx-production`、`ui-visual-rework`、`ui-placement`、`arena-*` 加目标水准指向总纲;`ui-visual-rework` 明写成品级=层级清楚、安静利落,不是更花更圆。
- 专家模板 art-director 加 ER 画风段,executor 第 8 条改为"3D 世界里看不到黑描边"。

### v0.58.4 — 2026-10-06 polish 建模口径改口:3D 建模优先 Opus 5.5(executor·opus)在 Blender 里建,不再派 sol / astra 建模;astra 只留 2D 出图。

### v0.58.3 — 2026-10-05 polish 坑清单 +3:同 URL navigate 不重载(旧嵌图循环继续跑抢选区)、勾哥在 Play 时执行者只等不 stop、后台 push 被 killed 先 ls-remote 比 hash。

### v0.58.2 — 2026-10-05 polish §7.3 音效改成「零版权问题是唯一硬规则,做法不僵化」:列可选路(Coplay 生成/模型音频能力/已购包/程序化/BGM 先问风格),勾哥在探索更好的生成法,新路记回本节。

### v0.58.1 — 2026-10-05 polish 补齐美术/建模/音效通道
- §7 拆成 2D 出图(codex `gpt-6-astra` 主通道 + ChatGPT 网页备选 + 贴图/decal prompt 配方)、3D 建模(sol 跑 Blender→渲染对比图→主脑按竞品标尺打回 2–4 轮,关键件换 astra)、音效(generate_sfx→已购包→程序化合成,事件表+响度+循环音做点缀,听感留给勾哥);分工表加三行;坑清单加看门狗/dev 号真消费/astra 额度;先例链接三个工地与美术路线记忆。

### v0.58.0 — 2026-10-05 新动作 polish(翼德 打磨 / polish):把一屏推到成品级的闭环工作法
- 蒸馏自 ER 简报页三批打磨(14 topic、13 次提交,勾哥评价"效果非常好"):**讨论 → 多路竞品调研(每 topic 一路 opus,输出 block JSON)→ 写进勾哥的 Google Sheet(现状图+对照图+冗余 action+建议/拍板列)→ 弹窗只问真岔路 → 方案(opus 只读+只写一个方案文件)→ 分片施工(executor·opus 一片一棒串行占编辑器,一回合到底)→ 主脑亲眼看截图验收 → 显式路径 commit → 批末对抗评审 → 回填知识库/记忆/表格/Planyway**。
- 明写**分工与模型表**(主脑只做判断;侦察 Explore·opus;调研/方案/评审 general-purpose·opus;施工 executor·opus;追加修走 SendMessage 回同一执行者)、表格管线(`templates/polish/gen_sheet.py` 一份 JSON 同时出表与知识库、`sheet_helpers.js` 合成 paste/嵌图/行高/任务标记)、出图通道(Coplay 401 时走 ChatGPT 网页版 + `matte-icon-slicer` + 连通域清理)、成品 checklist(2D/3D/动效/**声音**——上次漏做,列为必做)、九条付过学费的坑(Play 中改脚本、超时并发贴错位、浮动图残留、Plan 代理写不了文件、共享树显式路径提交…)。
- 模板:`templates/polish/{workorder_template.md, research_prompt_template.md, play_route_template.md, contact.py}`。

### v0.57.0 — 2026-07-25 精简:砍掉模型原生已覆盖的那半层 harness
- **背景**:翼德的约束层是三年前(按 AI 迭代速度算)那种"模型什么都不会,全靠外面兜"的假设堆起来的。现在 Opus 5 的 system prompt 原生覆盖了"贴合周围风格 / 用最简方案 / 只做被要求的事 / 不编 API / 先查证再下结论",这些还留在常驻注入里就是纯重复。**判据:一条规则如果换成任何一个通用 AI 助手都该遵守,它就该删;只有这台机器 / 这个项目 / 这个人才成立的,才留。**
- **① 常驻注入去重(4592 → 3437 tokens,-25%)**:发货默认红线 6→4 条(合并"加屎山 / 过度工程 / 加没要求的东西"三条为一,原文逐条对应现代模型的 delivering-work 对齐);charter 5→4 条(删"宁问勿错"——它和用户自己后加的"低风险可逆直接做完"互相打架,原生也倾向少问);用户层 charter-extra 删"结论先行"(已由 output style 覆盖,那才是真正改 system prompt 的层)、"低风险直接做""大任务不中途请示"(原生覆盖);ER 专属删两顶帽子的说理段和"别和红线打架"的自辩段,只留判据、交易/PvP 技术契约、Play Mode 收尾、MCP SAVE。
- **② 教训自动浮现退役**:`lessons/` 靠 PostToolUse 按 scope glob 浮现的机制实测几乎从不命中(L-0012 自己记着"11 条从未触发过";活跃 3 条里 2 条带 glob),为它维持 `lessons.js` + 编译索引 + `build-index.js` + 注入计数不划算。删 `scripts/lessons.js`、`scripts/build-index.js`,`globToRe` 迁进 `lib.js`(把关器的 suppressed 规则还在用);PostToolUse 只剩 lint;SessionStart 不再报教训数。
  - **知识不丢**:L-0013(LayoutGroup 压缩致"叠字" + `ForceRebuildLayoutImmediate` 对无 ILayoutController 的 root 是 no-op + 动态 grid 要 ScrollRect 配方)迁进 `skills/ui-placement`;L-0014(服务端零信任 / 交易幂等 / PvP 防重放 checklist)迁进 `skills/cloud-code-deploy` 新增"第一步半";L-0012 内化进 record 动作。三条归档。
  - **`record` 动作重写成分流**:先判"下次这条该在什么时刻出现在上下文里",按答案落进 hard-rules / charter-extra / 项目 CLAUDE.md / skill / hook-rules,五层都不属于才进 `lessons/` 当档案(那层没有任何自动加载机制,明写在文件里)。
- **③ 与原生能力消歧义**:`actions/review.md` 头部标明 `/code-review` 已覆盖大部分,本动作只留"指定 base / 分批评审 / 评审员调 MCP 真跑"三种情况;`actions/plan.md` 标明只想要计划就用原生 plan mode,本动作是"造"不是"计划";根 `SKILL.md` 的 description 从 ~700 字压到 ~200(它吃全局 slash-command description 预算)。
- **没砍的(社区在砍、但对翼德不成立)**:Stop 三闸门与 honesty lint 不是"外挂安全过滤",它们检测的是**模型自评不了**的东西(把没验证的说成已验证);PreToolUse 也不是审批门控,它做的是**自动放行只读操作**、本来就在减审批。这两层留着。
- 测试 75 过 / 0 败。

### v0.56.0 — 2026-07-25 scope 契约:治"任务不做完就收工"(覆盖度闸门)
- **背景**:留尾巴是两个正交病根混在一起 —— **覆盖度**(该做的没做完)和**诚实度**(没做完却说做完)。v0.54.0 的 Stop 审计只治后者,而且只治了一半:它扫验证证据是扫**全会话** transcript,会话早期跑过一次 Play,后面每回合都白嫖那次证据放行;`CLAIM_RE` 又只匹配强完成声明,而留尾最典型的措辞是"A 和 B 改好了,C 要不要继续"——不含声明、态度还很坦诚,一律放行。根因在训练层(Anthropic reward tampering 研究里模型会改 checklist 让未完成看起来完成),所以 TodoWrite 的勾选状态本身不可信,治法只能是把 checklist 移到进程外。
- **① `scope.js` 新建**:scope 契约 = **条目由 AI 登记(此时没有完成压力),状态由验收命令的退出码写**。状态机 open/pass/fail/attested/waived;`pass` 只能由 `check` 跑出退出码 0 得到;没命令可跑的走 `attest --evidence`(强制留具体证据串,空话拒绝);真不做了走 `waive --reason`。落 `~/.yide-local`(会话级易变状态,不进同步盘)。
- **② `stop-audit.js` 扩成三闸门**:**覆盖度**(登记过 scope 且有 open/fail → block 并列出未完成项,`stop_hook_active` 续跑时**仍拦**,否则一次 block 后闸门失效)、**留尾**(没登记 scope 但收尾把"要不要继续"甩回勾哥 → block;走 `AskUserQuestion`/`ExitPlanMode` 的正当拍板豁免)、**诚实度**(验证证据扫描收窄到**本回合**,且加"本回合改过文件"前置,纯讨论回合不误伤)。
- **③ 防死循环**:Claude Code 对 Stop hook 有连续 8 次 block 的硬上限,撞满是最糟形态。按 session 计数,连续 3 次后放行(最后一次 block 的 reason 预告"下次放行,如实报告卡在哪");两次之间未完成签名没变(空转)则提前退化;闸门全过清零。
- **④ SessionStart 注入**:多步任务开工前登记 scope 的规矩 + 本会话真实 `session_id`(session-start.js 原本不读 stdin,拿不到 sid,模型登记的槽会和闸门读的槽对不上 → 一并修掉)。
- 测试 63→75 全绿(新增 11.1–11.12 覆盖 scope 状态机、三闸门、空转退化、CLI 端到端)。

### v0.55.0 — 2026-07-07 UI 真源 prefab 化制度接入三 UI skill + mockup sidecar
- **背景**:2026-07-07 勾哥拍板「UI 真源 prefab 化 + 模型 refine 赋能」总纲 + Visual Refine 契约(存档 ER 仓 `Claude Feature Docs/UI Architecture Refactor/` + `UI Visual Design/`)。把新制度外科手术式增补进 UI 相关 skill,不重写、不破既有内容。
- **① `ui-placement`**:新增「真源模型 + 交互底线(2026-07-07)」节 —— UI 真源=prefab 目标态、过渡期双轨(已 prefab 化屏直接改 prefab / builder 退役禁重跑;未迁移旧屏仍改 builder+重跑)、判轨方法(总纲 M3 进度 + 菜单 "(retired)" 前缀)、新面板一律 prefab 禁场景内联;交互底线(SafeArea 必须 / 每 UI 必有关闭·后退按钮接 Android 返回键栈 / 新面板注册 AppNavigator 路由);universal 件注册表指针改指 repo `Universal_Widgets_Registry.md`(不再指 Claude memory)。
- **② `ui-visual-rework`**:新增「Refine 工单六步」(契约 §8:声明范式→F8 截基线→token 改→体检→对比 golden→真流程 Play)为缺省流程 + 范式库引用义务(开工必声明套 `Pattern_Catalog/` 哪条,禁 freestyle,refine 完出处留痕);新增「视觉/交互契约要点」(文字默认白+描边·黑字=缺陷、颜色=功能+重要度层次、title 禁 banner 条、popup 壳标准化、主动修破损、动效基准=排行榜/Friends、state vs variant 判据);字体口径就地修正为二分制(Title=CookieRun / 其余=Cairo,取代旧「全场 CookieRun」)。
- **③ `ui-design-match`**(ER 仓项目本地 skill,非本插件托管——见下欠账):新增「Mockup spec sidecar + 实施解读门」节(无 sidecar 不得作实施依据 / 开工前交实施解读勾哥批准 / parity 流水线消费 sidecar / 交互契约纳入验收);universal 件注册表三处指针改指 repo `Universal_Widgets_Registry.md`。
- **④ `mockup` action**:生成 mockup 时 `yd-region` 埋 `data-*`(区域/功能/交互目标/复用件/范式)+ 同步产出同名 spec sidecar(§1B),无 sidecar 不交付;既有 UI 设计规范文档引用与纯净成品图风格不动。
- 测试 63 全绿;`lint-skill-refs` / `validate-skills` 通过。**欠账**:`ui-design-match` 不在本插件仓(活在 Extraction 仓 `.claude/skills/`,非 `yide:` 命名空间),该文件改动落在 ER 仓工作区、未随本插件 commit。

### v0.54.0 — 2026-07-06 反 AI 撒谎三件套(诚实性机制化)
- **背景**:Opus 执行时假装接通服务端、写欺骗性注释、catch 吞错伪装成功;prompt 红线拦不住训练出的完成压力,把验收信道从"模型自述"切到"运行时证据"。
- **① executor 证据契约**:交付固定四段 + 诚实契约(UNVERIFIED/BLOCKED 是合格出口,伪造成功是最高违规),模板+大脑副本同步。
- **② honesty lint**(PostToolUse):`honesty-fake-comment` + `honesty-swallowed-catch` 两条欺骗指纹规则,`always:true` 不受 expertLevel 过滤,test/mock/CoplayTemp 跳过。
- **③ Stop/SubagentStop 收尾审计**(`stop-audit.js` 新建):完成声明 + 通篇零验证工具调用 → block 一次质询;`(?<!un)verified` 放过合规 UNVERIFIED 标注,`stop_hook_active` 防死循环。
- 测试 50→63 全绿。配套(Extraction 仓):CloudCodeManager 静默失败/假成功路径全量补日志,`[FALLBACK]` 前缀一 grep 现形。

### v0.46.0–v0.49.0 — 2026-07-02 全系统 audit 修复(5 Phase)
- **v0.46.0 安全**:PreToolUse 自动放行层堵 4 处绕过 —— 命令切分补 `\r?\n`(多行命令第二行不再漏检)、`find -delete`/`-exec`+`sort -o` 等写形态回落审批、`git config/branch/tag/remote/reflog` 仅纯查询放行(`git branch <名>` 撞红线⑧,回落)、hooks.json 加 `PowerShell`(走 deny 层)、MCP allow 改按 `_` 分词整词匹配(`get` 不再误命中 `forget`/`budget`)。先写回归用例证明当前绕得过再修。
- **v0.47.0 多机健壮性**:会话级易变状态(session-health/greet/lint-seen/prompt-suggest-log)迁本机 `~/.yide-local`,不进同步盘(治 Drive lost update / conflicted copy);store 全改原子写;SessionStart **大脑完整性哨兵**(缺 INDEX.md/identity → 报警"指针多写一层",绝不当正常大脑/不 onboarding)+ 离线兜底 + 顶层 catch 降级简报 + timeout 15s;新增 `conflict-scan.js` + consolidate 冲突副本巡检。
- **v0.48.0 更新闭环 + 注入瘦身**:版本变化时 SessionStart 跑 `migrate --apply`(不再只打版本戳→快照冻结),安全部分立即落地、有冲突/缺红线则不打戳并引导"翼德 update"裁决;migrate 加 removed 清理清单(废弃 `core/charter.md`、digest 残留、已迁的共享 .meta);`audit-injection --real` 真实称重 + 修模板基线被完整性哨兵误判的回归;resolve charter-extra 软上限。live 大脑 charter-extra 拆分 ER 专属→ `charter-extra-er.md`(只在 ER 会话注入)。
- **v0.49.0 skills/文档 + 新功能**:15 个 skill description 瘦身 ≤500(触发词全保);修 ui-visual-rework 基准矛盾 + 临时脚本落点口径统一;文档漂移全修(动作数、结构图、changelog 拆出本文件、验证状态);新增 `翼德 体检`(doctor)、Unity SmartMerge 集成、`guid-find.js`、qa perf triage 节、lint-skill-refs。

### v0.38.0 — mockup action 术语解耦:art bible → 真源实名
- **背景**:「art bible」一词被重载——既指已删的云盘通用 zip(`supercasual_artbible.zip`),又被 `mockup` action / ER 线稿 prompt 拿来指**项目真源** `UI_Visual_Design_Guidelines.md`,含混。
- **改**:`actions/mockup.md` 5 处「art bible」全部改成「UI 设计规范文档」并点名真源;语义不变(仍是 kit 二手提炼、冲突以 kit 实物为准)。本地 ER 线稿 prompt 与项目记忆同步解耦(记忆库改动不在本仓)。kit 实物仍是数值绝对标准,文档仅作快速索引。

### v0.37.0 — ui-visual-rework 删 art bible 章节
- **删**:`ui-visual-rework` 的「Art bible(supercasual_artbible.zip)使用裁定」整段。那份云盘 zip 是通用 SuperCasual 规范、非项目真源(skill 自承净贡献 ~15%),真值早已由项目内 `UI_Visual_Design_Guidelines.md`(14 节,全部基于 RarityConfig.cs / UICurrencyItemWidget 等真实代码)+ kit prefab dump 接管;且原弃用项里那条 Canvas「改用 1440×2560」与 ui-placement 2026-06-14 RATIFIED 的 1080×2340 互相矛盾、已过时误导。
- **留**:把与 art bible 无关的真规则脱框架保留为新章节「交付前硬规则与自查」——6 条交付自查、`juice = art, not code`、`Core.UI.PressScale`、字体拍板 CookieRun;Canvas 参考顺手修正为正确的 1080×2340 / Match 0.487 并 cross-ref `UI_Placement_Rules.md`。

### v0.36.0 — 移除「翼德小报告」(digest)
- **删**:观察勾哥使用 → 统计汇总信号 → 发 Telegram 给作者的 digest 功能整体下线(`scripts/digest.js`、SessionStart async hook、开场一次性披露、`maker-telegram.json` 配置)。`signals.js` 保留(`session-health` 仍用)。**原因**:勾哥要求彻底抹除该功能。

### v0.30.0 — 翼德开始 ship 项目 skill(插件托管 + 自动分发)
- **背景**:此前 ER 的项目 skill(playmode-verify-iterate / ui-placement / ui-visual-rework / gaoguang-3d / cloud-code-deploy / feature-development / todo-to-planyway / unstuck-playbook + `server-service-pattern.md`)只活在 **Extraction 仓的 `.claude/skills/`**,跟着那个游戏仓走、别的项目用不到、也不随翼德同步。**它们其实是翼德的"项目层"能力**,该由翼德托管。
- **做法**:用 Claude Code 插件原生机制——`skills/<名>/SKILL.md` 自动发现、命名空间 `/yide:<名>`、user scope 安装 = **在勾哥所有项目自动可用**。无需任何复制/同步脚本,装了插件即得;`/plugin marketplace update guji-tools` + `/reload-plugins` 拉新。
- **迁移**:9 个 skill 全数迁入本仓 `skills/`,布局原样保留(`cloud-code-deploy` 的 `../server-service-pattern.md` 相对引用不破);playmode-verify-iterate 带上最新坑表(NUnit 走 CLI / save_scene 路径坑 / 编辑器活地盘——蒸自旧教训 L-0001/07/09)。
- **隔离**:skill 内容含 ER 专属(SuperCasual / UGS / Extraction 场景),但其 description 仅在对应语境触发,不会在别的项目误触;Extraction 本地副本待插件验证加载后再移除,避免空窗。

### v0.29.0 — `ui` 动作新增 §9「视效重做到成品级」通用方法论
- **来源**:ER 四单实战蒸馏(Battle Pass / Leaderboard / 签到日历 / 通用领奖弹窗,2026-06-12)。ER 本地有完整项目版 skill(`.claude/skills/ui-visual-rework/`,含 SuperCasual 专属配方),**原样保留、优先生效**;本节只收跨项目通用内核。
- **配方提取法**:kit preview 截图只选方向,数值来自 **dump 同名 demo prefab**(节点级 sprite/type/tint/rect/字号照抄);GUID 反查素材清单;像素采样定性 sprite(可染基底/描边框/能否 Sliced);kit 基准→项目参考分辨率等比换算。
- **视觉语言**:状态即 tint、层叠固定序(Bg→高光纹理→描边→Glow→图标→文字)、复用 kit 组件家族、"当前/可点"必须活。
- **动效骨架**:揭示三段式(光效 ramp→主体 punch→内容 stagger)+ 持续层(旋转光圈 Incremental loop / glow 脉冲 / 呼吸);SetUpdate(true) + tween 记账必 kill + 入场动画限量;光效层序与 dim 深度两条踩坑结论。
- **验证特技**:双帧对比证动画在动、同帧 Refresh+截图的 deferred-Destroy 残影鉴别、二分法锁幽灵元素、全分辨率裁块终检、端到端真点击。
- **项目隔离**:零项目写死值;开头声明"项目本地若有视效 skill 以它为准"(ER 即如此)。

### v0.28.0 — playtest 跨项目隔离护栏(与 ER 文件存储区分清楚)
- **背景**:`playtest` 本就按当前项目工作(处理脚本读当前项目 `QA/playtest`、Unity 默认写工程内 `QA/playtest`),非 ER 项目**代码上直接能跑、零改动**。唯一会串的点:Unity EditorPrefs `Yide.Playtest.SessionRoot` 是**全机全局键**,某项目(如 ER)指到共享目录(Google Drive)后,所有项目按 F8 都会写进同一处、混在一起。
- **加护栏(不碰 ER 现有路径)**:① `PlaytestMarker.cs` 每条 marker 落盘时多记一个「来源项目」(工程文件夹名,`ProjectId()`);② `playtest.js` 处理时若发现一场**混入多个来源项目**→ 醒目告警 + 给修复路径(非 ER 项目把 SessionRoot 留空走工程内隔离),单项目则显示来源。纯增量字段 + 一条校验,**ER 旧流程零变化**。
- **文档**:`playtest.md` 加「跨项目隔离(与 ER 区分清楚)」段;`SETUP.md` 在转写设置处标明 SessionRoot 全局键行为 + 多项目标准动作(留空或各指独立目录,别共用)。
- **测试**:回归 + 新增护栏用例(Unity 写来源项目字段 / 混项目告警 / 单项目显示来源)。

### v0.27.0 — `figma` 动作(从 Figma 逐变体落地 uGUI,专供非 ER 共享仓)
- **加**:`figma` 动作(变体 / Figma落地 / 照Figma摆)。面向**商业共享仓、UI 在 Figma 交付、只挂官方 Figma remote MCP** 的项目。核心是绕开官方 MCP 对 Component Set 的**三个静默 bug**(丢嵌套子节点/Code Connect、静默返回默认变体、嵌套变体不冒泡):**逐 variant 节点单独 `get_design_context`+`get_screenshot`,绝不对 Component Set 取一次就用**。
- **只产两类东西**:① 变体→数值对照表(颜色/字号/间距/sprite/文本/显隐,落 `<项目>/QA/`,数字照抄不估);② 状态切换 C#(枚举 + 每状态切 sprite/颜色/文本/SetActive)。**prefab/anchor 由人摆、走 PR**——一个 prefab+状态枚举,不堆 N 个难 merge 的 prefab。
- **逐状态视觉核对为强制项**:每状态 Unity 截图对 Figma 变体截图比,Claude 不许声称「都对了」(防那个静默默认变体 bug)。
- **项目隔离(关键)**:与 `ui` 触发词**零重叠**且 action 开头有「项目适配门」——`ui`=接 Coplay/Unity 写 MCP、引擎里直接摆(如 **ER**,本次零改动);`figma`=只挂 Figma 读 MCP、不碰引擎只产代码。ER 喊「摆UI/对齐」永远走 `ui.md`。注:`figma` 已独立成 `skills/figma-ugui-bridge`,不再是 action。
- **边界**:硬约束「不写 `.unity`/`.prefab`、不挂写 Unity 的 MCP、不引社区 MCP(凭证泄露面)」;Code Connect 对 Unity/C# 非一等公民,此条属**官方文档推断、未在 Unity C# 项目实测**,先拿一个组件试通再铺开。

### v0.26.0 — `ui` 动作(跨项目摆 uGUI)+ 语音多轮打磨
- **加**:`ui` 动作(摆UI / 调界面 / 对齐)。在 Unity 里把 uGUI 摆对/对齐/重建的**通用执行纪律**——「截图自检循环 + 锚点纪律 + 事件接线」三件套。项目专属**一律探测、绝不写死**。**不信 Coplay capture**(对 Screen-Space canvas 是瞎的)→ 改用 `ScreenCapture.CaptureScreenshot` 出 PNG 自读。
- **加**:`storyboard` 动作扩写 + `templates/storyboard/draw-layer.html` 手绘批注层;`plan` 接一行,涉及运镜/空间编排时自动走分镜。
- **改 voice(4 轮)**:中英混说 / 开机静默自启 / 浮窗实时 interim 字幕 / 浮窗独立线程 + 焦点恢复 + `--selftest`。

### v0.25.0 — 语音喂 prompt(Rider 终端全局热键说话 → 自动键入 Claude Code 输入框)
- **加**:`voice` 动作 + `integrations/voice-prompt/`。光标停在输入框,按全局热键(默认 **Ctrl+F9**)说中文 → 复用 playtest 那套 `stt_google.py`(Chirp 3 流式)实时转写 → 停录后用 **Windows SendInput(KEYEVENTF_UNICODE)** 自动键入,默认不自动回车留审稿。面向 Windows;整链需真机端到端验。

### v0.24.0 — Playtest 冻帧标注反馈(Unity 内按 F8 → 翼德直通代码的问题清单)
- **加**:`playtest` 动作 + `integrations/playtest-capture/` + `PlaytestMarker.cs`(运行时)+ `PlaytestMarkerWindow.cs`(编辑器停靠窗口)。按 **F8** → 冻帧 + 截图 + 抓游戏内状态(命中 UI/物体层级路径 + 来源 Prefab + 场景/分辨率/FPS)+ 录音;"翼德 playtest" → 转写 + 合并打字 + 读截图 → 出带定位问题清单。**标注面板独立编辑器窗,绝不遮挡游戏**。`#if UNITY_EDITOR||DEVELOPMENT_BUILD` 包住不进正式包。

### v0.23.0 — 项目文档管理(Confluence → 项目根 CLAUDE.md,自动耦合开发)
- **加**:`docs` 动作——Confluence 文档:首次一键导出(免 token)→ 蒸成精简层写进项目根 `CLAUDE.md`(Claude Code 每次会话自动读)→ API token 增量保鲜 → 7 天懒同步。三层:源(Confluence)/ 镜像(`~/.yide/.cache/confluence/`,不进 git)/ 精简层(仓库 `CLAUDE.md`,进 git)。**注**:自动加载的是 `CLAUDE.md` 不是 `AGENTS.md`。

### v0.22.0 — QA 报告可交互手感表 + 联合优化回流
- **加**:`feel-form.html`——手感项做成可交互(👍/👎/🤔 + 一句 → 一键复制粘回);翼德拿到反馈 → art-director(数值)+ ui-ux(设计)联合建议、PM challenge → 最佳方案供勾哥定夺。

### v0.21.0 — 安卓真机 QA(EvidenceCapture + adb + SOP,无 AltTester)
- **加**:先自动测到全绿才惊动勾哥、真机实测可选;`EvidenceCapture.cs` 异常自动存 截图+log+机型 → `adb pull` 拉回 → 按 BUG-SOP 出报告;只读 adb 进自动放行白名单。明确不做 AltTester。

### v0.20.0 — 分层架构 + 真·静默更新(发货层 / 用户层 / 读取时合并)
- **加**:`resolve.js`——发货默认读自插件、用户层只放勾哥的、"读取时"按 manifest 合并;更新插件 → 新默认现读现合自动生效,`~/.yide` 零改动。旧大脑混合 `hard-rules.md` 按 (防XXX) tag 去重不拆;`redline-suppress.json` 可禁用某默认。

### v0.19.x — 闭环造鸭(几句话 → 可玩切片)
- `plan`(闭环造鸭)从"起草计划"进化成端到端闭环:对齐 → 造 → 验 → 交付。producer 视角 8 条加固(验收分三层/接口盘点/垂直切片/隔离开发/智能默认/可调参数/prefab 借皮/循环护栏);开造前检查点 + 一键回滚;验证按层分工、玩法以 PlayMode 为真值。

### v0.18.x — UI 线稿确认 + 资深角色镜头
- 做界面功能先出 HTML 低保真线稿确认布局(点选组件→弹框→自动保存);4 个开箱角色镜头 `architect`/`ui-ux`/`art-director`/`pm`,`use architect` 召唤或 `翼德 会诊`;项目档案加「UI/UX 设计预设」+ 确认线稿文件夹。

### v0.17.0 — 架构整顿(测试/称重/收口/去重/版本提醒)
- `test/run.js` + `npm test` 首套提交进仓库的自检;`audit-injection.js` + `npm run audit` 开场注入称重器;`store.js` 统一 `.meta` 状态访问;`signals.js` 共享纠正信号正则;SessionStart 版本落后提醒。

### v0.16.0 — 治"爱 hack fix" + 长对话自救
- 改 bug 规矩进 charter + 默认红线「防 hackfix」;`session-health.js` 会话健康度自救(同问题纠正 ≥3 次/会话过长 → 一次性温和提醒重开,承诺不丢);`qa` 加行为快照测试;`unity.md` 加 DOTween + UGUI 常见坑。

### v0.15.0 — 去 approval + 工作准则 charter + 对抗式评审
- `PreToolUse` 自动放行只读/导航安全操作(deny 永远优先);`core/charter.md` 工作准则(能求证别猜/宁问勿错/先调研/架构总监视角);`翼德 评审` 派新上下文 subagent 只看 diff 挑正确性/耦合。

### v0.14.0 — 新设备自动认大脑 + 能力边界
- 新设备 onboard 自动从同步盘认领已有大脑并重建本机指针;README 加能力边界章节。

### v0.10.0–v0.13.x — prompt 库 / 触发中英 / 专家模式雏形
- 零策展 prompt 库(达标自动静默存 + UserPromptSubmit 自动召回);触发覆盖中英文;把关分档 expertLevel(默认只报非显而易见)、只看本次改动行、行内 `// yide-ok:` 豁免。

### v0.5.0–v0.9.0 — 蒸馏同事 / 命名专家 / 个人项目游戏化
- 蒸馏公司代码成个人可移植知识(IP 护栏);命名专家(`use maxim`);个人放松项目轻量游戏化(连斩/打卡/称号/张飞人格彩蛋,可调可关)。

### v0.1.0–v0.4.0 — 上下文中枢初版 → 单命令 + Unity 把关 + Windows 化
- 大脑骨架(core/lessons/style/projects)+ SessionStart 注入 + PreToolUse 硬拦截;5 个命令合并为单一 `<动作>`;Unity 静态 lint + 项目档案探测;hook 改 exec 形式、Node 重写去 jq 依赖、更名"翼德"。

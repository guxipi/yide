---
name: playmode-verify-iterate
description: 进 Unity Play 真实操作验证改动,一次测全、一波改完、两轮落地;玩法 / UI / 数据 / 服务端改动的验证步骤。触发:测一下、进 play 测、验证这个改动、跑起来看看、自己测到满意。
---

# Play Mode Verify & Iterate (Extraction · Unity CLI 主路)

CC 自己进 Play Mode 真测:一次测全、问题记下,一波改完,再复测修过的,两轮收完。这是头号铁律("改完先自己测到通过再交")的执行手册。

> 信条:**截图会骗人,state dump 是权威;不是截一张图就算测了,是真点击走完整链路;一次测全、一波改完,两轮收完。**

---

## 测多少:按改动定,一件事只验一次

| 改了什么 | 测什么 |
|---|---|
| 文档、注释、纯工具 | 不进 Play |
| 一处小修、一屏的小改 | 走到那一屏,测改的那条和它直接连着的前后一步 |
| 新功能、改了玩家流程 | 列全这次的清单,照第三步两轮走 |
| 交易、经济、存档、异步 PvP、服务端 | 上面该测的照测,再加边界测试和落盘读回(`cloud-code-deploy`),这一类不减 |
| 勾哥说全面测、大功能整波做完、发版前 | 工程 skill `qa-testing` 的全套,只在这几种时候跑 |

- 测过的结论一直有效,到它覆盖的代码被改为止。别人测过、有原始证据的,看证据,不重跑。
- 写代码途中只跑相关的测试类(`--filter`);全量在合并好的树上跑一次,之后只加了测试的跑新加的那几条,只改了注释或文档的不跑。
- 长测试第一次就把完整输出存进日志,看哪条红从日志里查,不为看报错重跑。用后台任务跑,跑完会自动通知,不另写 `sleep` 循环去等。
- 上表该测的必须测,测不了的写明卡在哪;表外的没测,交付里写一句就行,不为了凑「都验过」补跑。

---

## 第〇步:进 Play 前

> **ER 进 Play 前要知道的几件事**:
> - `playModeStartScene` 的真持久层是 EditorPrefs 键 `PlayModeSceneSelector.StartScenePath.<dataPath>`,每次 domain reload 重新套用;pin / 还原都写这个键,还原值 = 开工时实读的原值(在 Boot 和 HomeScreen 之间来回变,从不是 Expedition)。测远征临时 pin `Expedition`。
> - Enter Play Mode Options 关了 domain reload 和 scene reload,静态量跨 Play 存活;测"第二次进 Play"类 bug 先想到这条。
> - 进 Play 拍图、实地验收先开无敌：等 `GameManager.HasPlayer` 为 true 立刻调 `DebugTools.GameDebugCommands.GodOn()`(就是控制台 `god`),回读 `Player.Health.IsInvulnerable` 为 true 再传送拍图，每拍完一处核一次玩家还在。测的就是战斗、受伤、死亡时不开。
> - 「进 Unity 看」一律在主工程 main 那台编辑器落地和验：主编辑器被占就按 `Tools/cargo_lock.sh` 排队等锁，不换去 w1 / w2 或别的 client;万一只能先在别处验，回话第一句说清 main 还是旧的、几点落进去。载具、门、盖这类会动的件，在游戏镜头下把整套动作跑一遍录帧发，静态摆放图只当附图。

> **通道**:**Unity 官方 CLI 是主路,Coplay MCP 只兜底**(Coplay dev MCP 已停更)。Pipeline 包 **0.9.0-exp.1 起命令全部分组命名,旧扁平名直接报错**(`editor_play`→`editor.playmode start`、`eval`→`script eval`、`console`→`console get`…;全表 `unity command --obsolete-command-names`)。多编辑器并存时**每条命令都带 `--project-path <工程路径>`**(包括 playmode、console、eval_file;cwd 不能当依据,不带时可能连到另一台编辑器且照样返回成功),写类操作前先 eval `return UnityEngine.Application.dataPath;` 确认连的是要动的那台;Pipeline 自有参数放 `--` 之后(`script eval` 的 `timeout` 是毫秒,会被 CLI 自己的 `--timeout` 秒吞掉);`--format json` 的输出末尾可能多一行 `<claude-code-hint …/>`,解析前 `grep -v claude-code-hint`。eval 走 Bash 不走 PowerShell,代码写成 `return <expr>;`,eval 里绝不同步等异步(会把编辑器锁死)。

**下面这些事 CLI 有明确优势,默认用 CLI**(按 Pipeline 0.9 / CLI 1.0.0-beta.14 验过;版本升级后命令名以 `unity command --query` 为准):

| 要做的事 | Unity CLI 写法 | 为什么必须用它(Coplay 做不到或做不好) |
|---|---|---|
| 找到并钉住编辑器 | `unity status --project-path <path>`;Play 后 `unity status --until-ready --project-path <path>` | 原生多编辑器钉选;`--until-ready` 代替手写轮询等域重载 |
| 进/出 Play | `unity command editor.playmode start` / `editor.playmode stop` / `editor.playmode pause` | Coplay `stop_game` 会说 "not playing",CLI 直接可靠 |
| 失焦不冻结 | 进 Play 前 `unity command editor set_auto_tick` + `unity command editor.playmode set_run_in_background`(退出后 `-- --enable false` 还原) | 项目级 Run In Background 覆盖且不进构建,比探针首行 `runInBackground=true` 干净 |
| 证明游戏真在跑 | `unity command job wait -- --condition '{"member":"UnityEngine.Time.frameCount","op":"changed"}' --timeout 10` | 服务端等帧数变化,截图冻帧骗不了它;同一命令可 `--on_met` 命中那一帧截图 |
| 截游戏画面(含 UI) | `unity command capture game_view -- --source screen --width 1080 --height 2340`(不带宽高出的是 1280×720 横向拉伸图;`--save_path` 会被当成 Assets 下的相对路径、在 Assets 里建目录和 .meta,存工程外或 ArtWork 时不带它,用 `--result-only` 取内联 base64 自己落盘;需内联缩略加 `--include_inline_image true --max_resolution 512`) | **含 Screen Space-Overlay UI**,Coplay capture 看不见屏幕空间 UI;`capture scene_view` 拍 Scene 视图 |
| 读 Console | `unity command console get -- --tail 50 --level error`;只要编译红/计数用 `console status`;流式看 `unity logs --console --follow --project-path <path>` | 带 cursor/level 过滤,不用 tail Editor.log;`console status` 给编译失败标志 |
| 跑 C# | 一行 `unity command script eval 'return …;'`;多行走文件 `script eval_file --file <path>`;批量建对象用 `script run --file <Assets 外的 .cs> --entry Type.Method`(内存编译,无域重载,`--dry_run true` 只编不跑);新加 .cs 后 eval 常看不到新类型(报 CS0234 / 找不到),改用 `MonoScript.GetClass()` 反射调;eval 里的输出路径填正斜杠绝对路径 | Roslyn 内存编译,不触发域重载;`script run` 就是 builder 模式 |
| 重编译 | `unity recompile`(失焦也能编;`--strict` 把 warning 当错) / `unity command recompile_status` 轮询;**返回非 0(如 `No Pipeline instance`)= 重编没发生**,之后查到的 `scriptCompilationFailed=false` 和单测都是旧 dll 的结果,一律当失败;跑测前先反射确认新加 / 改名的测试方法在程序集里;**返回 0 也可能没编**(改过的 .cs 没被导入):进 Play 前比 `Library/ScriptAssemblies/Assembly-CSharp.dll` 和 .cs 的修改时间或反射查新方法，不在就 eval `AssetDatabase.ImportAsset("<.cs>", ImportAssetOptions.ForceUpdate); CompilationPipeline.RequestScriptCompilation();` 再等 dll 更新 | 不用切窗口让编辑器拿焦点 |
| 跑 NUnit | 编辑器内 `unity command test run -- --mode playmode --filter <Fixture>`(长跑 `--async_tests true` + `test status`);无头 `unity test <project> --mode PlayMode --output r.xml`(退出码 8=有用例失败,其它非 0=没跑完) | Coplay 根本没有测试运行器 |
| 找对象/读写字段 | `gameobject find -- --name X --include_inactive true` → `component get_fields -- --target <handle> --component <Type>` / `component set_field` | 返回可复用 handle,不用每次反射 Find |
| 场景 | `scene open -- --path Assets/Scenes/Meta/HomeScreen.unity` / `scene save` / `scene list_open` / `scene get_hierarchy` | `scene save` 写回原路径,没有 Coplay `save_scene(scene_name)` 存错地方的坑 |
| 输入模拟 | `unity command simulate_pointer -- --x --y --action` / `simulate_key`(runtime 组);自写探针只有 `InputSystem.QueueStateEvent` 有效，往名叫 `Mouse` 的真设备上每帧打，不另加虚拟鼠标;`SetCursorPos` / `SendInput` 这类 OS 级注入进不了 game view | 真 Input System 事件 |
| 等条件 | `job wait`(短同步)/ `job wait -- --async true` + `job wait_status`;CLI 侧长命令 `unity command --detach …` + `unity job wait <id>` | 服务端等待不占 MCP 往返 |

Coplay 工具只在 CLI 没对应命令时用,且要先 `unity command --query <关键词>` 确认真没有。Coplay 独有且还在用的:`capture_scene_object` / `capture_ui_canvas`(可用 `script eval_file` 自己写 `RenderTexture` 截法替代)、`get_worst_cpu_frames` / `get_worst_gc_frames`、`generate_*` 生成类(项目不靠它,走 Tripo 网页 / sol / astra)。

**进 Play 前后固定序列**(Play 前先读 `unity command editor status`,`playMode` 已是 playing/paused = 这局是勾哥的,只读不动、不 stop):
```bash
P="--project-path <工程绝对路径>"   # 按本机实际路径填,如 F:/GitManagedUnityProjects/Extraction、C:/DuckGames/Extraction
unity status $P --format json | grep -v claude-code-hint
unity command $P editor status
unity command $P editor set_auto_tick
unity command $P editor.playmode set_run_in_background
unity command $P editor.playmode start
unity status $P --until-ready --format json | grep -v claude-code-hint
unity command $P job wait -- --condition '{"member":"UnityEngine.Time.frameCount","op":"changed"}' --timeout 10
# …驱动(script eval_file / script run)、capture game_view、console get…
unity command $P editor.playmode stop
unity command $P editor.playmode set_run_in_background -- --enable false
```

- 确认编译干净:`unity command console status`(compile-failure 标志)+ `unity recompile`,再 grep logs `error CS` 交叉验证(单一工具偶发说谎)。
- 若改了 editor builder:**先把 builder 的产物落进场景**(跑 builder → SaveScene),否则 Play 里看到的是旧场景。
- `unity command editor.playmode start` 启动,随后 `unity status --until-ready`。游戏有 boot/sign-in,**等 ~20s** 再操作(用 `sleep 20 && echo ok` 这种带条件的等待,纯 `sleep N` 会被拦)。
- 跑 NUnit 走上表「跑 NUnit」那行(`test list` 先看有哪些);`editor.playmode start` 只验运行时行为,**不等于跑测试套件**。

---

## 第一步:驱动的四条铁律

1. **失焦不冻结**:进 Play 前 `unity command editor set_auto_tick` + `editor.playmode set_run_in_background`(见上面固定序列);仍走 Coplay `execute_script` 的旧驱动脚本保留首行 `Application.runInBackground = true`。编辑器失焦后游戏冻结、`Time.time` 不走、截图拍到坏帧——用 `job wait` 等 `Time.frameCount` 变化证明真在跑。

2. **分步驱动,每步独立调用**。动画/异步是时序的:`切到目标 tab` → `sleep 2-4s` → `关掉挡路弹窗` → `操作` → `sleep` → `截图`,拆成多次 `script eval_file`(或 Coplay `execute_script`),不要塞进一个脚本一口气跑完。服务端往返要 `sleep 3-4s`,或直接 `job wait` 等目标字段。

3. **驱动走真实链路,不静态摆拍**。用 `button.onClick.Invoke()` 触发真实点击 → 服务端 → 回调 → 刷新,验证整条链路。涉及一次性状态(签到/首次)用 Debug 重置后重启 Play 验自动路径。

4. **导航/弹窗用项目 API**:切 tab 用 `UITabNavigationManager.SwitchToTab(i)`;关弹窗点弹窗自己的关闭键(别用 `UIPopupsManager.HideAll()`:它不走弹窗栈，之后礼包类弹窗 `UIOfferStyledPopup` 的 ✕ 会一直关不掉);关自定义面板走面板自己的 `ReturnToIdle()`/`Hide()`,别 `SetActive(false)` 硬关 UIPanel(状态卡死)。

---

## 第二步:state dump 是权威,截图只看视觉

**截图会骗人**:编辑器失焦那一帧 UI canvas 可能整层不渲染 → 拍出"只有 3D 没有 UI"的坏帧,真玩家看不到。**功能对不对,靠 dump 真值,不靠截图。**

写临时 editor 脚本(`Temp/yide_*.cs`)dump 关键状态到 logs:
```csharp
Debug.Log($"YIDE: mode={panel.CurrentMode} alpha={cg.alpha:F2} " +
          $"resultActive={resultGroup.activeSelf} text=\"{tmp.text}\" " +
          $"gold={data.Resources.StoredGold}");
```
判据是副作用的精确数值(如 `gold 1000→1256` 和结果文字对得上);截图哪怕当时飘到了别的 tab,dump 也不骗人。

**截图只用来判视觉质量**:对齐、配色、字体、瑕疵。全分辨率截图缩略图会骗人(暗色误判、细节糊),关键区域 PowerShell 裁原尺寸 Read 检查。两帧间隔 1-2s 对比证明动画在动。

---

## 第三步:两轮落地(一次测全、一波改完,不是发现一个改一个)

```
第一轮:进 Play → 把这个 goal 要的测试全部跑完,问题只记不修 → 停 Play → 整张问题清单一波改完 → 重编译 →(改了builder就)重跑builder → SaveScene
第二轮:进 Play → 逐条复测修过的 + 主流程从头走一遍 → 清单应该是空的,剩下的再修一次收掉
```
进 Play 之前先列全这次要测的清单(每条流程、每种状态、每个数),一次进去全跑完。发现问题记进清单(现象、复现步骤、state dump、猜的原因)接着往下测,**不为一个问题退出去改**:停 Play、重编译、再进图一趟要几分钟,发现一个改一个会把一个功能拖成十几轮。只有问题挡住了后面所有测试(进不了图、必崩)才提前退出,退出前把它挡不到的项先测完。再复杂的功能也按两轮收:能不能两轮收,取决于第一轮测得全不全、清单列得全不全、改得完不完整。
**多会话共用编辑器时,Play 锁跟着这一轮走,不跟着一条命令走**:拿到锁就在这一回合里把清单跑完,中间跨多条命令不放锁,每条命令开头核 owner 是自己、用 `Tools/cargo_lock.sh phase play verify <分钟>` 续 eta;跑完、退到能安全停的状态、stop Play、release,再结束回合。不要测一项放一次锁:放了就得重排,别的线一插进来,你下一项要等十几分钟,还要重新进图摆状态。回合结束时锁还在自己名下,Stop 钩子会拦。
**关键:停 Play 会切回 Boot 场景**(首场景)。重跑 builder/存场景前**必须先 `open_scene` 回目标场景**(如 HomeScreen),否则 builder 报 "X not found"、SaveScene 存错场景。

- 停 Play:`unity command editor.playmode stop`(Coplay `stop_game` 偶尔说 "not playing";兜底 eval `EditorApplication.isPlaying = false`),然后 `unity status --until-ready` 等域重载。
- `SaveScene` **Play 模式下会抛 "cannot be used during play mode"**,必须先停。
- 改了 builder C#:停 Play → `unity recompile` 等编译 → `unity command scene open -- --path <场景>` → 跑 builder(`script run` / `editor invoke_menu`)→ `scene save`。
- 写操作回读验证落盘:`grep` 场景文件确认新对象进去了。

清单里每条都要先定位根因再改,别盲改;定位不了的单列出来说明,不混在「已修」里。第二轮逐条复验修过的,再把主流程从头走一遍,看有没有带出新问题;第一轮过了、这一波没碰到的不重测。两轮后还剩的,查清根因一次修掉,只复测那几条,不再整张清单重跑。

> **收尾铁律:测完(无论通过还是这一回合先告一段落)立刻停 Play,别把 Editor 晾在 Play 状态。** 退出本身要 ~8s 重编译 + domain reload,留着它挂着 = 勾哥那头一直卡在 Play 里、下次操作还得先等它退。判定「这一轮自测做完」的最后一个动作**固定是停 Play**(写法同上),跟「MCP 改完必 SAVE」同级。只有「马上要进下一轮 fix→replay、停了又得重进」时才允许暂时留着——但回话给勾哥前必须已停。

---

## 第四步:实战反复踩的具体坑(直接照查)

| 现象 | 根因 / 修法 |
|---|---|
| 截图只有 3D 场景没 UI | 失焦坏帧伪影;`runInBackground=true` + 用 state dump 核实功能,别误判成 bug |
| 按钮全挤成 100×100 方块 | LayoutGroup 没开 `childControlWidth/Height` → force-expand 和 LayoutElement preferred 都不生效 |
| 元素被状态栏/刘海挡 | 顶部元素 y 往下让(资源条等),用 `Core.UI.SafeArea` |
| 文字出现 ☐ 豆腐块 | CookieRun 字体无该字形(如 em-dash `—`);换普通字符(`-`) |
| 界面显示原始 loc key 字符串 | StringTable 缺 key;builder 里 `SharedData.AddKey + enTable.AddEntry` 补,重跑 builder |
| 驱动脚本点不到按钮 | 重命名过的按钮(如 RaidButton→RaidExecuteButton);驱动按真实节点名找;`execute_script` 每次现编译会拾取改名 |
| 停 Play 后 builder 报 not found | 切回了 Boot 场景;先 `open_scene HomeScreen` |
| 面板按预设条件不弹 | 可能是设计门槛;先查设计文档和代码里的解锁条件,确认不是 by-design 再当 bug |
| 切 tab/MoveTo NRE | 场景对象在 Awake 前被外部调;lazy-resolve 缓存字段(别在 Awake 才初始化) |
| 上回合 spawn 的预览物/对象突然 `Find` 不到 | 编辑器是勾哥活地盘,active scene 可能被他中途切走;跨回合先 `list_game_objects_in_hierarchy`/确认 active scene,找不到就重 spawn;临时物 `__` 前缀、尽量"实例化→操作→销毁"一次脚本内闭环 |
| `execute_script` 突然报编译错 | 多半是勾哥 IDE 里 WIP 代码编译不过——**先看报错文件,来自他的活就不碰、只汇报**;验证降级为直接读资产 YAML(.anim 曲线 / .controller 的 `m_Motion` / .meta `externalObjects`),资产层证据同样硬 |
| Coplay 通道全超时:`get_unity_editor_state` 秒回,但 `execute_script`/`stop_game`/`get_unity_logs` 全 60s 超时,Unity 窗口仍 responding、CPU 三核满转 | **不是编译死锁,是每帧日志风暴**(实例:玩家旁金币 + PlayerData service 缺失,CoinPickup 每帧刷警告+提栈)。鉴别:绕开 MCP 直接 tail `%LOCALAPPDATA%\Unity\Editor\Editor.log`。**卡住时 `stop_game` 只发一次然后等**——超时期间发的会排队迟到生效,连发几发会莫名掐断后续几次 Play。预防:playtest 驱动 warp 后顺手 Destroy 玩家周围 `PickupBase` |
| `save_scene("Name")` 存出 `Assets/Name.unity` 垃圾文件、真场景没动 | 它把 `scene_name` 当相对 Assets 路径;改用 `EditorSceneManager.SaveScene(scene)`(无 path,写回 `scene.path` 原路径),流程 `OpenScene(canonicalPath,Single)`→改→`MarkSceneDirty`→`SaveScene`;改完 `Grep` 真 YAML 核实落地,**别只信工具返回串** |
| 截出来是横屏 / 尺寸不对 | 脚本切过 Game 视图尺寸;切完回读 `Screen.width/height` 是竖屏再拍,下标只取当前尺寸组,收工留在 1080×2340 |
| 量出来的卡顿一半是假的 | Play 中每跑一次 `script eval` / `capture game_view` / `console get`,编辑器那帧卡 100~800 ms,还被记成游戏自己的卡顿。量帧时间时开头打一条驱动，之后整段不碰编辑器，tail `Editor.log` 等结束标记读结果;量的那局和截图的那局分开跑;要找哪段代码卡用 `ProfilerDriver` 录完再逐帧导出 |
| 测试号在本机登不回 | `PlayerPrefs.DeleteAll` / `LocalDataCache.ClearAll` 会清掉本机所有 UGS profile 的匿名会话令牌,default 和 qa_* 号永久回不去。新代码按键删;Play 里跑换号、清缓存、新用户类作弊之前先 `reg export "HKCU\Software\Unity\UnityEditor\DuckGames\Extraction" <scratchpad>\prefs_backup.reg`,出事 `reg import` 还原 |

---

## 第五步:交付前终检清单(全过才喊"测好了")

- [ ] `unity command console status` 无编译失败 **且** grep logs `error CS` 为空(交叉验证)
- [ ] builder 重跑日志零 `Sprite not found` / `Property '...' not found`
- [ ] 端到端真点击走通完整 loop(进入→操作→服务端→结果→刷新),用 state dump 确认副作用数值正确
- [ ] 关键 UI 区域全分辨率裁块 Read,对齐/配色/字体/无瑕疵
- [ ] 场景已 SaveScene 且回读确认落盘
- [ ] 修过的逐条复测过,主流程走通;没测的和没修的写进交付
- [ ] **Play Mode 已停**(`unity command editor.playmode stop`),`set_run_in_background -- --enable false` 已还原,没把 Editor 晾在 Play 状态就回话

UI 专属的截图通道/几何数值核实细节见 `ui-placement`;视觉质量标准见 `ui-visual-rework`;服务端验证见 `cloud-code-deploy`。

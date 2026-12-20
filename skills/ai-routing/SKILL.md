---
name: ai-routing
description: 三家 AI(Claude、codex 的 sol / terra / Astra、Antigravity 的 Gemini)谁干什么、一个创意点叫几家、各家额度怎么省、额度紧了怎么降级、新接一家 CLI 怎么验。派单、开子会话、问第二意见、要创意之前读。触发 — 派给谁、用哪个模型、谁来做、分工、调度几家 AI、额度、用量、周额度快满、省 token、问 Astra 还是 Gemini、新接一个 CLI、Kimi。
---

# 三家 AI 的分工和额度

来由(2026-12-15 勾哥):「你来决定什么时候调用谁的 CLI」「以最高的速度还有最好的 cost efficiency……把 ER 完成」「你先把 gemini codex claude code 这 3 个调协好,codex 也可以调用 Astra。注意我这几个 AI 的套餐用量,antigravity 是免费套餐,codex 100 美金(但是 codex 最近 Astra 有 3 倍的周用量),claude 200 美金」。

这份 skill 只回答「这件活叫谁、叫几家、额度够不够」。每一家具体怎么调、单子怎么写,在各自的 skill 里:codex 看 `codex-executor`,Gemini 看 `gemini-blind-idea`,带一串子会话看 `lead-orchestration`。

## 1. 家底

| 家 | 套餐 | 额度窗口 | 实测每单消耗 |
|---|---|---|---|
| Claude Code | Ultra,200 美金 | 周额度(全模型一条、Fable 一条) | 12-15 周中读数:全模型已用 3%、Fable 4% |
| codex | prolite,100 美金 | 只有一条周额度,sol / terra / Astra 共用 | sol 0.06%、terra 0.03%、Astra medium 1.2%、Astra high 2.5% |
| Gemini(agy) | 免费档 | 周额度 | 一道创意题(high)2% 到 3%;追问会重读整段上下文,一次 5 万 token |

codex 那一列是 12-09 到 12-13 四百多单的平均。勾哥 12-15 说 Astra 最近有 3 倍周用量,那几天的读数里有没有算进这 3 倍、优惠到哪天,都不知道。

三家里 Claude 最宽,Gemini 最紧,codex 居中但出图只有它能做。所以默认把量大的活放 Claude,codex 留给它独有的活,Gemini 只用在要「没见过」的地方。

## 2. 谁干什么

哪个模型担哪个角色只写在这张表里。别的 skill 只按职能说(判断、调度、执行、挑错、侦察、出图),再指回这里,这样换人只改一处。现在的模型名和脚本默认值在第 8 节。

| 活 | 默认叫谁 |
|---|---|
| 定方向、判断、验收、和勾哥对话、写工单 | Fable 主会话(effort high),不外包 |
| 长任务的调度(开会话、盯锁、巡查、施工板) | 一个 Opus 会话,总控判断是长任务就自己开,不等勾哥提(`lead-orchestration` 第 0 节) |
| 成品交给勾哥之前挑一次错 | Astra(medium),只给勾哥原话和成品图(`lead-orchestration` 第 7c 节);codex 跑不了时换一个没参与过这件活的 Opus |
| 找解决方案的创意点 | Fable 自己出一份,Astra(medium)出一份对撞 |
| 要「没见过」的创意(新玩法、新模式、视觉方向),或勾哥嫌雷同 | 上一行之外再加 Gemini 盲问一份 |
| 地编里的空间、位置、visual 问题 | Astra |
| 进工程的代码:Unity C#、CloudCode 服务端 | Opus 会话(`start_session`,勾哥看得到),不派 sol |
| 其余执行:试玩稿、HTML 稿、Blender、进引擎 | Opus 会话;美术口径里点名给别家的件照那份 |
| 读大文档、扫代码做侦察、查资料 | sol(read-only),或 Claude 的 Explore 子 agent |
| 不进工程的一次性脚本、批量处理数据 | sol |
| 概念图、paint-over 上色 | sol;城市地面铺装(板缝、广场砖、路缘面、路面字形)例外,勾哥 12-03 点名 terra |
| 其余出图 | 按 vault `013 美术/AI记忆/现行口径_参考与工具分工.md`(terra、sol、gemini 工具箱各管一类);关键帧、UI 材质、VFX 贴图、decal、局内 sprite / HUD 件现在走 terra |
| 强一致核心(交易、经济、存档、服务端)的改动,合入前独立复核 | 换一家模型 read-only 看 diff:Astra(medium)或 sol(high) |

调度和挑错这两行也是 2026-12-17 勾哥批的,原话:「执行这些 费 token 的都交给 sol opus」「挑错这个可以 Astra 来呢？」「改，按这个分工写进总控 skill」。

代码、侦察、脚本、概念图和上色、复核这几行是 2026-12-17 勾哥批的。他的原话:「因为 codex 喜欢写防御性代码，所以进 unity 的代码有 opus 写，其它的地方可以尽量用 sol」,看过分工表后又说「概念图和上色走 sol，按照这个改」。

派写码单(给 Opus 也一样)写死一句:不加没要求的判空、try-catch 和 fallback,引用缺了就让它报错。兜底会把没接上的引用变成「没反应」,CloudCode 端点的 try-catch 就吞过空引用,看着全成功、存档一个字没写。外部输入和网络请求该处理的错误照常处理。

定方向、创意、地编和 Opus 执行这几行更早就定了,原话和例外在 vault `07 - AI上下文/AI记忆/工作法/` 的这两条里:`feedback-creative-points-consult-astra-first-20261130`(Fable 做策划和主美,执行一律开 Opus 会话,创意两边都要出)、`feedback-creative-steps-blind-ask-gemini-20261215`。勾哥当次点名谁做,照他说的。

总控代勾哥定事时自己按上下文判断、当场定,不先发咨询单问 Astra。

最后一行换一家复核的理由:写这段代码的模型自己复查容易看不出自己的盲区,换一家看一遍只花 sol 的 0.06% 或 Astra 的 1.2%。

两条不变的线:Gemini 不写代码、不进 vault 和工程目录;勾哥已拍的硬规矩不拿去问任何一家。

## 3. 一个创意点叫几家

- 小的(一个具体问题怎么解):Fable 加 Astra。
- 大的(方向、主题、玩法概念、视觉方向,或者勾哥说雷同、要 out of box):Fable 加 Astra 加 Gemini。

Astra 和 Gemini 拿到的东西不一样,所以不重复。Astra 是知情的第二意见:咨询单带背景和硬规矩,它给的是能落地的方向。Gemini 是不知情的:题目只有事实,没有我们的想法,它给的是我们这个圈子里想不到的。

顺序:先写 Gemini 的盲题发出去(这时自己还没动笔,题目不会被带偏),再发 Astra 的咨询单,然后写自己的。两张单都后台跑,不等。三份并排给勾哥,哪条是谁的写清楚;自己的方案落在 Gemini 列的「谁都会给的 5 个」里就直说是雷同项。

## 4. 并行和槽位

- codex 一次只跑一单(Windows 下并行会把沙箱挤瘫),咨询、出图、侦察抢同一个槽。先发挡住最多人的那单。
- agy 和 codex 可以同时跑,Claude 的子会话和子 agent 也可以并行。
- 单子发出去就后台跑,主会话接着干不依赖答案的部分。

## 5. 额度闸

开工时、大批量派单前看一次:

```bash
node <yide>/skills/ai-routing/scripts/quota.js            # codex 和 Gemini 的当前读数
node <yide>/skills/ai-routing/scripts/quota.js --history  # 另加 codex 各模型近 21 天每单的消耗
```

Claude 的额度脚本读不到,在桌面 app 里用 `get_usage` 工具看。codex 的读数是它上一次跑的时候记下的,隔了几天没跑就不准。

| 情况 | 怎么降 |
|---|---|
| codex 周额度已用过 60% | Astra 只留给勾哥点名的和地编里的;创意对撞改成 Fable 加 Gemini;交付前挑错换成没参与过的 Opus;额度留给出图 |
| codex 周额度已用过 85% | 只出图,别的都不派 codex,并告诉勾哥 |
| Gemini 周额度剩不到 30% | 只在勾哥点名或说雷同时叫 |
| Gemini 平时 | 一天不超过 5 题,不追问闲聊 |
| Claude 周额度已用过 60% | 侦察和读大文档改派 sol;spec 写死的机械执行改用 Sonnet |
| Claude 周额度已用过 85% | 告诉勾哥,非必要的并行线停掉 |

这些百分比是翼德 12-15 定的起步数,勾哥没批过,跑两周对着实际用量再调。Astra 3 倍用量期间,Astra medium 的咨询单放开用;勾哥说优惠结束了,就回到表里的闸。

## 6. 新接一家 CLI 怎么验

先跑通路(装、登录、无交互回一个字),再跑 `bench/coding-01`:一道带隐藏测试的 C# 题(掉落抽取器:权重、保底、存档读档,56 项隐藏测试)。

```bash
cp -r <yide>/skills/ai-routing/bench/coding-01/starter <工作目录> && cp <yide>/skills/ai-routing/bench/coding-01/TASK.md <工作目录>/
(cd <工作目录>/Loot.Tests && dotnet build)        # 先编一次,执行方才能离线跑测试
# 让那家 CLI 在 <工作目录> 里照 TASK.md 做,记下耗时和用量
bash <yide>/skills/ai-routing/bench/coding-01/grade.sh <工作目录>
```

工作目录不要放在 `bench/` 旁边,执行方会看到 `hidden/` 和 `reference/`。

2026-12-15 的结果(各跑一次):

| 执行方 | 耗时 | 隐藏测试 | 自己补的测试 | 用量 |
|---|---|---|---|---|
| Claude Sonnet(子 agent) | 44 秒 | 56 / 56 | 0 | 9.6 万 token |
| Claude Opus(子 agent) | 53 秒 | 56 / 56 | 19 | 9.6 万 token |
| codex Astra(medium) | 94 秒 | 56 / 56 | 30 | 2.8 万 token |
| codex sol(high) | 137 秒 | 56 / 56 | 63 | 3.4 万 token |

四家都全对,所以这道题没有分出谁写得更对。看得出的差别是:Claude 的子 agent 快一倍左右;codex 两个模型更爱自己补测试,sol 补得最多;Sonnet 一项没补,只跑了公开的两项就交了。用量两边口径不同(Claude 的数含子 agent 的系统开销),不能直接比。

这道题只是门槛:做不全对的不派写码活。它区分不出强弱,真要定谁干哪类执行活,看真实工单的返工率。

Kimi(2026-12-15):Kimi Code CLI 2.10.0 已装(`npm i -g @moonshot-ai/kimi-code`),国内站设备码登录能过,但勾哥的账号是 Go 档,没有 Kimi Code 额度,调用返回 403。升到 Plus 之后跑上面这套题再定它的位置。无交互是 `kimi -p "<prompt>"`,这个模式下改文件和跑命令都自动放行,不能切只读,派活要给它单独的工作目录。

## 7. 被纠正就改这份

勾哥对分工说了新的话,当回合改上面的表,旧的那句删掉,不新旧并排。

## 8. 现在的模型名和脚本里的默认值

模型名会换代,所以只在这里写一次。脚本要能直接跑,自己也带默认值,下表右列就是要和这里保持一致的地方:换代时这里和脚本一起改。

| 叫法 | 现在的名字 | 脚本里的默认值 |
|---|---|---|
| sol | `gpt-6.1-sol` | `er-shop-mkt/scripts/run_codex.sh` 的 `CODEX_MODEL` 默认值;`er-character-pipeline/scripts/sol_image.sh` 的 `MODEL` 默认值 |
| terra | `gpt-6.1-terra` | 不是哪个脚本的默认值,跑 `run_codex.sh` 时带 `CODEX_MODEL=gpt-6.1-terra` |
| Astra | 以 `~/.codex/config.toml` 里的为准,先 grep 再填 `-m`(手打版本号报过 400 model_not_found) | 无 |
| Gemini | `gemini-4-hydrogen-high` | `gemini-blind-idea/scripts/ask.js` 的 `DEFAULT_MODEL` |
| Fable、Opus、Sonnet | 开会话时在 Claude Code 里选 | 无 |

codex 报 model_not_found 就看 `~/.codex/config.toml`,agy 报 unknown model 就跑 `agy models`,看现在有哪些,再改这张表和对应脚本。

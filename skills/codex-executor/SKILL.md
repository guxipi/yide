---
name: codex-executor
description: 把活派给 OpenAI Codex CLI 执行的工作法:工单模板、串行调度、沙箱坑、验收。触发:让 sol 做、派给 codex、codex 执行、问 Astra、问 chatgpt。
---

# Codex 执行手工作法

核心分工:**主会话=大脑**(读设计 SSOT 做裁决、写工单、抽查报告、Unity Play 验收、commit/deploy);**codex=手**,哪类活派给它、用哪个模型,看 `ai-routing` 第 2 节。进工程的代码不派 codex(它爱写防御性代码);勾哥当次点名让 codex 写码时才用下面的施工单,单里写死「不加没要求的判空、try-catch 和 fallback」。美术工具分工见 vault `01 - 星际拓荒重构/013 美术/AI记忆/现行口径_参考与工具分工.md`。想让一个 Claude 子 agent 代为调度和核对 diff,派项目里的 `codex-executor` agent。codex 和 Claude、Gemini 之间怎么分活,以及 sol / terra / Astra 每单吃多少周额度、额度紧了先停什么,看 `ai-routing`。

## 1. 调用配方(踩坑后的正确姿势)

```bash
# 侦察(只读):
codex exec --sandbox read-only --skip-git-repo-check --cd "<workdir>" \
  --output-last-message "<jobdir>/report.md" "$(cat <jobdir>/order.md)" < /dev/null

# 施工(可写 workdir):
codex exec --sandbox workspace-write --skip-git-repo-check --cd "<workdir>" \
  --output-last-message "<jobdir>/report.md" "$(cat <jobdir>/order.md)" < /dev/null
```

- **`--cd` 和 `<jobdir>` 都不许在 C 盘**(12-24 勾哥):会话 scratchpad、`C:\tmp`、用户目录下新建的文件夹都算 C 盘。要留的产出放 vault 对应 feature 目录;工单、报告、草稿和中间文件放 `F:\codex_output\jobs\<日期>_<题目>\`(没有 F 盘的机器用别的非系统盘)。发单前看一眼这两个路径的盘符。唯一例外是要改的代码仓本来就在 C 盘(如 `er-website`):`--cd` 指仓库,`<jobdir>` 照样不放 C 盘。
- **`< /dev/null` 必加**:非 TTY 下 codex exec 会挂起等 stdin EOF("Reading additional input from stdin...")。
- **`--output-last-message`**:最终报告落文件,别从 stdout 抠(进度混在一起)。
- 工单写成文件再 `"$(cat ...)"` 传入,避免引号地狱。
- 后台跑(Bash run_in_background),等完成通知,不写 sleep 轮询;一单常 10-40 分钟。出图单不照这一节手写 `codex exec`,走 `er-shop-mkt/scripts/run_codex.sh`:手写的一张要 90 秒以上,那条通道 30~45 秒。
- **codex CLI 0.160 起已删掉 `--full-auto`**,施工用 `--sandbox workspace-write`(只读侦察仍 `--sandbox read-only`);带参考图用 `-i a.png -i b.png`(出图/对照任务必带)。`-i` 是可变参数,会把后面的位置参数也当图吞掉:带 `-i` 时 prompt 走 stdin(`- < order.md`,这时不用再加 `< /dev/null`)。一次最多 5 张输入图,超了没有产出。
- PowerShell 不支持 `<` 重定向,上面的命令一律在 Bash 里跑(或 `cmd /c`)。打回续做用 `codex exec resume <session id> - < feedback.md`(id 在 stdout 日志头)。
- 模型名看 `ai-routing` 第 8 节和 `~/.codex/config.toml`,不凭记忆手打(版本号常换);报"requires a newer version"就 `npm install -g @openai/codex@latest`。登录复用桌面 App 的配置,Extraction 已是 trusted 项目。

## 2. 铁律:严格串行,绝不并行

**Windows 下并行跑多个 codex exec 会把沙箱层挤瘫**:每条 shell 命令起一个 `codex-windows-sandbox-setup` 进程,3 个实例并行 → 几十个沙箱进程空转 → 所有 agent 文件读超时 → sol 触发自己的"读不到就不盲改"红线,零改动退出(干净失败,报告说"请恢复终端访问")。

- 一次只跑 **1 个** codex exec(用户上限 5,实测 3 就炸,别赌)。例外:出图、上色单走 `er-shop-mkt` 的 `run_codex.sh` 快速通道时不起沙箱进程,可以三张并行(12-23 实测);它退回旧通道的单子(工单头不标准)仍然一次一张。
- 炸过之后先清理:`Get-Process codex-windows-sandbox-setup | Stop-Process -Force`(桌面 App 的 codex 主进程别杀,看 StartTime 区分)。
- sol 会自己 spawn 子 agent(session jsonl `thread_source:"subagent"`),进程数>agent 数是正常的。

## 3. 工单模板(自包含,sol 不共享你的上下文)

```
# 施工工单 WO-N:<一句话目标>
workdir = <路径>。共享工作树有别人 WIP——只改本工单列出的文件,绝不 git commit/push/stash。
## 背景(已核实的事实,给 file:line)
## 要做的事(分节,每节给范式源文件让它镜像,别让它自造)
## 红线
- 文件白名单;并行工地互斥文件列出来「读可以绝不能写」
- 不发明数值/API;只用读源码确认存在的东西
- 客户端序列化字段只加不删;DTO 全字段镜像 server
## 交付报告(最终回复)
1. 改动文件清单+每处一句话 2. 构建/测试结果 3. 指定调查项结论 4. 残留风险
## 作业环境注意
- 不要调用 Coplay MCP(headless 下 approval 自动取消,报 user cancelled)
- 读文件一律 shell(cat/rg/sed);命令超时原样重试一次再换分段小命令
```

**咨询单(问 Astra 要想法,不施工)**:勾哥要的创意点 / 解决方案 / 地编空间位置问题问 codex 的 Astra(叫几家、谁先发见 `ai-routing` 第 3 节;什么时候问见 vault `07 - AI上下文/AI记忆/工作法/feedback-creative-points-consult-astra-first-20261130.md`)。调法同侦察,`-m` 填 `~/.codex/config.toml` 里 Astra 的实际名字(先 grep,手打版本号报过 400 model_not_found),`-c model_reasoning_effort=medium --sandbox read-only`。单子自带背景、勾哥已拍的硬规矩(这些不拿去问,Astra 给的数和它冲突就按规矩做)、在别人底稿上干活时附底稿作者的脚本和数据路径;一单问全所有点,每点要 2–3 个方向带成本和风险。回勾哥时分清哪条借鉴 Astra、哪条是自己的、两边哪里不同,原文存进方案目录。咨询单也占唯一的 codex 槽:先发挡住最多人的那单,施工线先做不依赖答案的部分。

侦察工单同理:列输入源(文档+代码)、报告格式(总览表/逐项 file:line 证据/差距分级 P0-P2)、「每个结论给证据、不轻信文档与 commit message」、限 500 行。

## 4. 大脑侧纪律(这些活不能转包)

1. **设计裁决亲自做**:派施工单前亲读设计 SSOT 关键段。sol 盘点常把「设计上故意这样做」(比如数值烘进资产、不走运行时钩子)报成差距,不亲读就会派错工单。
2. **载重结论逐条抽查**:sol 报告的 P0 每条用 Read/Grep 定点核实再动工(结论多半属实,行号 / 路径偶有小偏差)。
3. **归因快照**:共享工作树,派单前 `git status --porcelain > snapshot`,收工后 diff 归因——sol 的改动 vs 别人工地的改动要能分开。
4. **Unity 侧全归大脑**:编译检查、builder 运行、Play 验证由主会话走 Unity CLI(见 `playmode-verify-iterate`);sol 接不到 Editor,headless 下 Coplay 工具也全被自动拒。
5. **commit/deploy 全归大脑**:显式路径 commit;CloudCode 部署由大脑照 `cloud-code-deploy` 第四步做(默认 `CloudCode/deploy-dev.ps1`,只到 development)。
6. **额度监控**:Codex 只有一条周额度(见 `ai-routing`),session jsonl 尾部 `rate_limits.primary.used_percent` 可查;侦察一单约 2 万 token,施工单更多。爆额度前收敛派单。

## 5. 失败模式速查

| 症状 | 根因 | 处置 |
|---|---|---|
| 挂起无输出 | stdin 等 EOF | 加 `< /dev/null` |
| 400 requires newer version | CLI 旧 | npm 升级 codex |
| 报告说"终端/文件访问失败请重派" | 并行沙箱拥堵 | 杀僵尸沙箱进程,串行重派(工单原文可直接重用,追加环境注意节) |
| user cancelled MCP tool call | headless 下 MCP approval 自动拒 | 工单里禁用该 MCP,让它用 shell |
| 树上多了非白名单改动 | 多半是别人工地 | 对 snapshot 归因,别误删 |

失败是干净的:sol 守"读不到就不盲改",零改动退出,重派即可,不用擦屁股。

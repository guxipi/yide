# 翼德 · 整理记忆(consolidate)

目标:防止"记忆腐烂"。这是大脑长期可用的关键维护步骤(事件驱动:每次开会话若距上次 >24h 会被提醒)。

## 步骤

1. **盘点**:读取 `~/.yide/INDEX.md`、`lessons/` 下所有 `L-*.md`、以及 `.meta/inbox/`(待整理的原始提炼,若有)。

   同时用 Bash 跑一次同步盘冲突副本巡检(大脑在 Google Drive/Dropbox,多机同天写会留冲突副本):
   `node "${CLAUDE_SKILL_DIR}/scripts/conflict-scan.js"`
   有输出 `CONFLICTS` 就把清单**念给勾哥裁决**(留哪份/删哪份),别自作主张删。

2. **两阶段对账**(借鉴 mem0 的 ADD/UPDATE/DELETE/NOOP)。对每条候选/已有记忆判定:
   - **ADD**:新的、不重复 → 保留/新建。
   - **UPDATE**:与已有同主题但更新更准 → 合并,旧的标 `status: superseded`(软删除,保留历史)。
   - **DELETE/ARCHIVE**:已过时或明确错误 → 标 `status: archived`,从 INDEX 移除。
   - **NOOP**:重复且无新信息 → 丢弃候选。

3. **去重合并**:同一主题的多条 lesson 合并成一条更一般化的规则(Reflexion 式归纳),保留最高 severity。

4. **先清过期的阶段口径**:在 record 能写到的地方(`~/.yide/core/`、插件的 `skills/`、当前项目的 `CLAUDE.md`、活跃 lessons)搜标记 `阶段口径:`,逐条看复查条件到了没有(日期已过、阶段已结束、资产已上线或已退役;写着 `复查:换模型后` 的,当前会话的模型比条目里写的模型新就算到了)。到了 → 念给勾哥并给提议:删掉,或改写成带理由的长期原则,或换一个新的复查条件;没到 → 不动。拿不准的照「拿不准就攒着问」,不凭自己判断删。改 skill 或项目 `CLAUDE.md` 里的条目按各自仓的 commit 规矩走。

   有标记之前写的条目没有标记;明显是讲已过去的阶段或已退役资产的,同样处理(提议,不悄悄删)。

   换了更新的模型后值得跑一次这一步:你能看到自己的模型名,和条目里写的对一下,旧模型的习惯纠正可能已经用不上了。

5. **升级反复犯的**:同类错误出现 ≥2 次 → 先照 `actions/record.md` 第三步开头的顺序看能不能让它犯不了;不能再提升 severity,必要时并入 `core/hard-rules.md`,能硬拦截的加进 `.meta/hook-rules.json`(保守:正则要能精确命中)。只有长期原则才是升级候选;阶段口径和单次事件不因反复出现就升级。

   顺带做**分流体检**:活跃 lessons 里凡是"该在某类活里自动生效"的,按 record 动作的分流表挪到对的层(通用行为 → charter / hard-rules;某项目的规矩 → 该项目 `CLAUDE.md`;某类活的技术知识 → 对应 skill)。留在 `lessons/` 的只应是历史档案——那层没有任何自动加载机制。

6. **冲突不自作主张**:新信息与旧记忆矛盾、又拿不准时,**不要擅自改**,写进 `~/.yide/.meta/conflicts.md` 等用户裁决。

7. **修订索引**:更新 `INDEX.md` 使其与现状一致;确认它仍在 ≤200 行的预算内。

8. **归档**:把 `status: archived/superseded` 的 lesson 移到 `~/.yide/lessons/archive/`,保持活跃集精简。
   (lessons 不自动加载、只是历史档案;要常驻 / 按场景生效的规则按第 5 步分流。)

9. **打整理时间戳**:用 Bash 工具运行
   `node "${CLAUDE_SKILL_DIR}/scripts/stamp-consolidate.js"`
   (写入 `~/.yide/.meta/last-consolidate.txt`,这样 SessionStart 的"整理到期"会重置 24 小时。)

10. **汇报**:简短列出本次做了什么(合并 N 条、归档 M 条、升级 K 条、清掉过期阶段口径 P 条、待裁决 J 条),并把 conflicts 念给用户。

## 收尾(写了大脑就同步)
- 整理落盘后跑 `node "${CLAUDE_SKILL_DIR}/scripts/brain-git.js" sync "整理记忆:合并N/归档M/升级K"`:大脑是 git 仓则自动 commit+push(工具自身数据持久化,属红线 1 里「翼德两仓 commit + push 不必问」的例外);非 git 大脑自动 no-op。

## 原则
- 软删除优先于硬删(标 status,不物理删除),保留可追溯历史。
- 拿不准就攒着问,绝不替用户做矛盾裁决(对应红线:不编造、不擅自大改)。
- 保持 core 精简,别让红线膨胀到 LLM 服从性下降(≤15 条)。

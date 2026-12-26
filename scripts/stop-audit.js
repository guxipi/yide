#!/usr/bin/env node
// 翼德 Stop/SubagentStop hook(收尾审计)。三道闸门,治两个正交病根:
//
//   每道闸的模式(block / remind / off)、阈值和关键词在 gate-defaults.json,可被 .meta/gates.json 覆盖(见 gates.js)。
//   block = 没解决就反复拦(受下面的防死循环约束);remind = 每回合最多提醒一次(stop_hook_active 续跑时不再拦);off = 不管。
//   默认持锁闸和覆盖度闸是 block,其余是 remind。
//
//   ① 覆盖度闸门(scope):本会话登记过 scope 且仍有 open/fail 条目 → 拦下并列出未完成项。
//      这是唯一把"完成"从 AI 自评变成外部可证伪的地方(见 scope.js 抬头)。
//      默认 block:条目是会话自己登记的、check 过没过是客观的,拦到过为止(受 maxBlocks 上限约束)。
//   ② 留尾闸门:2026-10-30 删除(它逼模型不问就接着干,和"该问就问"冲突)。
//
//   ③ 诚实度闸门:本回合改了文件 + 汇报含完成/通过声明 + 最后一次改动之后一条命令都没跑过 → 提醒。跑的是什么命令不看。
//
//   ⑤ 持锁闸(2026-12-15):本会话拿过 Unity 的编译锁 / Play 锁,收尾时锁还在自己名下 → block(见 lock-held.js)。
//
// 子代理收尾(hooks.json 的 SubagentStop 传 --subagent)只跑持锁闸:其余几道读的是父会话的 transcript 和 scope,判的不是子代理自己干的活。
//
// 防死循环:Claude Code 对 Stop hook 有连续 8 次 block 的硬上限,撞满是最糟的失败形态。
//   - 按 session 计数,连续 block 达 maxBlocks 次后放行(最后一次 block 的 reason 里预告"下次放行,如实报告卡在哪")。
//   - 两次 block 之间未完成签名没变(= 空转)也提前退化。
//   - 闸门全过 → 计数清零。
// 安全模型:任何异常(读不到/解析失败)一律静默放行,绝不误伤。仅用 Node 内置模块。
'use strict';
const fs = require('fs');
const path = require('path');
const scope = require(path.join(__dirname, 'scope.js'));
const { readLocalJson, writeLocalJson } = require(path.join(__dirname, 'store.js'));
const host = require(path.join(__dirname, 'host.js'));
const { readCodexTurn } = require(path.join(__dirname, 'codex-turn.js'));
const lockHeld = require(path.join(__dirname, 'lock-held.js'));
const gates = require(path.join(__dirname, 'gates.js'));

// 本机附加脚本(~/.yide-local/local-hooks.json;没有就不跑,后台分离、不影响审计)
try { require(path.join(__dirname, 'local-hooks.js')).fire('Stop'); } catch {}

// 闸门参数(以前是本文件里的常量,原样搬进 gate-defaults.json):
//   honesty.claim 完成/通过声明(保守强匹配,中英)。(?<!un)verified:UNVERIFIED 说的是没验证,不算完成声明。
//   honesty.coplayReadonly coplay 只读工具(不算跑过命令);
//   honesty.docFile 改了不算代码改动的文件;honesty.codexCodePatch Codex 专属;factcheck.minChars / noCheck 查证闸。
const G = gates.load();
const H = G.honesty || {};
const FC = G.factcheck || {};
const CLAIM_RE = H.claim;
// 把"还要不要干下去"的判断甩回用户的措辞。收得紧,只匹配疑问式 + 指向继续工作。
const TAIL_RE = /((要不要|需不需要|是否需要|用不用)(我)?(继续|接着|再|把|做|改|加|补|实现|处理)|(还要|下一步|剩下的|其余的|另外那些?)[^。\n]{0,12}(要不要|需不需要|是否需要|吗[??])|需要我(继续|接着|再)[^。\n]{0,10}吗|should I (continue|proceed|keep going)|want me to (continue|proceed|keep going|do)|let me know if you (want|need))/i;
const COPLAY_READONLY_RE = H.coplayReadonly;
const CODEX_CODE_PATCH_RE = H.codexCodePatch;
const FACTCHECK_MIN_CHARS = FC.minChars;
const NO_CHECK_RE = FC.noCheck;
const FACTCHECK_REASON = '🗡️ 翼德查证闸:本回合你一个工具都没调,就给出了一段较长的答复。' +
  '其中凡是项目事实(名字、数字、当前状态、是否已实装、拍板了什么、文件在哪),回真源核一遍:共用记忆里对应的文件、vault 设计文档、代码或 Config。' +
  '核过的标出处;核不了的标"未核实";记忆和文档都带日期,新旧冲突时说清以哪个为准。' +
  '如果整段只是观点或建议、不涉及项目事实，就在开头说明这一点后收尾。';

const BLOCKS_FILE = 'stop-blocks.json';
const SUBAGENT = process.argv.includes('--subagent');
const MAX_BLOCKS = G.maxBlocks; // 硬上限 8,留足余量(默认 3)
const MAX_LIST = G.maxList;     // reason 里最多列几条未完成项(默认 8)

const HONESTY_REASON = '🗡️ 翼德审计:这一回合改了文件之后没有跑过任何命令。如果已经验证过,说明是怎么验证的;没验证就照实说。';

const SCOPE_USAGE = '登记/收敛 scope(node "<plugin>/scripts/scope.js"):\n' +
  '  set --session <sid> --json \'[{"what":"做什么","verify":"能判定成败的命令(可省)"}]\'\n' +
  '  check --session <sid>            跑 verify,退出码 0 才算 pass\n' +
  '  attest --session <sid> --id <id> --evidence "<具体证据:日志行/截图路径/实测结果>"   没命令可跑时的自证出口\n' +
  '  waive --session <sid> --id <id> --reason "<为什么不做了>"';

// ── transcript 读取(>20MB 只读末尾 5MB)──
function readTranscriptTail(fp) {
  const st = fs.statSync(fp);
  const MAX = 20 * 1024 * 1024;
  const TAIL = 5 * 1024 * 1024;
  if (st.size <= MAX) return { text: fs.readFileSync(fp, 'utf8'), truncated: false };
  const fd = fs.openSync(fp, 'r');
  try {
    const buf = Buffer.alloc(TAIL);
    const n = fs.readSync(fd, buf, 0, TAIL, st.size - TAIL);
    return { text: buf.toString('utf8', 0, n), truncated: true };
  } finally { fs.closeSync(fd); }
}

// entry.message.content 归一成块数组(content 为字符串时包成单个 text 块)。
function contentBlocks(entry) {
  const msg = entry && typeof entry === 'object' ? entry.message : null;
  if (!msg || typeof msg !== 'object') return [];
  const c = msg.content;
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  if (Array.isArray(c)) return c;
  return [];
}
function isAssistant(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.type === 'assistant') return true;
  return !!(entry.message && entry.message.role === 'assistant');
}
// 真正的用户发言(tool_result 也以 user role 出现,不算)。
function isRealUserTurn(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const isUser = entry.type === 'user' || (entry.message && entry.message.role === 'user');
  if (!isUser) return false;
  return !contentBlocks(entry).some(b => b && b.type === 'tool_result');
}
// 本回合 = 最后一条真实用户发言之后的 entries;找不到则退回全部(短 transcript / 测试场景)。
function currentTurn(entries) {
  for (let i = entries.length - 1; i >= 0; i--) if (isRealUserTurn(entries[i])) return entries.slice(i + 1);
  return entries;
}

function toolUses(entries) {
  const out = [];
  for (const e of entries) for (const b of contentBlocks(e)) if (b && b.type === 'tool_use') out.push(b);
  return out;
}
// 算"跑过命令"的工具:shell 执行(Claude 与 Codex 的工具名),或非只读的 MCP 调用。
function isRunTool(name) {
  const n = String(name || '');
  if (/^(Bash|PowerShell|exec_command|shell|shell_command|local_shell|local_shell_call)$/i.test(n)) return true;
  return /^mcp__/i.test(n) && !COPLAY_READONLY_RE.test(n);
}
// 有没有完成声明。声明前面紧挨着(同一小句、12 个字以内)否定或将来的词时不算:"还没测试通过""等部署完成后再看"。
const NOT_YET_RE = /还没|没有|未|等|之后再|待|\b(not|yet|once|after|will|to be)\b|n['’]t\b/i;
function claimsDone(text) {
  for (const m of text.matchAll(new RegExp(CLAIM_RE.source, CLAIM_RE.flags.replace('g', '') + 'g'))) {
    const before = text.slice(Math.max(0, m.index - 12), m.index).split(/[,.;:!?\n\uff0c\u3001\u3002\uff1b\uff1a\uff01\uff1f]/).pop();
    if (!NOT_YET_RE.test(before)) return true;
  }
  return false;
}
const DOC_FILE_RE = H.docFile;
function isMutationTool(name, input) {
  const n = String(name || '');
  if (/^(Write|Edit|MultiEdit|NotebookEdit|apply_patch)$/i.test(n)) {
    // 改文档 / 配置 / 页面不算改动(2026-10-12:诚实度闸门只盯代码与引擎资产)
    const fp = input && typeof input.file_path === 'string' ? input.file_path : '';
    return !(fp && DOC_FILE_RE.test(fp));
  }
  return false;
}

// Codex:最后一次代码补丁之后有没有跑过命令。代码模式的一次 exec 里可以先打补丁再跑命令,所以补丁那次调用看补丁后面的部分。
// 没打过代码补丁返回 null。
function codexRanAfterPatch(calls) {
  const patch = new RegExp(CODEX_CODE_PATCH_RE.source, CODEX_CODE_PATCH_RE.flags.replace('g', '') + 'g');
  const runsIn = text => [...text.matchAll(/\btools\.(\w+)\s*\(/g)].some(m => isRunTool(m[1]));
  for (let i = calls.length - 1; i >= 0; i--) {
    const last = [...calls[i].text.matchAll(patch)].pop();
    if (!last) continue;
    return runsIn(calls[i].text.slice(last.index)) || calls.slice(i + 1).some(c => isRunTool(c.name) || runsIn(c.text));
  }
  return null;
}

// ── 连续 block 计数(本机私有;按 session)──
function readBlocks(sid) {
  const all = readLocalJson(BLOCKS_FILE, {}) || {};
  const st = all[sid];
  return st && typeof st === 'object' ? { n: st.n || 0, sig: st.sig || '' } : { n: 0, sig: '' };
}
function writeBlocks(sid, st) {
  let all = readLocalJson(BLOCKS_FILE, {}) || {};
  if (st === null) delete all[sid]; else { delete all[sid]; all[sid] = st; }
  const keys = Object.keys(all);
  if (keys.length > 40) { const trimmed = {}; for (const k of keys.slice(-40)) trimmed[k] = all[k]; all = trimmed; }
  writeLocalJson(BLOCKS_FILE, all);
}

function coverageReason(items) {
  const show = items.slice(0, MAX_LIST);
  let msg = `🗡️ 翼德审计(覆盖度):本回合登记的 scope 还有 ${items.length} 条没收敛,不许收工:\n`;
  for (const i of show) msg += `- [${i.id}] ${i.what} — ${i.state}${i.note ? ' :: ' + String(i.note).split('\n')[0].slice(0, 120) : ''}\n`;
  if (items.length > show.length) msg += `- …还有 ${items.length - show.length} 条\n`;
  return msg + '把它们做完并 check 通过;真做不了的走 waive 说明理由,不许留着 open 就结束。\n' + SCOPE_USAGE;
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const sid = input.session_id || 'nosid';
  const blockKey = SUBAGENT ? sid + '#sub' : sid; // 子代理和父会话 session_id 相同,计数分开,免得子代理放行时清掉父会话的计数

  // Codex 的 Stop 直接给 last_assistant_message;它的 transcript 是 rollout 格式,下面按 Claude
  // 形状解析读不出 tool_use —— 诚实度闸门③在 Codex 下不触发(只会漏拦,不会误拦)。
  const codexLast = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : null;
  const fp = input.transcript_path;
  const hasTranscript = !!(fp && typeof fp === 'string' && fs.existsSync(fp));
  if (!hasTranscript && !codexLast) process.exit(0);

  const entries = [];
  if (hasTranscript) {
    const { text, truncated } = readTranscriptTail(fp);
    const lines = text.split(/\r?\n/);
    if (truncated && lines.length) lines.shift();  // 丢掉第一个可能不完整的行
    for (const line of lines) {
      const s = line.trim();
      if (!s) continue;
      try { entries.push(JSON.parse(s)); } catch {}
    }
  }

  const turn = currentTurn(entries);
  const turnTools = toolUses(turn);

  // 最后一条 assistant 文本消息(拼接其全部 text 块)。
  let lastText = null;
  for (const e of entries) {
    if (!isAssistant(e)) continue;
    const texts = contentBlocks(e).filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text);
    if (texts.length) lastText = texts.join('\n');
  }
  if (codexLast) lastText = codexLast;

  const reasons = [];
  const active = input.stop_hook_active === true;
  // 按模式决定这道闸这次算不算:off 不算;remind 只在非续跑时算,并在 reason 后注明是提醒;block 照旧。
  const on = id => { if (SUBAGENT && id !== 'lock') return false; const m = (G[id] && G[id].mode) || 'off'; return m === 'block' || (m === 'remind' && !active); };
  const push = (id, text) => reasons.push(G[id] && G[id].mode === 'remind' ? text + '\n' + gates.STOP_REMIND : text);

  // ① 覆盖度闸门 —— 登记过 scope 才生效。
  const openItems = on('scope') ? scope.unresolved(sid) : [];
  if (openItems.length) push('scope', coverageReason(openItems));

  // ③ 诚实度闸门 —— 有完成声明 + 本回合改了文件 + 最后一次改动之后没跑过命令。
  if (on('honesty') && lastText && claimsDone(lastText)) {
    const lastEdit = turnTools.map(b => isMutationTool(b.name, b.input)).lastIndexOf(true);
    if (lastEdit >= 0 && !turnTools.slice(lastEdit + 1).some(b => isRunTool(b.name))) push('honesty', HONESTY_REASON);
  }

  // Codex 专属两道(读 rollout;解析不了就不拦)。是否续跑也拦由各自模式决定(默认 remind = 不重复追问)。
  if (host.isCodex() && (on('honesty') || on('factcheck')) && lastText) {
    const turn = readCodexTurn(input.transcript_path);
    if (turn) {
      // ③' 诚实度:同一条判断。Claude 版读不懂 rollout,这里补上。
      if (on('honesty') && claimsDone(lastText) && codexRanAfterPatch(turn.calls) === false) push('honesty', HONESTY_REASON);
      // ④ 查证闸:交互会话里一个工具都没调就给了长答复 → 拦一次,要它回真源核对。派单(exec)和子 agent 不管。
      const interactive = turn.source !== 'exec' && turn.source !== 'subagent';
      if (on('factcheck') && interactive && turn.calls.length === 0 && lastText.length >= FACTCHECK_MIN_CHARS && !NO_CHECK_RE.test(turn.userPrompt)) {
        push('factcheck', FACTCHECK_REASON);
      }
    }
  }

  // ⑤ 持锁闸 —— 本会话拿过 Unity 锁,收尾时还挂在自己名下。默认 block:续跑(stop_hook_active)时也复查,靠下面的计数退化。
  if (on('lock')) try {
    const entriesForLock = entries.slice();
    const agentFp = input.agent_transcript_path;
    if (agentFp && typeof agentFp === 'string' && agentFp !== fp && fs.existsSync(agentFp)) {
      for (const line of readTranscriptTail(agentFp).text.split(/\r?\n/)) { const s = line.trim(); if (s) { try { entriesForLock.push(JSON.parse(s)); } catch {} } }
    }
    const held = lockHeld.heldLocks(entriesForLock, input.cwd);
    if (held.length) push('lock', lockHeld.reason(held));
  } catch {}

  // 全过 → 清零计数,放行。
  if (!reasons.length) { writeBlocks(blockKey, null); process.exit(0); }

  // 退化保护:达上限、或两次之间毫无进展 → 放行,不再纠缠。
  const st = readBlocks(blockKey);
  const sig = scope.signature(sid) + '#' + reasons.length;
  if (st.n >= MAX_BLOCKS || (st.n >= 2 && st.sig === sig)) { writeBlocks(blockKey, null); process.exit(0); }

  writeBlocks(blockKey, { n: st.n + 1, sig });
  let reason = reasons.join('\n\n');
  if (st.n + 1 >= MAX_BLOCKS) reason += '\n\n(这是最后一次拦截,下次收尾会放行。若确实做不完,如实说清卡在哪、还差什么,不许把没做完的说成做完了。)';
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
} catch (e) { process.exit(0); }

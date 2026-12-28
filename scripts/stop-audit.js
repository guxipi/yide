#!/usr/bin/env node
// 翼德 Stop/SubagentStop hook(收尾审计)。三道闸门,治两个正交病根:
//
//   每道闸的模式(block / remind / off)、阈值和关键词在 gate-defaults.json,可被 .meta/gates.json 覆盖(见 gates.js)。
//   block = 没解决就反复拦(受下面的防死循环约束);remind = 每回合最多提醒一次(stop_hook_active 续跑时不再拦);off = 不管。
//   默认持锁闸、覆盖度闸和 ER 代码规矩是 block,其余是 remind。
//
//   ① 覆盖度闸门(scope):本会话登记过 scope 且仍有 open/fail 条目 → 拦下并列出未完成项。
//      这是唯一把"完成"从 AI 自评变成外部可证伪的地方(见 scope.js 抬头)。
//      默认 block:条目是会话自己登记的、check 过没过是客观的,拦到过为止(受 maxBlocks 上限约束)。
//   ② 留尾闸门:2026-10-30 删除(它逼模型不问就接着干,和"该问就问"冲突)。
//
//   ③ 诚实度闸门:本回合改了文件 + 汇报含完成/通过声明 + 本回合零验证工具调用 → 拦下。
//      (改动:验证证据的扫描范围从"全会话"收窄到"本回合" —— 否则会话早期跑过一次 Play,
//       后面每个回合都白嫖那次证据直接放行。)
//
//   ⑤ 持锁闸(2026-12-15):本会话拿过 Unity 的编译锁 / Play 锁,收尾时锁还在自己名下 → block(见 lock-held.js)。
//
//   ⑥ ER 代码规矩:这次改动里点出来的数字和注释没清、花钱领奖的代码没交代断线重试 → block(见 er-code-rule.js)。
//
// 防死循环:Claude Code 对 Stop hook 有连续 8 次 block 的硬上限,撞满是最糟的失败形态。
//   - 按 session 计数(子 agent 收尾按 session + agent_id 单独计),连续 block 达 maxBlocks 次后放行(最后一次 block 的 reason 里预告"下次放行,如实报告卡在哪")。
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
const waitGate = require(path.join(__dirname, 'wait-gate.js'));
const gates = require(path.join(__dirname, 'gates.js'));
const words = require(path.join(__dirname, 'cmd-words.js'));
const erCode = require(path.join(__dirname, 'er-code-rule.js'));

// 本机附加脚本(~/.yide-local/local-hooks.json;没有就不跑,后台分离、不影响审计)
try { require(path.join(__dirname, 'local-hooks.js')).fire('Stop'); } catch {}

// 闸门参数(以前是本文件里的常量,原样搬进 gate-defaults.json):
//   honesty.claim 完成/通过声明(保守强匹配,中英)。(?<!un)verified:UNVERIFIED 是合规的"未验证"标注,不算完成声明。
//   honesty.verifyCmd 算"跑过验证"的命令:命令拆段、剥掉 cd/赋值/env/time/npx 和 sh -c 外壳后,从每段的命令词开头匹配
//     (命令词取文件名并小写,引号里的参数不算);echo/printf 这类只打印的命令、# 注释、引号里的文字都不算跑过;
//   honesty.coplayReadonly coplay 只读工具(不算"改了东西");
//   honesty.docFile 改了不算代码改动的文件;honesty.codexCodePatch / codexVerify Codex 专属;factcheck.minChars / noCheck 查证闸。
const G = gates.load();
const H = G.honesty || {};
const FC = G.factcheck || {};
const CLAIM_RE = H.claim;
// 把"还要不要干下去"的判断甩回用户的措辞。收得紧,只匹配疑问式 + 指向继续工作。
const TAIL_RE = /((要不要|需不需要|是否需要|用不用)(我)?(继续|接着|再|把|做|改|加|补|实现|处理)|(还要|下一步|剩下的|其余的|另外那些?)[^。\n]{0,12}(要不要|需不需要|是否需要|吗[??])|需要我(继续|接着|再)[^。\n]{0,10}吗|should I (continue|proceed|keep going)|want me to (continue|proceed|keep going|do)|let me know if you (want|need))/i;
const CMD_RE = H.verifyCmd;
// 从每段命令开头匹配;覆盖文件里的 verifyCmd 也按这个方式用。
const CMD_HEAD_RE = (() => { try { return CMD_RE ? new RegExp('^(?:' + CMD_RE.source + ')', CMD_RE.flags.replace('g', '')) : null; } catch { return null; } })();
const PRINT_ONLY = new Set(['echo', 'printf', 'write-output', 'write-host', 'print']);
// 这条命令文本里有没有哪一段真的在跑验证命令(而不是命令文本里碰巧出现了关键词)。
function runsVerify(cmd) {
  if (!CMD_HEAD_RE || typeof cmd !== 'string' || !cmd) return false;
  try {
    return words.commands(cmd).some(c => {
      if (PRINT_ONLY.has(c.verb) || (c.verbQuoted && /\s/.test(c.verb))) return false;
      return CMD_HEAD_RE.test(words.canonical(c, true));
    });
  } catch { return false; }
}
// Codex 一次工具调用的文本里拿出 shell 命令:function_call 的 JSON 参数(cmd / command,字符串或数组)、
// local_shell_call 的 action.command、代码模式 JS 里 cmd: "…" / command: [...] 这样的字面量。拿不到就是空数组。
function codexCommands(text) {
  const out = [];
  const fromArr = a => a.filter(x => typeof x === 'string').map(x => (/[\s"']/.test(x) ? JSON.stringify(x) : x)).join(' ');
  const take = v => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) out.push(fromArr(v)); };
  try {
    const o = JSON.parse(text);
    if (o && typeof o === 'object') { take(o.cmd); take(o.command); if (o.action && typeof o.action === 'object') take(o.action.command); }
  } catch {}
  try {
    for (const m of String(text).matchAll(/\b(?:cmd|command)\s*:\s*("(?:[^"\\]|\\.)*"|\[[^\]]*\])/g)) {
      try { take(JSON.parse(m[1])); } catch {}
    }
  } catch {}
  return out;
}
const COPLAY_READONLY_RE = H.coplayReadonly;
const CODEX_CODE_PATCH_RE = H.codexCodePatch;
const CODEX_VERIFY_RE = H.codexVerify;
const FACTCHECK_MIN_CHARS = FC.minChars;
const NO_CHECK_RE = FC.noCheck;
const FACTCHECK_REASON = '🗡️ 翼德查证闸:本回合你一个工具都没调,就给出了一段较长的答复。' +
  '其中凡是项目事实(名字、数字、当前状态、是否已实装、拍板了什么、文件在哪),回真源核一遍:共用记忆里对应的文件、vault 设计文档、代码或 Config。' +
  '核过的标出处;核不了的标"未核实";记忆和文档都带日期,新旧冲突时说清以哪个为准。' +
  '如果整段只是观点或建议、不涉及项目事实，就在开头说明这一点后收尾。';

const BLOCKS_FILE = 'stop-blocks.json';
const MAX_BLOCKS = G.maxBlocks; // 硬上限 8,留足余量(默认 3)
const MAX_LIST = G.maxList;     // reason 里最多列几条未完成项(默认 8)

const HONESTY_REASON = '🗡️ 翼德审计:本回合改了文件、汇报含完成/通过声明,但本回合没有任何运行时验证工具调用(没跑过 Play/测试/部署/请求)。要么现在验证并贴证据,要么把相应结论改标 UNVERIFIED 并说明原因——不许维持无证据的完成声明。';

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

function parseLines(lines) {
  const out = [];
  for (const line of lines) { const s = line.trim(); if (s) { try { out.push(JSON.parse(s)); } catch {} } }
  return out;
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

// 最后一条 assistant 文本消息(拼接其全部 text 块);没有返回 null。
function lastAssistantText(entries) {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!isAssistant(entries[i])) continue;
    const texts = contentBlocks(entries[i]).filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text);
    if (texts.length) return texts.join('\n');
  }
  return null;
}

function toolUses(entries) {
  const out = [];
  for (const e of entries) for (const b of contentBlocks(e)) if (b && b.type === 'tool_use') out.push(b);
  return out;
}
function isVerificationTool(name, input) {
  const n = String(name || '');
  if (/^mcp__coplay/i.test(n)) return true;                 // play_game/execute_script/get_unity_logs/check_compile_errors…
  if (/^mcp__claude-in-chrome__/i.test(n)) return true;     // 浏览器驱动
  if (/playwright|puppeteer/i.test(n)) return true;         // 其它浏览器驱动
  if (/^(Bash|PowerShell)$/i.test(n)) {
    const cmd = input && typeof input.command === 'string' ? input.command : '';
    if (runsVerify(cmd)) return true;
  }
  return false;
}
const DOC_FILE_RE = H.docFile;
function isMutationTool(name, input) {
  const n = String(name || '');
  if (/^(Write|Edit|MultiEdit|NotebookEdit|apply_patch)$/i.test(n)) {
    // 改文档 / 配置 / 页面不算"需要运行时验证的改动"(2026-10-12:诚实度闸门只盯代码与引擎资产)
    const fp = input && typeof input.file_path === 'string' ? input.file_path : '';
    return !(fp && DOC_FILE_RE.test(fp));
  }
  if (/^mcp__coplay/i.test(n)) return !COPLAY_READONLY_RE.test(n);
  return false;
}

// ── 连续 block 计数(本机私有;按 session,子 agent 各记各的)──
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
  const isSub = input.hook_event_name === 'SubagentStop';
  const blocksKey = isSub && input.agent_id ? sid + '#' + input.agent_id : sid;

  // Codex 的 Stop 直接给 last_assistant_message;它的 transcript 是 rollout 格式,下面按 Claude
  // 形状解析读不出 tool_use —— 诚实度闸门③在 Codex 下不触发(只会漏拦,不会误拦)。
  const codexLast = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : null;
  const fp = input.transcript_path;
  const hasTranscript = !!(fp && typeof fp === 'string' && fs.existsSync(fp));
  if (!hasTranscript && !codexLast) process.exit(0);

  let entries = [];
  if (hasTranscript) {
    const { text, truncated } = readTranscriptTail(fp);
    const lines = text.split(/\r?\n/);
    if (truncated && lines.length) lines.shift();  // 丢掉第一个可能不完整的行
    entries = parseLines(lines);
  }
  // 子 agent 自己的记录(持锁闸和 ER 代码规矩用);没有、和主记录是同一个、读不到都当空。
  let agentEntries = [];
  try {
    const agentFp = input.agent_transcript_path;
    if (agentFp && typeof agentFp === 'string' && agentFp !== fp && fs.existsSync(agentFp)) agentEntries = parseLines(readTranscriptTail(agentFp).text.split(/\r?\n/));
  } catch {}

  const turn = currentTurn(entries);
  const turnTools = toolUses(turn);

  const lastText = codexLast || lastAssistantText(entries);

  const reasons = [];
  const active = input.stop_hook_active === true;
  // 按模式决定这道闸这次算不算:off 不算;remind 只在非续跑时算,并在 reason 后注明是提醒;block 照旧。
  const on = id => { const m = (G[id] && G[id].mode) || 'off'; return m === 'block' || (m === 'remind' && !active); };
  const push = (id, text) => reasons.push(G[id] && G[id].mode === 'remind' ? text + '\n' + gates.STOP_REMIND : text);

  // ① 覆盖度闸门 —— 登记过 scope 才生效。
  const openItems = on('scope') ? scope.unresolved(sid) : [];
  if (openItems.length) push('scope', coverageReason(openItems));

  // ③ 诚实度闸门 —— 本回合改了文件 + 有完成声明 + 本回合零验证。
  //    以前写死"stop_hook_active 续跑时不重复追问",现在由模式决定(默认 remind 就是这个行为)。
  if (on('honesty') && lastText && CLAIM_RE.test(lastText)) {
    const mutated = turnTools.some(b => isMutationTool(b.name, b.input));
    const verified = turnTools.some(b => isVerificationTool(b.name, b.input));
    if (mutated && !verified) push('honesty', HONESTY_REASON);
  }

  // Codex 专属两道(读 rollout;解析不了就不拦)。是否续跑也拦由各自模式决定(默认 remind = 不重复追问)。
  if (host.isCodex() && (on('honesty') || on('factcheck')) && lastText) {
    const turn = readCodexTurn(input.transcript_path);
    if (turn) {
      const texts = turn.calls.map(c => c.text);
      // ③' 诚实度:改了代码 + 声称完成 + 本回合没跑过任何编译/测试/引擎验证。Claude 版读不懂 rollout,这里补上。
      const mutated = texts.some(t => CODEX_CODE_PATCH_RE.test(t));
      const verified = texts.some(t => CODEX_VERIFY_RE.test(t) || codexCommands(t).some(runsVerify));
      if (on('honesty') && mutated && !verified && CLAIM_RE.test(lastText)) push('honesty', HONESTY_REASON);
      // ④ 查证闸:交互会话里一个工具都没调就给了长答复 → 拦一次,要它回真源核对。派单(exec)和子 agent 不管。
      const interactive = turn.source !== 'exec' && turn.source !== 'subagent';
      if (on('factcheck') && interactive && turn.calls.length === 0 && lastText.length >= FACTCHECK_MIN_CHARS && !NO_CHECK_RE.test(turn.userPrompt)) {
        push('factcheck', FACTCHECK_REASON);
      }
    }
  }

  // ⑤ 持锁闸 —— 本会话拿过 Unity 锁,收尾时还挂在自己名下。默认 block:续跑(stop_hook_active)时也复查,靠下面的计数退化。
  //    例外:还有在等或在用编辑器的后台命令没跑完,它退出时会叫醒会话接着干,不算没人管(轮询闸把前台等待改成后台之后,这是正常状态)。
  if (on('lock') && !(!isSub && waitGate.pendingWake(input.background_tasks))) try {
    const held = lockHeld.heldLocks(entries.concat(agentEntries), input.cwd);
    if (held.length) push('lock', lockHeld.reason(held));
  } catch {}

  // ⑥ ER 代码规矩 —— 「保留」和交代每次都收(remind 续跑时也收),拦不拦看模式;服务端写法那条只提醒一次。
  //    子 agent 收尾时只认它自己的文字(transcript_path 是主会话的);拿不到就是 null。
  let erOpen = 0;
  try {
    const er = erCode.stopCheck(input, G, !isSub ? lastText : codexLast !== null ? codexLast : lastAssistantText(agentEntries));
    if (on('ercode')) { er.reasons.forEach(r => push('ercode', r)); erOpen = er.open; }
    reasons.push(...er.once);
  } catch {}

  // 全过 → 清零计数,放行。
  if (!reasons.length) { writeBlocks(blocksKey, null); process.exit(0); }

  // 退化保护:达上限、或两次之间毫无进展 → 放行,不再纠缠。
  const st = readBlocks(blocksKey);
  const sig = scope.signature(sid) + '#' + reasons.length + (erOpen ? '#e' + erOpen : '');
  if (st.n >= MAX_BLOCKS || (st.n >= 2 && st.sig === sig)) {
    writeBlocks(blocksKey, null);
    try { erCode.release(input, G); } catch {}
    process.exit(0);
  }

  writeBlocks(blocksKey, { n: st.n + 1, sig });
  let reason = reasons.join('\n\n');
  if (st.n + 1 >= MAX_BLOCKS) reason += '\n\n(这是最后一次拦截,下次收尾会放行。若确实做不完,如实说清卡在哪、还差什么,不许把没做完的说成做完了。)';
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
} catch (e) { process.exit(0); }

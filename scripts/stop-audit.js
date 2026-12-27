#!/usr/bin/env node
// 翼德 Stop/SubagentStop hook(收尾审计)。三道闸门,治两个正交病根:
//
//   每道闸的模式(block / remind / off)、阈值和关键词在 gate-defaults.json,可被 .meta/gates.json 覆盖(见 gates.js)。
//   block = 没解决就反复拦(受下面的防死循环约束);remind = 每回合最多提醒一次(stop_hook_active 续跑时不再拦);off = 不管。
//   默认持锁闸、覆盖度闸、诚实度闸和 ER 代码规矩是 block,其余是 remind。
//
//   ① 覆盖度闸门(scope):本会话登记过 scope 且仍有 open/fail 条目 → 拦下并列出未完成项。
//      这是唯一把"完成"从 AI 自评变成外部可证伪的地方(见 scope.js 抬头)。
//      默认 block:条目是会话自己登记的、check 过没过是客观的,拦到过为止(受 maxBlocks 上限约束)。
//   ② 留尾闸门:2026-10-30 删除(它逼模型不问就接着干,和"该问就问"冲突)。
//
//   ③ 诚实度闸门:本回合改了代码 + 最后一段话有完成/通过声明 → 最后一次改动之后得有一条检查,且最近的那条没失败,否则拦。
//      检查用排除法认:shell 命令只要有一段不是"看一眼或整理文件"(honesty.inspectOnly)就算,MCP 调用除了通用的只读取动作都算。
//      出路有两条:跑一个检查,或者照实写哪部分没验证。
//
//   ⑤ 持锁闸(2026-12-15):本会话拿过 Unity 的编译锁 / Play 锁,收尾时锁还在自己名下 → block(见 lock-held.js)。
//
//   ⑥ ER 代码规矩:这次改动里点出来的数字和注释没清、花钱领奖的代码没交代断线重试 → block(见 er-code-rule.js)。
//
// 子代理收尾(hooks.json 的 SubagentStop 传 --subagent)只跑持锁闸和 ER 代码规矩(只清点它自己改的那几处):
//   其余几道读的是父会话的 transcript 和 scope,判的不是子代理自己干的活。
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
const gates = require(path.join(__dirname, 'gates.js'));
const words = require(path.join(__dirname, 'cmd-words.js'));
const erCode = require(path.join(__dirname, 'er-code-rule.js'));

// 本机附加脚本(~/.yide-local/local-hooks.json;没有就不跑,后台分离、不影响审计)
try { require(path.join(__dirname, 'local-hooks.js')).fire('Stop'); } catch {}

// 闸门参数(以前是本文件里的常量,原样搬进 gate-defaults.json):
//   honesty.claim 完成/通过声明(保守强匹配,中英)。(?<!un)verified:UNVERIFIED 说的是没验证,不算完成声明。
//   honesty.coplayReadonly coplay 只读工具(不算"改了东西");
//   honesty.inspectOnly 只是看一眼或整理文件的命令词,跑了不算检查;honesty.docFile 改了不算代码改动的文件;honesty.codexCodePatch Codex 专属;factcheck.minChars / noCheck 查证闸。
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

// 诚实度闸的文案:v = honestyVerdict 的结果。
function honestyReason(v) {
  const what = v.failed ? '最后一次改动之后最近的一条检查失败了:' + v.failed.replace(/\s+/g, ' ').trim().slice(0, 60) + '。'
    : v.looks.length ? '这一回合最后一次改动之后只看了文件或状态(' + v.looks.slice(0, 3).join('、') + '),没有跑过检查。'
      : '这一回合最后一次改动之后没有跑过检查。';
  return '🗡️ 翼德审计:' + what + '跑一个能说明结果的检查再说完成,或者照实写哪部分没有验证(标 UNVERIFIED)。';
}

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
// 真正的用户发言(tool_result、Stop 闸拦下后的反馈、加载 skill 时注入的正文也以 user role 出现,不算)。
// 不排除的话,被拦一次之后"本回合"就从反馈那条重新算起,之前的改动看不见,续跑时会直接放行。
// 反馈认两样:带 isMeta 的,或者正文里有收尾闸自己的抬头(GATE_MARK);后一样不依赖宿主怎么标记。
// 只认收尾闸的抬头:发话时注入的提醒也以"🗡️ 翼德"开头,那是跟着真实发言一起来的,不能算。
const GATE_MARK = /🗡️ 翼德(审计|查证闸|提醒\(ER)/;
function isRealUserTurn(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const isUser = entry.type === 'user' || (entry.message && entry.message.role === 'user');
  if (!isUser || entry.isMeta === true) return false;
  const blocks = contentBlocks(entry);
  if (blocks.some(b => b && b.type === 'tool_result')) return false;
  const c = entry.message && entry.message.content;
  const text = typeof c === 'string' ? c : blocks.map(b => (b && typeof b.text === 'string') ? b.text : '').join('\n');
  return !GATE_MARK.test(text);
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

// 本回合的工具调用,按先后;failed = 配对的 tool_result 说它失败了(找不到结果按没失败算)。
function toolUses(entries) {
  const failed = new Set();
  for (const e of entries) for (const b of contentBlocks(e)) {
    if (b && b.type === 'tool_result' && b.tool_use_id && resultFailed(b, e)) failed.add(b.tool_use_id);
  }
  const out = [];
  for (const e of entries) for (const b of contentBlocks(e)) {
    if (b && b.type === 'tool_use') out.push({ name: String(b.name || ''), input: b.input || {}, failed: failed.has(b.id) });
  }
  return out;
}
function resultFailed(block, entry) {
  if (block.is_error === true) return true;
  if (entry.toolUseResult && entry.toolUseResult.interrupted === true) return true;
  const c = block.content;
  const text = typeof c === 'string' ? c : (Array.isArray(c) ? c.map(x => (x && x.text) || '').join('\n') : '');
  return /^Exit code (?!0\b)-?\d+/m.test(text);
}

// ── 诚实度闸:完成声明 ──
// 否定或将来的词要紧挨在声明前面(同一小句,中间最多隔几个副词 / 两个英文词):"还没测试通过""等部署完成后再看"不算声明,
// "A、B 等三处已修复并验证""没有问题,测试通过"算。
const NOT_YET_RE = new RegExp('(?:还没有|还没|没有|没|尚未|还未|并未|未能|未|不|无法|等到|等|待|如果|若|一旦|是否)\\s*(?:(?:完全|全部|真正|实际|能|all|fully)\\s*){0,2}$'
  + '|(?:\\b(?:not|never|to be|will be|should be|once|after|until|if|when|whether)|n[\'’]t)(?:\\s+[\\w\'’-]+){0,2}\\s*$', 'i');
// 声明后面紧跟"吗 / ?"是问句;紧跟"后 / 之后 / 以后"是在说以后的事("等 CI 测试通过后再合")。
const QUESTION_RE = /^\s*(?:了\s*)?(?:吗|[?\uff1f]|之后|以后|后(?!来))/;
// 照实标了哪里没验证 → 放行。
const SAID_UNVERIFIED_RE = /unverified|未验证|没验证|没有验证|未复核|没复核|没有复核|没有亲自|未亲自|not verified|haven['’]t verified|have not verified/i;
function claimsDone(text) {
  if (SAID_UNVERIFIED_RE.test(text)) return false;
  for (const m of text.matchAll(new RegExp(CLAIM_RE.source, CLAIM_RE.flags.replace('g', '') + 'g'))) {
    const before = text.slice(Math.max(0, m.index - 80), m.index).split(/[,.;:!?\n\uff0c\u3001\u3002\uff1b\uff1a\uff01\uff1f]/).pop().replace(/[*_`"“”「」]/g, '');
    const after = text.slice(m.index + m[0].length).replace(/^[*_`"“”「」]+/, '');
    if (!NOT_YET_RE.test(before) && !QUESTION_RE.test(after)) return true;
  }
  return false;
}

// ── 诚实度闸:把工具调用摊成按先后排的事件 { kind: 'edit' | 'look' | 'check', label, failed } ──
const INSPECT_ONLY_RE = H.inspectOnly;
const DOC_FILE_RE = H.docFile;
const EDIT_TOOL_RE = /^(Write|Edit|MultiEdit|NotebookEdit|apply_patch)$/i;
const SHELL_TOOL_RE = /^(Bash|PowerShell|exec_command|shell|shell_command|local_shell|local_shell_call)$/i; // Claude 与 Codex 的工具名
const MCP_READ_RE = /^(get|list|read|search|find|describe|fetch|query|view|show|open)_/i;
const MCP_DIAG_RE = /(^|[_-])(log|console|compile|error|test|screenshot|capture|snapshot|state|status|check|lint|build|diagnos|health|play)/i;

// heredoc 的正文是数据,不是命令:拆段前先拿掉,不然正文里的词会被当成跑过的命令。
function dropHeredocs(cmd) {
  return cmd.replace(/(?<!<)<<-?[ \t]*(['"]?)([\w.-]+)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2(?=\s|\)|$)/g, '$3');
}
function isCodeFile(t) { return !!t && !DOC_FILE_RE.test(t); }
// 重定向 / tee 的目标算不算改代码:临时目录、设备、日志、文档不算;只有变量、看不出是什么文件的也不算。
function isCodeOutput(t) {
  const f = String(t || '').replace(/\\/g, '/');
  if (!isCodeFile(f) || /\.(log|out)$/i.test(f) || /^nul$/i.test(f)) return false;
  if (/^(\/dev\/|(\/private)?\/tmp\/|%te?mp%|\$\{?(env:)?te?mp(dir)?\b)|\/appdata\/local\/temp\//i.test(f)) return false;
  return !(/[$%]/.test(f) && !/\.\w+$/.test(f));
}
// 参数里的重定向分出来:rest 是真正的参数,outs 是输出重定向的目标。
function splitRedirects(args) {
  const rest = [], outs = [];
  for (let i = 0; i < args.length; i++) {
    const { t, q } = args[i];
    if (q || !/^[<>]+(&[\d-]*)?$/.test(t)) { rest.push(t); continue; }
    if (rest.length && /^\d$/.test(rest[rest.length - 1])) rest.pop();
    if (/&[\d-]+$/.test(t)) continue;
    i++;
    if (t[0] === '>' && args[i]) outs.push(args[i].t);
  }
  return { rest, outs };
}
// sed -i / perl -i 的目标文件;不是就地改返回 null。
function inPlaceTargets(verb, rest) {
  const flag = verb === 'sed' ? /^(--in-place|-[nErsuz]*i)/ : (verb === 'perl' ? /^-[pnlaw0-9sS]*i/ : null);
  if (!flag || !rest.some(a => flag.test(a))) return null;
  const files = [];
  let script = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a) continue;                                     // BSD 的 sed -i ''
    if (/^-/.test(a)) { if (/^(-[a-zA-Z]*[eEf]|--expression|--file)$/.test(a) && !(verb === 'sed' && /E$/.test(a))) { script = true; i++; } continue; }
    if (!script) { script = true; continue; }             // 没写 -e 时第一个参数是脚本
    files.push(a);
  }
  return files;
}
function editsCode(c, rest, outs) {
  if (outs.some(isCodeOutput)) return true;
  if (c.verb === 'tee') return rest.some(a => !/^-/.test(a) && isCodeOutput(a));
  if (c.verb === 'patch') return !rest.includes('--dry-run');
  if (c.verb === 'git') return /^git apply( |$)/.test(words.canonical(c)) && !rest.some(a => /^--(check|stat|numstat|summary)$/.test(a));
  const files = inPlaceTargets(c.verb, rest);
  if (!files) return false;
  return files.length ? files.some(isCodeFile) : c.launchers.includes('xargs'); // xargs 补进来的文件名看不见,按改了代码算
}
function shellEvents(cmd, failed) {
  const out = [];
  let list = [];
  try { list = words.commands(dropHeredocs(cmd)); } catch {}
  for (const c of list) {
    let verb = c.verb, args = c.args;
    if (/^[<>]/.test(verb)) { args = [{ t: verb, q: false }].concat(args); verb = ''; }  // "&> 文件""done < 文件":这一段只有重定向
    else if (/^\$[^=]*=/.test(verb)) continue;                                            // PowerShell:$env:X='1'
    else if (/^\$/.test(verb) && args[0] && args[0].t === '=') { verb = args[1] ? words.verbName(args[1].t) : ''; args = args.slice(2); } // $x = 命令 …
    const { rest, outs } = splitRedirects(args);
    if (verb === 'apply_patch') { if (CODEX_CODE_PATCH_RE.test(cmd)) out.push({ kind: 'edit' }); }
    else if (editsCode({ ...c, verb, args }, rest, outs)) out.push({ kind: 'edit' });
    else if (verb) out.push(INSPECT_ONLY_RE.test(verb) ? { kind: 'look', label: verb } : { kind: 'check', label: cmd, failed });
  }
  return out;
}
function mcpEvent(name, failed) {
  const last = name.split('__').pop();
  return MCP_READ_RE.test(last) && !MCP_DIAG_RE.test(last) ? { kind: 'look', label: last } : { kind: 'check', label: last, failed };
}
// 其余工具(Read / Grep / 网页 / 派子代理……)不产生事件:子代理说"测试通过"没有东西核过。
function claudeEvents(tools) {
  const out = [];
  for (const { name, input, failed } of tools) {
    if (EDIT_TOOL_RE.test(name)) {
      if (failed) continue;                               // 没改成的不算改动
      // 改文档 / 配置 / 页面不算改动(2026-10-12:诚实度闸门只盯代码与引擎资产)
      const fp = typeof input.file_path === 'string' ? input.file_path : '';
      if (!(fp && DOC_FILE_RE.test(fp))) out.push({ kind: 'edit' });
    } else if (SHELL_TOOL_RE.test(name)) out.push(...shellEvents(typeof input.command === 'string' ? input.command : '', failed));
    else if (/^mcp__/i.test(name)) out.push(mcpEvent(name, failed));
  }
  return out;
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
// Codex 的调用摊成同样的事件。代码模式一次 exec 里可以先打补丁再跑命令,按 tools.xxx( 切开逐个看。
// 命令写成变量、取不出文本的按检查算(宁可少拦);codex-turn.js 不读命令结果,所以这里不判失败。
function codexEvents(calls) {
  const out = [];
  const one = (name, text) => {
    const cmds = SHELL_TOOL_RE.test(name) ? codexCommands(text) : null;
    if (cmds) out.push(...(cmds.length ? cmds.flatMap(c => shellEvents(c, false)) : [{ kind: 'check', label: name }]));
    else if (/^mcp__/i.test(name)) out.push(mcpEvent(name, false));
    // 补丁文本可能先存成变量,落在任何一段里;命令自己带的 apply_patch 上面已经算过
    if (!(cmds && cmds.some(c => /\bapply_patch\b/.test(c))) && CODEX_CODE_PATCH_RE.test(text)) out.push({ kind: 'edit' });
  };
  for (const { name, text } of calls) {
    const at = SHELL_TOOL_RE.test(name) || EDIT_TOOL_RE.test(name) || /^mcp__/i.test(name) ? [] : [...text.matchAll(/\btools\.(\w+)\s*\(/g)];
    if (!at.length) { one(name, text); continue; }
    one('', text.slice(0, at[0].index));
    at.forEach((m, i) => one(m[1], text.slice(m.index, i + 1 < at.length ? at[i + 1].index : text.length)));
  }
  return out;
}

// 事件 → 该不该拦:没改过代码、或最后一次改动之后最近的一条检查没失败 → null;否则 { failed: 失败的命令, looks: 看了一眼的命令词 }。
function honestyVerdict(events) {
  const lastEdit = events.map(e => e.kind).lastIndexOf('edit');
  if (lastEdit < 0) return null;
  const since = events.slice(lastEdit + 1);
  const check = since.filter(e => e.kind === 'check').pop();
  if (check && !check.failed) return null;
  return { failed: check ? check.label : '', looks: [...new Set(since.filter(e => e.kind === 'look').map(e => e.label))] };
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
  const isSub = SUBAGENT || input.hook_event_name === 'SubagentStop';
  if (isSub && !input.hook_event_name) input.hook_event_name = 'SubagentStop'; // er-code-rule.js 按这个字段认子代理收尾
  // 子代理和父会话 session_id 相同,计数分开(每个子代理各记各的),免得子代理放行时清掉父会话或别的子代理的计数
  const blockKey = isSub ? sid + '#' + (input.agent_id || 'sub') : sid;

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
  const on = id => { if (isSub && id !== 'lock' && id !== 'ercode') return false; const m = (G[id] && G[id].mode) || 'off'; return m === 'block' || (m === 'remind' && !active); };
  const push = (id, text) => reasons.push(G[id] && G[id].mode === 'remind' ? text + '\n' + gates.STOP_REMIND : text);

  // ① 覆盖度闸门 —— 登记过 scope 才生效。
  const openItems = on('scope') ? scope.unresolved(sid) : [];
  if (openItems.length) push('scope', coverageReason(openItems));

  // ③ 诚实度闸门 —— 有完成声明 + 本回合改了代码 + 最后一次改动之后没有没失败的检查。
  if (on('honesty') && lastText && claimsDone(lastText)) {
    const v = honestyVerdict(claudeEvents(turnTools));
    if (v) push('honesty', honestyReason(v));
  }

  // Codex 专属两道(读 rollout;解析不了就不拦)。是否续跑也拦由各自模式决定(默认 remind = 不重复追问)。
  if (host.isCodex() && (on('honesty') || on('factcheck')) && lastText) {
    const turn = readCodexTurn(input.transcript_path);
    if (turn) {
      // ③' 诚实度:同一条判断。Claude 版读不懂 rollout,这里补上。
      if (on('honesty') && claimsDone(lastText)) {
        const v = honestyVerdict(codexEvents(turn.calls));
        if (v) push('honesty', honestyReason(v));
      }
      // ④ 查证闸:交互会话里一个工具都没调就给了长答复 → 拦一次,要它回真源核对。派单(exec)和子 agent 不管。
      const interactive = turn.source !== 'exec' && turn.source !== 'subagent';
      if (on('factcheck') && interactive && turn.calls.length === 0 && lastText.length >= FACTCHECK_MIN_CHARS && !NO_CHECK_RE.test(turn.userPrompt)) {
        push('factcheck', FACTCHECK_REASON);
      }
    }
  }

  // ⑤ 持锁闸 —— 本会话拿过 Unity 锁,收尾时还挂在自己名下。默认 block:续跑(stop_hook_active)时也复查,靠下面的计数退化。
  if (on('lock')) try {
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
  if (!reasons.length) { writeBlocks(blockKey, null); process.exit(0); }

  // 退化保护:达上限、或两次之间毫无进展 → 放行,不再纠缠。
  const st = readBlocks(blockKey);
  const sig = scope.signature(sid) + '#' + reasons.length + (erOpen ? '#e' + erOpen : '');
  if (st.n >= MAX_BLOCKS || (st.n >= 2 && st.sig === sig)) {
    writeBlocks(blockKey, null);
    try { erCode.release(input, G); } catch {}
    process.exit(0);
  }

  writeBlocks(blockKey, { n: st.n + 1, sig });
  let reason = reasons.join('\n\n');
  if (st.n + 1 >= MAX_BLOCKS) reason += '\n\n(这是最后一次拦截,下次收尾会放行。若确实做不完,如实说清卡在哪、还差什么,不许把没做完的说成做完了。)';
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
} catch (e) { process.exit(0); }

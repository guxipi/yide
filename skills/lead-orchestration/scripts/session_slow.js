#!/usr/bin/env node
'use strict';
// 会话跑太久的慢审:盯谁过了一小时,拉时间账,写好给 Astra 的审计单。只读会话记录,不判断对错。
//   due   <local_id…> [--min 60]                 列出每条线跑了多久,到点没审过的标「该审」
//   watch <local_id…> [--min 60]                 后台挂着,有线到点就打印并退出(退出通知会叫醒调度)
//   order <local_id…> --out <目录> [--note "…"]  拉账、写 order.md、打印 codex 命令,并记下这些线已审
// id 也可以是 .jsonl 路径。时长 = 会话创建到现在,扣掉等勾哥的时间(他发话前的空档、点选弹窗)。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readLocalJson, writeLocalJson } = require(path.join(__dirname, '..', '..', '..', 'scripts', 'store.js'));

const STATE = 'slow-review.json';
const MIN = 60e3;
const DEFAULT_LIMIT_MIN = 60;
const POLL_MS = 60e3;
const LONG_STEP_MS = MIN;
const GAP_MS = 3 * MIN;
const REPEAT_AT = 3;
const WAIT_CMD = /\bsleep\s+\d|\bStart-Sleep\b|cargo_lock\.sh\s+(acquire|wait)|\buntil\s.+\bdo\b|\bwhile\s.+\bdo\b/s;
const SECRET = /((?:token|secret|password|passwd|api[_-]?key|authorization|bearer)["']?\s*[:=\s]\s*["']?)[^\s"']{8,}/gi;

const home = os.homedir();
const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
const ls = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const one = (s, n) => String(s || '').replace(/\s+/g, ' ').replace(SECRET, '$1***').trim().slice(0, n);
const mins = ms => (ms / MIN).toFixed(1);
const pad = n => String(n).padStart(2, '0');
const clock = t => { const d = new Date(t); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function appRecord(id) {
  const roots = [path.join(process.env.APPDATA || '', 'Claude'), path.join(localAppData, 'Claude'), path.join(home, 'Library', 'Application Support', 'Claude'),
    ...ls(path.join(localAppData, 'Claude-Data')).map(e => path.join(localAppData, 'Claude-Data', e.name))];
  for (const r of roots) for (const a of ls(path.join(r, 'claude-code-sessions'))) for (const b of ls(path.join(r, 'claude-code-sessions', a.name))) {
    const f = path.join(r, 'claude-code-sessions', a.name, b.name, id + '.json');
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  throw new Error(`找不到会话 ${id}:id 从 list_sessions 原样复制;云端和别的机器上的会话读不到`);
}
function locate(id) {
  if (id.endsWith('.jsonl')) return { id: path.basename(id, '.jsonl'), title: path.basename(id, '.jsonl'), file: id, created: 0 };
  const r = appRecord(id);
  const projects = path.join(home, '.claude', 'projects');
  const dir = ls(projects).find(e => fs.existsSync(path.join(projects, e.name, r.cliSessionId + '.jsonl')));
  if (!dir) throw new Error(`${id} 还没有会话记录`);
  return { id, title: r.title || id, file: path.join(projects, dir.name, r.cliSessionId + '.jsonl'), created: r.createdAt || 0 };
}

const textOf = c => typeof c === 'string' ? c : (c || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
const cleanText = s => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();

// 事件流:tool(起止)、in(收到的消息)、say(说的话)、end(回合结束)、compact(压缩上下文)
function events(s) {
  const ev = [], open = new Map(), bg = new Map(), seen = new Set();
  let first = '';
  for (const line of fs.readFileSync(s.file, 'utf8').split('\n')) {
    if (!line.includes('"timestamp"') || !/"type":"(user|assistant|system)"/.test(line)) continue;
    let o; try { o = JSON.parse(line); } catch { continue; } // 正在写的最后一行可能只有半截
    const t = Date.parse(o.timestamp);
    if (!t || o.isSidechain || t < s.created || (o.uuid && seen.has(o.uuid))) continue;
    if (o.uuid) seen.add(o.uuid);
    if (o.type === 'system') { if (o.subtype === 'compact_boundary') ev.push({ t, k: 'compact' }); continue; }
    if (!o.message || o.isCompactSummary) continue;
    const blocks = typeof o.message.content === 'string' ? [] : o.message.content || [];
    if (o.type === 'assistant') {
      for (const b of blocks) if (b.type === 'tool_use') {
        const i = b.input || {}, cmd = String(i.command || '');
        const x = { t, e: 0, k: 'tool', n: b.name, cmd, d: one(i.description || cmd || i.file_path || i.prompt || i.message || i.query || JSON.stringify(i), 160), file: i.file_path || '', wait: WAIT_CMD.test(cmd), bg: !!i.run_in_background };
        open.set(b.id, x); ev.push(x); if (x.bg) bg.set(b.id, x);
      }
      const say = one(textOf(o.message.content), 200);
      if (say) ev.push({ t, k: 'say', d: say });
      if (o.message.stop_reason === 'end_turn') ev.push({ t, k: 'end' });
      continue;
    }
    const results = blocks.filter(b => b.type === 'tool_result');
    for (const b of results) { const x = open.get(b.tool_use_id); if (x) { x.e = t; x.err = !!b.is_error; open.delete(b.tool_use_id); } }
    if (results.length || o.isMeta && !o.origin) continue;
    const raw = textOf(o.message.content), kind = o.origin ? o.origin.kind : (first ? 'other' : 'brief');
    const text = cleanText(raw);
    if (!first) first = text;
    let d = one(text, 200);
    if (kind === 'task-notification') { const x = bg.get((/<tool-use-id>([^<]+)/.exec(raw) || [])[1]); d = '后台任务完了:' + (x ? x.d : one((/<summary>([^<]+)/.exec(raw) || [])[1] || text, 160)); }
    ev.push({ t, k: 'in', from: kind, d });
  }
  ev.sort((a, b) => a.t - b.t);
  return { ev, first };
}

const KINDS = { work: '工具在干活', wait: '工具里干等(sleep、等锁、轮询;等的也可能是它自己开的后台任务)', model: '模型在想和写', compact: '压缩上下文', bgwait: '停着等后台任务', msgwait: '停着等别的会话或定时器', user: '停到勾哥发话才动(不计入时长)' };

function analyze(s, now) {
  const { ev, first } = events(s);
  if (!ev.length) return null;
  const spent = Object.fromEntries(Object.keys(KINDS).map(k => [k, 0]));
  const gaps = [], pts = [];
  for (const x of ev) { pts.push({ t: x.t, x }); if (x.k === 'tool' && x.e) pts.push({ t: x.e, x, close: true }); }
  pts.sort((a, b) => a.t - b.t);
  const running = new Set();
  let ended = false, prev = pts[0].t;
  const add = (t, x) => {
    const dt = t - prev; prev = t;
    if (dt <= 0) return;
    let k = 'model';
    const r = [...running];
    if (r.length) k = r.some(y => y.n === 'AskUserQuestion') ? 'user' : r.some(y => y.wait) ? 'wait' : 'work';
    else if (x && x.k === 'compact') k = 'compact';
    else if (ended) {
      k = !x || x.k !== 'in' ? 'msgwait' : x.from === 'human' ? 'user' : x.from === 'task-notification' ? 'bgwait' : 'msgwait';
      if (dt >= GAP_MS) gaps.push({ a: t - dt, b: t, k, by: x ? x.d || x.k : '还没被叫起' });
    }
    spent[k] += dt;
  };
  for (const p of pts) {
    add(p.t, p.x);
    if (p.close) { running.delete(p.x); continue; }
    if (p.x.k === 'tool') { ended = false; if (p.x.e) running.add(p.x); } // 没等到结果的调用是被中断的,或者正在跑
    else if (p.x.k === 'end') ended = true;
    else if (p.x.k === 'in') ended = false;
  }
  add(now, null);
  const start = pts[0].t;
  return { ...s, ev, first, spent, gaps, start, now, ran: now - start - spent.user, tools: ev.filter(x => x.k === 'tool' && x.e) };
}

function group(list, key) {
  const m = new Map();
  for (const x of list) { const k = key(x); if (!k) continue; const g = m.get(k) || { k, n: 0, ms: 0, err: 0 }; g.n++; g.ms += x.e - x.t; g.err += x.err ? 1 : 0; m.set(k, g); }
  return [...m.values()].sort((a, b) => b.ms - a.ms);
}
function ledger(a) {
  const row = g => `- ${g.n} 次,共 ${mins(g.ms)} 分${g.err ? `,报错 ${g.err} 次` : ''}:${g.k}`;
  const sect = (h, rows, none) => `## ${h}\n\n${rows.length ? rows.join('\n') : none || '没有。'}\n`;
  const repeat = group(a.tools, x => x.file && x.n === 'Read' ? `Read ${x.file}` : x.cmd ? one(x.cmd.replace(/\d+/g, '#'), 160) : '').filter(g => g.n >= REPEAT_AT).slice(0, 25);
  return [`# ${a.title}\n`,
    `创建 ${clock(a.start)},拉账 ${clock(a.now)},计入时长 ${mins(a.ran)} 分。压缩上下文 ${a.ev.filter(x => x.k === 'compact').length} 次。\n`,
    sect('时间花在哪(互不重叠,加起来等于全程)', Object.entries(KINDS).map(([k, n]) => `- ${n}:${mins(a.spent[k])} 分`)),
    sect('停着没动超过 3 分钟', a.gaps.map(g => `- ${clock(g.a)} 起 ${mins(g.b - g.a)} 分,${KINDS[g.k]},被叫起:${g.by}`)),
    sect('单次超过 1 分钟的工具', a.tools.filter(x => x.e - x.t >= LONG_STEP_MS).map(x => `- ${clock(x.t)} ${mins(x.e - x.t)} 分 ${x.n}${x.wait ? ' [干等]' : ''}${x.err ? ' [报错]' : ''} ${x.d}`)),
    sect('重复做的(数字不同也算同一条;并行的工具各算各的)', repeat.map(row)),
    sect('按工具合计(并行的重复计)', group(a.tools, x => x.n).slice(0, 14).map(row)),
    sect('按顺序:收到的消息和它说的话', a.ev.filter(x => x.k === 'in' || x.k === 'say').map(x => `- ${clock(x.t)} ${x.k === 'in' ? '【收到】' : ''}${x.d}`)),
    `## 派单原文\n\n${a.first.replace(SECRET, '$1***')}\n`].join('\n');
}

function orderText(list, note) {
  return `# 审计单:这些会话为什么跑了超过一小时

你是独立审计。只读,不改任何文件,不跑 Unity、编译、测试,不联网。用中文写。

## 勾哥要你回答的(原话)
「分析为什么这个 session 这么慢，有什么步骤不是必要的，有哪些地方有更 efficient 的实现方式」

## 材料
当前目录每个会话一份账:时间花在哪、停着没动的空档、单次超过一分钟的工具、重复做的事、按顺序的消息和进度话、派单原文。时间是本机时间。
账是脚本拉的,只认得出写明 sleep、等锁、轮询的干等,别的等待可能藏在工具耗时里;干等的那段如果是在等自己开的后台编译或测试,活是在跑的,不算纯浪费;可疑的数去原始记录核(很大,只用 rg 按时间或关键词取片段):
${list.map((a, i) => `- \`${fileName(a, i)}\` → \`${a.file.replace(/\\/g, '/')}\``).join('\n')}
总控现行的规矩,用来判断一步是规矩要求的还是它自己加的:\`${path.join(__dirname, '..', 'SKILL.md').replace(/\\/g, '/')}\`
${note ? `\n## 调度补充\n${note}\n` : ''}
## 每个会话按这四项答
1. 一句话:最大的原因是什么,占多少分钟。
2. 不必要的步骤:哪一步、几点、花了多久、为什么去掉不影响交付。规矩要求但你觉得不值的也列,标「要改规矩」。
3. 更快的做法:现在怎么做的、换成什么、大约省多少、代价是什么。省的是完工时间,还是只省了会话占用,分开写。工程或工具里有现成更快的入口就写出路径。
4. 它现在马上该改的一到三件事,写成能直接转发给它的话。

等别人造成的慢,写清等谁、谁本来能避免。会话之间互相等的,最后单独说一段。

## 不许
- 不许靠砍玩法、砍内容、降画面标准、跳过勾哥要的验收来省时间。
- 不许凑数:分不清就写「分不清」。每条带时刻和出处,分开写「核过」和「推测」。
- 每个会话 600 字以内。
`;
}
const fileName = (a, i) => `${pad(i + 1)}_${a.title.split('_')[0].replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40)}.md`;

function astraModel() {
  const cfg = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
  const m = /["'](gpt[\w.-]*astra[\w.-]*)["']/i.exec(fs.readFileSync(cfg, 'utf8'));
  if (!m) throw new Error(`${cfg} 里没有 Astra 的模型名,按 ai-routing 第 8 节查`);
  return m[1];
}

function parseArgs(argv) {
  const o = { ids: [], min: DEFAULT_LIMIT_MIN };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--min') o.min = Number(argv[++i]);
    else if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--note') o.note = argv[++i];
    else o.ids.push(argv[i]);
  }
  return o;
}
function status(o) {
  const done = readLocalJson(STATE, {}) || {};
  return o.ids.map(id => {
    const s = locate(id), a = analyze(s, Date.now());
    const ran = a ? a.ran : 0;
    return { id: s.id, title: s.title, ran, reviewed: done[s.id], due: !done[s.id] && ran >= o.min * MIN };
  });
}
const line = r => `${r.due ? '该审' : r.reviewed ? `已审(${clock(Date.parse(r.reviewed))})` : '未到'}  ${mins(r.ran)} 分  ${r.id}  ${r.title}`;

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const o = parseArgs(rest);
  if (!['due', 'watch', 'order'].includes(cmd) || !o.ids.length || (cmd === 'order' && !o.out)) {
    console.error('用法:session_slow.js due|watch <local_id…> [--min 60]  |  order <local_id…> --out <目录> [--note "…"]');
    process.exit(2);
  }
  if (cmd === 'due') return console.log(status(o).map(line).join('\n'));
  if (cmd === 'watch') {
    const tick = () => {
      const all = status(o), due = all.filter(r => r.due);
      if (due.length) return console.log(due.map(line).join('\n'));
      if (all.every(r => r.reviewed)) return console.log('这些线都审过了');
      setTimeout(tick, POLL_MS);
    };
    return tick();
  }
  const model = astraModel();
  const list = o.ids.map(id => analyze(locate(id), Date.now())).filter(Boolean);
  fs.mkdirSync(o.out, { recursive: true });
  list.forEach((a, i) => fs.writeFileSync(path.join(o.out, fileName(a, i)), ledger(a)));
  fs.writeFileSync(path.join(o.out, 'order.md'), orderText(list, o.note));
  const done = readLocalJson(STATE, {}) || {};
  for (const a of list) done[a.id] = new Date().toISOString();
  writeLocalJson(STATE, done);
  const dir = path.resolve(o.out).replace(/\\/g, '/');
  console.log(`codex exec -m ${model} -c model_reasoning_effort=medium --sandbox read-only --skip-git-repo-check --cd "${dir}" --output-last-message "${dir}/Astra_慢审.md" - < "${dir}/order.md" > "${dir}/run.log" 2>&1`);
}
if (require.main === module) main();
module.exports = { analyze, ledger, KINDS };

'use strict';
// 翼德 · 轮询闸(给 pre-tool-use.js 用):认出「会话在前台干等」的命令,原样改成后台跑。
//
// 为什么有它(2026-12-28 勾哥:「我需要你在 harness level 就解决轮询这个问题，一劳永逸，永久提升效率」):
// 「不写 sleep 轮询」早就写在好几份 skill 里,近 4 天主会话照样在前台等了 1861 次。靠自觉没用,改由钩子接管。
// 后台命令退出时宿主会自动叫醒会话,所以改写后会话可以先干别的,或者直接收尾这一回合。
//
// 只看命令文本里最多会睡多久,不看它在等什么:
//   - 一段循环或单独一条 sleep 最多会睡 >= limit 秒 → 算干等。几秒的动画、等编辑器起来这类短等照旧在前台。
//   - 写进文件的脚本(heredoc)、引号里的文字不算。
// 认不出的写法只会漏判。仅用 Node 内置模块。
const path = require('path');
const words = require(path.join(__dirname, 'cmd-words.js'));

const UNIT = { s: 1, m: 60, h: 3600, d: 86400 };
const COMPARE = new Set(['-ge', '-gt', '-le', '-lt', '-eq', '<', '<=']);
const LEAD = new Set(['do', 'then', 'else', 'if', 'elif', '{', '}', '!']);
const UNKNOWN_SLEEP = 5; // sleep "$n":看不出多久,按常见的轮询间隔算
const UNKNOWN_COUNT = 20; // 逐行读输入、按时钟判断的循环:有尽头,但看不出几次

function stripHeredocs(text) {
  const out = [];
  let ends = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (ends.length) { if (line.trim() === ends[0]) ends.shift(); continue; }
    ends = [...line.matchAll(/(?<!<)<<-?\s*(['"]?)([A-Za-z_]\w*)\1/g)].map(m => m[2]);
    out.push(line);
  }
  return out.join('\n');
}

function sleepSeconds(args) {
  let sum = 0;
  for (const a of args) {
    if (/^[<>]/.test(a) || a === '}') break;
    const m = /^(\d*\.?\d+)([smhd]?)$/.exec(a);
    sum += m ? Number(m[1]) * (UNIT[m[2]] || 1) : UNKNOWN_SLEEP;
  }
  return sum;
}

// for 后面列了几项:{1..30} 按展开算,其余按词数。
function listCount(items) {
  let n = 0;
  for (const it of items) {
    const m = /^\{(\d+)\.\.(\d+)\}$/.exec(it);
    n += m ? Math.abs(m[2] - m[1]) + 1 : 1;
  }
  return n;
}
function seqCount(nums) {
  const n = nums.map(Number).filter(Number.isFinite);
  if (!n.length) return Infinity;
  if (n.length === 1) return n[0];
  const step = n.length > 2 ? n[1] : 1;
  return Math.floor((n[n.length - 1] - n[0]) / (step || 1)) + 1;
}

// 一条 Bash 命令里,最长的那一处最多会睡多少秒(没写次数上限的循环是 Infinity)。
function bashWait(text, depth) {
  if ((depth || 0) > 3) return 0;
  let longest = 0;
  const loops = []; // { count, head, sleep }:head = 还没走到 do
  const add = s => {
    if (loops.length) loops[loops.length - 1].sleep += s;
    else longest = Math.max(longest, s);
  };
  for (const seg of words.split(depth ? text : stripHeredocs(text))) {
    let t = seg.map(x => x.t);
    while (t.length && LEAD.has(t[0]) && !seg[seg.length - t.length].q) {
      if (t[0] === 'do' && loops.length) loops[loops.length - 1].head = false;
      t = t.slice(1);
    }
    if (!t.length) continue;
    const top = loops[loops.length - 1];
    if (t[0] === 'for') { loops.push({ count: t[2] === 'in' && t.length > 3 ? listCount(t.slice(3)) : Infinity, head: true, sleep: 0 }); continue; }
    if (t[0] === 'while' || t[0] === 'until') { loops.push({ count: Infinity, head: true, sleep: 0 }); t = t.slice(1); }
    const cur = loops[loops.length - 1];
    if (t[0] === 'done') {
      const l = loops.pop();
      if (l) add(l.sleep ? l.sleep * l.count : 0);
      continue;
    }
    if (top && top.head && t[0] === 'seq') { top.count = seqCount(t.slice(1)); continue; }
    if (cur && cur.count === Infinity) {
      const k = t.findIndex((x, i) => COMPARE.has(x) && /^\d+$/.test(t[i + 1] || ''));
      if (k >= 0) cur.count = Number(t[k + 1]);
    }
    if (cur && cur.count === Infinity && (t[0] === 'read' || t.some(x => /\bSECONDS\b|^\+%s$/.test(x)))) cur.count = UNKNOWN_COUNT;
    const r = words.skipLaunchers(seg, seg.length - t.length);
    if (r.i >= seg.length) continue;
    const verb = words.verbName(seg[r.i].t);
    const args = seg.slice(r.i + 1);
    if (verb === 'sleep') { add(sleepSeconds(args.map(x => x.t))); continue; }
    const inner = words.shellScript(verb, args);
    if (inner === null) continue;
    let s = verb === 'powershell' || verb === 'pwsh' ? psWait(inner) : bashWait(inner, (depth || 0) + 1);
    if (r.launchers.includes('timeout')) {
      const cap = seg.slice(0, r.i).map(x => /^(\d+)([smhd]?)$/.exec(x.t)).filter(Boolean).pop();
      if (cap) s = Math.min(s, cap[1] * (UNIT[cap[2]] || 1));
    }
    if (s) add(s);
  }
  return longest;
}

// PowerShell:每条 Start-Sleep 往外找套着它的花括号,看是不是循环。
function psWait(text) {
  const s = String(text).replace(/'[^']*'|"[^"]*"/g, "''"); // 引号里的文字不算
  let longest = 0;
  for (const m of s.matchAll(/(?:^|[;{|\n(]|\bdo\b)\s*(?:Start-Sleep|sleep)\b((?:\s+-[a-z]+)?)[\s:]+(\S+)/gi)) {
    const n = parseFloat(m[2]);
    let secs = (Number.isFinite(n) ? n : UNKNOWN_SLEEP) / (/-m/i.test(m[1]) ? 1000 : 1);
    let open = 0;
    for (let i = m.index + (m[0][0] === '{' ? 0 : -1); i >= 0; i--) {
      if (s[i] === '}') open++;
      else if (s[i] === '{' && open-- === 0) { open = 0; secs *= psLoopCount(s.slice(0, i), s.slice(i)); }
    }
    longest = Math.max(longest, secs);
  }
  return longest;
}
function psLoopCount(before, body) {
  const each = /(?:(\d+)\.\.(\d+)\s*\|\s*)?(?:%|ForEach-Object|foreach\s*\([^{}]*\))\s*$/i.exec(before);
  if (each) {
    const r = /(\d+)\.\.(\d+)/.exec(each[0]);
    return r ? Math.abs(r[2] - r[1]) + 1 : UNKNOWN_COUNT;
  }
  const loop = /\b(while|for)\s*\([^{}]*\)\s*$/i.exec(before);
  if (!loop && !/\bdo\s*$/i.test(before)) return 1;
  const text = (loop ? loop[0] : '') + body;
  const lt = /-(?:lt|le|gt|ge)\s+(\d+)\b/i.exec(text);
  if (lt) return Number(lt[1]);
  return /Get-Date|Elapsed|AddSeconds|AddMinutes/i.test(text) ? UNKNOWN_COUNT : Infinity;
}

function longestWait(tool, command) {
  if (typeof command !== 'string' || !/sleep/i.test(command)) return 0;
  try { return tool === 'PowerShell' ? psWait(command) : bashWait(command); } catch { return 0; }
}

// 返回 null(不管)或 { deny }(同一条原样再提交就不再拦)或 { updatedInput, note }。
// 子 agent 不管:它自己等不占主会话,而且前台子 agent 一结束,它起的后台命令会被一起停掉。
function check(input, G, host, { remindOnce, hash }) {
  const conf = G.wait || {};
  const tool = input.tool_name, ti = input.tool_input || {};
  if (!conf.mode || conf.mode === 'off' || host.isCodex() || input.agent_id) return null;
  if ((tool !== 'Bash' && tool !== 'PowerShell') || ti.run_in_background) return null;
  if (process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS === '1') return null;
  const secs = longestWait(tool, ti.command);
  if (!(secs >= conf.seconds)) return null;

  // 等的就是本会话自己的后台任务:它退出时宿主本来就会通知,再挂一条去看它是多余的。
  const sid = typeof input.session_id === 'string' ? input.session_id : '';
  const own = sid && ti.command.replace(/\\/g, '/').match(new RegExp(sid + '/tasks/([\\w-]+)\\.output'));
  if (own && remindOnce(sid, 'wait|' + own[1])) {
    return { deny: `🗡️ 翼德轮询闸:后台任务 ${own[1]} 退出时会自动叫醒你,不用去看它的输出文件。现在去做不依赖它的活;没有别的活就直接收尾这一回合。` +
      '确实要在它退出之前等到某一行输出,原样再提交一次,会改成后台等。' };
  }
  // 后台命令不认 timeout 参数(12-28 实测),没写上限的循环挪过去,等的东西不来就会一直挂着,会话也不会醒。
  if (secs === Infinity && remindOnce(sid, 'wait|' + hash(ti.command))) {
    return { deny: '🗡️ 翼德轮询闸:这条在前台干等,而且循环没写次数上限。改成带上限的,用 run_in_background: true 发一次:' +
      '`for i in $(seq 60); do <条件> && echo OK && exit 0; sleep 10; done; echo TIMEOUT; exit 1`。条件到了或者到点都会自动叫醒你,这段时间去做不依赖它的活,没有就直接收尾这一回合。' };
  }
  return {
    updatedInput: Object.assign({}, ti, { run_in_background: true }),
    note: '🗡️ 翼德轮询闸:这条命令是在等,已经原样改成后台跑,条件到了会自动叫醒你。现在去做不依赖它的活;没有别的活就直接收尾这一回合。不要再发命令去看它好了没有。',
  };
}

// 收尾时有没有还在跑、会叫醒会话的后台命令(Stop 输入里的 background_tasks)。只认在等或在用编辑器的,常驻的 dev server 不算。
function pendingWake(tasks) {
  if (!Array.isArray(tasks)) return false;
  return tasks.some(t => t && t.status === 'running' && typeof t.command === 'string' &&
    (longestWait('Bash', t.command) > 0 || /\bunity\b|cargo_lock|unity_lock/i.test(t.command)));
}

module.exports = { check, longestWait, pendingWake, stripHeredocs };

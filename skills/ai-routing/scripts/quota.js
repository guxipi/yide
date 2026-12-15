#!/usr/bin/env node
// 翼德 · 看 codex 和 Gemini(agy)现在的额度。Claude 的额度脚本读不到,用桌面 app 的 get_usage 工具看。
//   node quota.js            当前读数
//   node quota.js --history  另外按模型统计近 21 天 codex 每单的耗时、token 和吃掉的周额度
// codex 的读数取自 ~/.codex/sessions 里最新一条带 rate_limits 的会话记录,是「上一次跑 codex 时」的数,
// 不是此刻的;隔了几天没跑就先跑一单再看。rollout 格式不是稳定接口,解析不了就如实说读不到。
// 仅用 Node 内置模块。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function agy() {
  const bin = process.env.AGY_BIN || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'));
  if (!bin || !fs.existsSync(bin)) return 'Gemini(agy):没装';
  const r = spawnSync(bin, ['usage'], { encoding: 'utf8', timeout: 30000 });
  const line = (r.stdout || '').split(/\r?\n/).find(l => /Remaining/i.test(l));
  if (!line) return `Gemini(agy):读不到(${(r.stderr || r.stdout || '').trim().slice(0, 120)})`;
  const [name, , pct, reset] = line.split('\t');
  return `Gemini(agy):${name} 周额度剩 ${pct},${reset ? reset.slice(0, 16).replace('T', ' ') + ' UTC 重置' : ''}`;
}

function rollouts(days) {
  const root = path.join(os.homedir(), '.codex', 'sessions');
  const out = [];
  if (!fs.existsSync(root)) return out;
  const since = Date.now() - days * 864e5;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^rollout-.*\.jsonl$/.test(e.name)) {
        const st = fs.statSync(p);
        if (st.mtimeMs >= since && st.size < 80e6) out.push({ p, m: st.mtimeMs });
      }
    }
  })(root);
  return out.sort((a, b) => b.m - a.m);
}

function parse(fp) {
  const r = { model: null, effort: null, source: null, first: null, last: null, tok: null, pFirst: null, pLast: null, rl: null, rlTs: null };
  for (const l of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    const p = j.payload || {};
    const t = Date.parse(j.timestamp);
    if (t) { r.first = r.first || t; r.last = t; }
    if (j.type === 'session_meta') { const s = p.source || p.originator; r.source = s && typeof s === 'object' ? 'subagent' : String(s || ''); }
    if (j.type === 'turn_context') { if (p.model) r.model = p.model; if (p.effort) r.effort = p.effort; }
    const info = p.info || null;
    if (p.type === 'token_count' && info && info.total_token_usage) r.tok = info.total_token_usage;
    const rl = p.rate_limits || (info && info.rate_limits);
    if (rl && rl.primary) { if (r.pFirst === null) r.pFirst = rl.primary.used_percent; r.pLast = rl.primary.used_percent; r.rl = rl; r.rlTs = j.timestamp; }
  }
  return r;
}

function codexNow(files) {
  for (const f of files.slice(0, 40)) {
    const r = parse(f.p);
    if (!r.rl) continue;
    const pr = r.rl.primary;
    const win = pr.window_minutes >= 10080 ? '周' : `${Math.round(pr.window_minutes / 60)} 小时`;
    const reset = pr.resets_at ? new Date(pr.resets_at * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC 重置' : '';
    const sec = r.rl.secondary ? `;第二窗口已用 ${r.rl.secondary.used_percent}%` : '';
    return `codex(${r.rl.plan_type || '?'}):${win}额度已用 ${pr.used_percent}%${sec},${reset}(读数时间 ${String(r.rlTs).slice(0, 16).replace('T', ' ')} UTC)`;
  }
  return 'codex:近期会话里没有额度读数';
}

function history(files) {
  const by = {};
  for (const f of files) {
    const r = parse(f.p);
    if (!r.model || !r.tok || r.source !== 'exec') continue;
    const k = `${r.model} / ${r.effort || '?'}`;
    (by[k] = by[k] || []).push(r);
  }
  const med = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
  const lines = ['', 'codex exec 近 21 天(每单 = 一次 codex exec):'];
  for (const [k, a] of Object.entries(by).sort((x, y) => y[1].length - x[1].length)) {
    const d = a.filter(r => r.pFirst !== null && r.pLast >= r.pFirst).map(r => r.pLast - r.pFirst);
    const sum = d.reduce((s, x) => s + x, 0);
    lines.push(`  ${k.padEnd(28)} ${String(a.length).padStart(4)} 单 · 中位 ${med(a.map(r => (r.last - r.first) / 6e4)).toFixed(1)} 分钟 · 中位 ${(med(a.map(r => ((r.tok.input_tokens || 0) - (r.tok.cached_input_tokens || 0) + (r.tok.output_tokens || 0)) / 1e3))).toFixed(0)}k token · 平均每单吃周额度 ${d.length ? (sum / d.length).toFixed(2) : '?'}%`);
  }
  return lines.join('\n');
}

const files = rollouts(21);
console.log(codexNow(files));
console.log(agy());
console.log('Claude:脚本读不到,用 get_usage 工具(桌面 app)看周额度。');
if (process.argv.includes('--history')) console.log(history(files));

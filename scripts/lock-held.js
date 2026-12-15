#!/usr/bin/env node
// 持锁闸(给 stop-audit.js 用):本会话拿过 Unity 的编译锁 / Play 锁,收尾时锁还挂在自己名下 → 报出来。
//
// 为什么有它(2026-12-15 勾哥):以前靠「拿锁、干活、放锁写在同一条命令链里」防僵尸锁,结果每次占编辑器
// 被一条命令的时长卡死(近三周 Play 锁中位 2.7 分钟),一轮验收拆成十几趟排队。现在允许一个回合内跨多条
// 命令持锁,僵尸锁改由这道闸兜:回合要结束了锁还在自己名下,就拦下来让它收干净再走。
//
// 只拦不放:自动删锁文件时编辑器可能还在 Play,下一条线会进到别人的 Play 里。
// 安全模型:认不出 owner、找不到工程、读不了锁,一律当没持锁(只会漏拦,不会误拦)。仅用 Node 内置模块。
'use strict';
const fs = require('fs');
const path = require('path');

const NAME = '[A-Za-z0-9_.\\-]+';
const SH_CALL_RE = /cargo_lock\.sh["']?\s+(acquire|phase)\b/;
const SH_OWNER_RE = new RegExp('\\bOWNER=["\']?(' + NAME + ')', 'g');
const PS_CALL_RE = /unity_lock\.ps1["']?\s+(acquire|phase)\b/i;
const PS_OWNER_RE = new RegExp('-Owner\\s+["\']?(' + NAME + ')', 'gi');
// 命令里出现的工程根:`cd <路径>`,或 `<路径>/Tools/cargo_lock.sh`。
const CD_RE = /\bcd\s+(?:\/d\s+)?("[^"]+"|'[^']+'|[^\s;&|]+)/g;
const TOOL_PATH_RE = /("[^"]+|'[^']+|[^\s;&|"']+)[\\/]Tools[\\/](?:cargo_lock\.sh|unity_lock\.ps1)/g;

// Git Bash 的 /f/x → F:/x;其余原样。
function toWinPath(p) {
  const s = String(p || '').replace(/^["']|["']$/g, '');
  const m = /^\/([a-zA-Z])\/(.*)$/.exec(s);
  return m ? m[1].toUpperCase() + ':/' + m[2] : s;
}

function commandsOf(entries) {
  const out = [];
  for (const e of entries || []) {
    const c = e && e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of c) {
      if (!b || b.type !== 'tool_use' || !/^(Bash|PowerShell)$/i.test(String(b.name || ''))) continue;
      const cmd = b.input && typeof b.input.command === 'string' ? b.input.command : '';
      if (cmd) out.push(cmd);
    }
  }
  return out;
}

// 本会话用过哪些 owner 名拿锁(只算 acquire / phase;替别人 release 僵尸锁的总控不算持有人)。
function ownersAndRoots(commands, cwd) {
  const owners = new Set();
  const roots = new Set();
  if (cwd) roots.add(toWinPath(cwd));
  for (const extra of String(process.env.YIDE_UNITY_ROOTS || '').split(path.delimiter)) if (extra) roots.add(toWinPath(extra));
  for (const cmd of commands) {
    const sh = SH_CALL_RE.test(cmd), ps = PS_CALL_RE.test(cmd);
    if (!sh && !ps) continue;
    let m;
    if (sh) { SH_OWNER_RE.lastIndex = 0; while ((m = SH_OWNER_RE.exec(cmd))) owners.add(m[1]); }
    if (ps) { PS_OWNER_RE.lastIndex = 0; while ((m = PS_OWNER_RE.exec(cmd))) owners.add(m[1]); }
    CD_RE.lastIndex = 0; while ((m = CD_RE.exec(cmd))) roots.add(toWinPath(m[1]));
    TOOL_PATH_RE.lastIndex = 0; while ((m = TOOL_PATH_RE.exec(cmd))) roots.add(toWinPath(m[1]));
  }
  return { owners, roots };
}

function readLock(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && typeof j.owner === 'string' ? j : null; } catch { return null; }
}

// 返回本会话名下还挂着的锁:[{ kind, owner, since, eta, note, root }]
function heldLocks(entries, cwd) {
  const { owners, roots } = ownersAndRoots(commandsOf(entries), cwd);
  if (!owners.size) return [];
  const held = [];
  const seen = new Set();
  for (const root of roots) {
    for (const kind of ['play', 'compile']) {
      const file = path.join(root, 'Library', 'cargo_' + kind + '.lock');
      const key = path.resolve(file).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const j = readLock(file);
      if (j && owners.has(j.owner)) held.push({ kind, owner: j.owner, since: j.since || '', eta: j.eta || '', note: j.note || '', root });
    }
  }
  return held;
}

function reason(held) {
  let msg = '🗡️ 翼德审计(持锁):这一回合要结束了,你名下还挂着 Unity 的锁,回合一结束它就没人管,别的线全排在后面:\n';
  for (const h of held) msg += `- ${h.kind} 锁 owner=${h.owner} since=${h.since}${h.note ? ' :: ' + String(h.note).slice(0, 80) : ''}\n`;
  return msg +
    '二选一:这一轮验收还没跑完就接着跑完(每条命令用 `cargo_lock.sh phase` 续 eta);' +
    '跑完了或者这一回合确实做不下去,就把游戏带回能安全停的状态、stop Play、' +
    '`OWNER=<名> Tools/cargo_lock.sh release <play|compile>`,回读锁文件确认没了再收尾。' +
    '不许带着锁停下来等人回话。';
}

module.exports = { heldLocks, reason, ownersAndRoots, commandsOf, toWinPath };

#!/usr/bin/env node
// 翼德 · 项目记忆目录定位(memory-bridge / session-start / install-codex 共用,只此一处)。
//
// 为什么:项目在 settings 里设了 autoMemoryDirectory 时,Claude Code 读那个目录;
//   以前这里只按 slug 找 ~/.claude/projects/<slug>/memory/,Codex 就读到旧的默认目录(或什么都没有),
//   两边记忆悄悄分叉。现在统一按下面的顺序找,并把"读的是哪、从哪来、哪天更新"交给调用方说出来。
// 顺序:
//   1) 从 cwd 向上,最近一个目录的 .claude/settings.local.json,再 .claude/settings.json 里的 autoMemoryDirectory
//      (走到用户主目录时跳过:~/.claude/settings.json 是用户级,不当项目文件)
//   2) 用户级 ~/.claude/settings.json 的 autoMemoryDirectory
//   3) 默认位置:~/.claude/projects/<slug>/memory/(slug 查找原样从 memory-bridge.js 搬来;YIDE_CLAUDE_PROJECTS 可覆盖)
// 不读 policy / managed settings 和 --settings(hook 看不到)。
// 值的写法:开头 ~ 展开成主目录;相对路径按 settings 文件所属目录(项目根 / 主目录)解析。
// 配了目录但里面还没有 MEMORY.md 也照样返回,让调用方明说"配了但是空的",不偷偷换成别的记忆。
// 安全模型:绝不抛异常;settings 读不了 / JSON 坏了就跳过。仅用 Node 内置模块。
//
//   node scripts/memory-dir.js [cwd]   打印解析结果(装机后用来确认会话会读哪份记忆)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_SOURCE = '默认位置';

function projectsDir() {
  return process.env.YIDE_CLAUDE_PROJECTS || path.join(os.homedir(), '.claude', 'projects');
}

function slugOf(p) { return String(p).replace(/[^A-Za-z0-9]/g, '-'); }

// 默认位置:cwd 向上逐级按 slug 找,返回 { dir, root }。(原 memory-bridge.js 的 findMemory,逻辑不变)
function findBySlug(cwd) {
  const PROJECTS = projectsDir();
  let names;
  try { names = fs.readdirSync(PROJECTS); } catch { return null; }
  const byLower = new Map(names.map(n => [n.toLowerCase(), n]));
  let cur = path.resolve(cwd);
  for (;;) {
    const hit = byLower.get(slugOf(cur).toLowerCase());
    if (hit) {
      const dir = path.join(PROJECTS, hit, 'memory');
      if (fs.existsSync(path.join(dir, 'MEMORY.md'))) return { dir, root: cur };
    }
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

// 读一个 settings 文件里的 autoMemoryDirectory;没有 / 读不了 / 坏 JSON / 非字符串 → null。容忍 UTF-8 BOM。
function settingValue(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const v = JSON.parse(raw).autoMemoryDirectory;
    return (typeof v === 'string' && v.trim()) ? v.trim() : null;
  } catch { return null; }
}

// ~ 展开 + 相对路径按 base 解析
function expand(v, base) {
  let p = v;
  if (p === '~') p = os.homedir();
  else if (/^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2));
  return path.resolve(base, p);
}

function samePath(a, b) {
  const n = p => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
}

// MEMORY.md 最后修改日(本地时间 YYYY-MM-DD);没有就 null
function memoryMtime(dir) {
  try {
    const d = fs.statSync(path.join(dir, 'MEMORY.md')).mtime;
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  } catch { return null; }
}

// 返回 { dir, root, source, mtime } 或 null。绝不抛异常。
function resolveMemory(cwd) {
  try {
    const start = path.resolve(cwd || process.cwd());
    const home = os.homedir();
    let cur = start;
    for (;;) {
      if (!samePath(cur, home)) {
        for (const name of ['settings.local.json', 'settings.json']) {
          const v = settingValue(path.join(cur, '.claude', name));
          if (v) { const dir = expand(v, cur); return { dir, root: cur, source: `${name} 的 autoMemoryDirectory`, mtime: memoryMtime(dir) }; }
        }
      }
      const up = path.dirname(cur);
      if (up === cur) break;
      cur = up;
    }
    const uv = settingValue(path.join(home, '.claude', 'settings.json'));
    if (uv) { const dir = expand(uv, home); return { dir, root: start, source: '用户级 settings.json 的 autoMemoryDirectory', mtime: memoryMtime(dir) }; }
    const hit = findBySlug(start);
    if (hit) return { dir: hit.dir, root: hit.root, source: DEFAULT_SOURCE, mtime: memoryMtime(hit.dir) };
  } catch {}
  return null;
}

module.exports = { resolveMemory, findBySlug, slugOf, projectsDir, DEFAULT_SOURCE };

if (require.main === module) {
  const mem = resolveMemory(process.argv[2] || process.cwd());
  if (!mem) {
    process.stdout.write(`没找到项目记忆:没有 autoMemoryDirectory 设置,默认位置(${projectsDir()} 下按 slug)也没有 MEMORY.md。\n`);
  } else {
    process.stdout.write(`记忆目录:${mem.dir}\n来源:${mem.source}\n` +
      (mem.mtime ? `MEMORY.md 最后更新:${mem.mtime}\n` : '⚠ 这个目录里没有 MEMORY.md(配了但是空的,或同步盘没挂上)\n'));
  }
}

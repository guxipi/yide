'use strict';
// 翼德 · 闸门配置:pre-tool-use.js / stop-audit.js 的阈值、关键词正则和闸门模式都从这里取,不再写死在脚本里。
//
// 两层:
//   1) scripts/gate-defaults.json —— 随插件发的默认值(就是以前脚本里的常量,原样搬出)。
//   2) <大脑>/.meta/gates.json —— 可选的覆盖文件,只写想改的键,例如 {"scope":{"mode":"remind"},"rewrite":{"lines":100}}。
// 合并:按闸门 id 逐键覆盖,覆盖文件里的值优先;默认里没有的键一律忽略。
//
// 格式:
//   - 顶层 maxBlocks(Stop 连续硬拦上限)、maxList(覆盖度闸 reason 里最多列几条):正整数。
//   - 每个闸门 id(lock / rewrite / skill / scope / honesty / factcheck / ercode / wait)一个对象,mode 为 "block" | "remind" | "off"。
//   - irreversible(不可撤销操作)没有总 mode,分两类各管各的:{"secrets":{"mode":…},"destructive":{"mode":…}},
//     覆盖时只写要改的那一类,例如 {"irreversible":{"destructive":{"mode":"off"}}}。规则本身在 irreversible-defaults.json。
//   - 数字阈值:非负有限数。
//   - 正则:{"source": "<JS 正则源码,反斜杠按 JSON 转义写两遍>", "flags": "i"};覆盖时也可只写一个字符串,flags 沿用默认。
//     honesty.verifyCmd 例外地从每段命令的开头匹配(stop-audit.js 先拆段、剥外壳,引号里的参数不算),写的时候不用加 ^。
//   - ercode(ER 代码规矩,见 er-code-rule.js)一个 mode 管改之前、改之后、收尾三处。
//   - wait(轮询闸,见 wait-gate.js):seconds = 前台最多会睡到多少秒才改成后台跑;mode 只分 off 和开着。
// 容错:覆盖文件缺失/读不了/不是合法 JSON → 全用默认;单个正则编译不过、数字不合法 → 只这一项回落默认;
//   mode 不合法 → 回落默认 mode。默认文件本身读不了(装坏了)→ 所有闸门当 off(只会漏拦,不会误拦)。永不抛错。
// 仅用 Node 内置模块。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { brainDir } = require(path.join(__dirname, 'lib.js'));
const { readLocalJson, writeLocalJson } = require(path.join(__dirname, 'store.js'));

const MODES = ['block', 'remind', 'off'];
const DEFAULTS_FILE = path.join(__dirname, 'gate-defaults.json');
function overrideFile() { return path.join(brainDir(), '.meta', 'gates.json'); }

function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function isReSpec(v) { return isObj(v) && typeof v.source === 'string'; }
function compile(spec) {
  try { return new RegExp(spec.source, typeof spec.flags === 'string' ? spec.flags : ''); } catch { return null; }
}
function readJson(file) {
  try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); return isObj(o) ? o : null; } catch { return null; }
}

// 一个字段:默认值 d,覆盖值 o(可能是 undefined)。返回编译好的值。
function field(key, d, o) {
  if (isObj(d) && !isReSpec(d)) { // 子闸门(irreversible.secrets 这类):同样逐键合并
    const oo = isObj(o) ? o : {};
    const g = {};
    for (const k of Object.keys(d)) g[k] = field(k, d[k], oo[k]);
    return g;
  }
  if (isReSpec(d)) {
    const base = compile(d);
    let spec = null;
    if (typeof o === 'string') spec = { source: o, flags: d.flags };
    else if (isReSpec(o)) spec = { source: o.source, flags: typeof o.flags === 'string' ? o.flags : d.flags };
    const re = spec ? compile(spec) : null;
    return re || base;
  }
  if (key === 'mode') return MODES.includes(o) ? o : (MODES.includes(d) ? d : 'off');
  if (typeof d === 'number') return (typeof o === 'number' && Number.isFinite(o) && o >= 0) ? o : d;
  return d;
}

function load() {
  const out = { maxBlocks: 3, maxList: 8 };
  try {
    const defs = readJson(DEFAULTS_FILE);
    if (!defs) return offAll(out);
    const over = readJson(overrideFile()) || {};
    for (const k of ['maxBlocks', 'maxList']) {
      const d = typeof defs[k] === 'number' ? defs[k] : out[k];
      const o = over[k];
      out[k] = (Number.isInteger(o) && o >= 1) ? o : d;
    }
    for (const id of Object.keys(defs)) {
      if (!isObj(defs[id])) continue;
      const o = isObj(over[id]) ? over[id] : {};
      const g = {};
      for (const key of Object.keys(defs[id])) g[key] = field(key, defs[id][key], o[key]);
      if (!g.mode && !Object.keys(g).some(k => isObj(g[k]) && 'mode' in g[k])) g.mode = 'off';
      out[id] = g;
    }
    return out;
  } catch { return offAll(out); }
}
function offAll(out) {
  for (const id of ['lock', 'rewrite', 'skill', 'scope', 'honesty', 'factcheck', 'ercode', 'wait']) out[id] = { mode: 'off' };
  out.irreversible = { secrets: { mode: 'off' }, destructive: { mode: 'off' } };
  return out;
}

// 提醒模式的附加句。Stop:回应后可以收尾;PreToolUse:原样再提交就放行。
const STOP_REMIND = '(这是提醒,不是硬拦:回应这一条之后可以直接收尾,本回合不会再拦。)';
const PRE_REMIND = '(这是提醒,不是硬拦:看过之后原样再提交同一个调用就会放行。)';

// PreToolUse 提醒模式的"只拦一次"状态,存在本机私有目录(~/.yide-local,不同步)。
// 返回 true = 这次要拦(第一次);false = 已提醒过、或拿不到会话 id / 状态写不进去 → 放行。
const REMIND_FILE = 'gate-reminders.json';
function remindOnce(sid, key) {
  try {
    if (!sid || typeof sid !== 'string') return false;
    const k = sid + '|' + key;
    let all = readLocalJson(REMIND_FILE, {});
    if (!isObj(all)) all = {};
    if (all[k]) return false;
    all[k] = Date.now();
    const keys = Object.keys(all);
    if (keys.length > 200) { const trimmed = {}; for (const x of keys.slice(-200)) trimmed[x] = all[x]; all = trimmed; }
    return writeLocalJson(REMIND_FILE, all) === true;
  } catch { return false; }
}
function hash(text) {
  try { return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 16); } catch { return ''; }
}

module.exports = { load, remindOnce, hash, overrideFile, MODES, STOP_REMIND, PRE_REMIND, REMIND_FILE };

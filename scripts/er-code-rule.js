'use strict';
// 翼德 · ER 代码规矩:改 ER 游戏代码时,改之前先查能力地图、改之后点出没名字的数和注释、收尾时清点有没有清掉。
//   pre-tool-use.js 调 preCheck,post-tool-use.js 调 postCheck,stop-audit.js 调 stopCheck / release。
// 规矩正文不在这里:只指路到 ER 仓自己的 .claude/skills/er-reuse-first/。只查数字和注释;
//   有没有重复造轮子、断线重试对不对,脚本判断不了,靠文字提醒和收尾交代。
// 只对带 er-reuse-first skill 的项目里 Assets/Scripts、CloudCode/src 下的 .cs 生效,别处一律不出声。
// 配置在 gate-defaults.json 的 ercode;关掉:.meta/gates.json 写 {"ercode":{"mode":"off"}}。
// 任何异常由调用方吞掉放行:只会漏拦,不会误拦。仅用 Node 内置模块。
const fs = require('fs');
const path = require('path');
const { readLocalJson, writeLocalJson } = require(path.join(__dirname, 'store.js'));
const host = require(path.join(__dirname, 'host.js'));
const { readCodexTurn, readTail } = require(path.join(__dirname, 'codex-turn.js'));
const gates = require(path.join(__dirname, 'gates.js'));

const SKILL_DIR = '.claude/skills/er-reuse-first';
const STATE = 'er-code.json';
const MAX_SESSIONS = 30;
const MAX_ITEMS = 300;
const LIST = 8;          // PostToolUse 一次最多列几条
const LINE_MAX = 2000;    // 比这长的行不查数字(正则会很慢)
const TEXT_MAX = 500;     // 比这长的行不报、不记进状态
const DETAIL_MAX = 60;
const TRANSCRIPT_MAX = 20 * 1024 * 1024;
const LABEL = { num: '没名字的数', comment: '注释' };

// ── 哪些文件算 ER 游戏代码 ──
function erRoot(file) {
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, SKILL_DIR, 'SKILL.md'))) return d;
    if (path.dirname(d) === d) return null;
  }
}
// 相对 ER 项目根的路径(统一成 /);不是 ER 代码文件返回 null。
function erRel(file) {
  if (typeof file !== 'string' || !/\.cs$/i.test(file) || /\.g\.cs$/i.test(file)) return null;
  const root = erRoot(file);
  if (!root) return null;
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (!/^(Assets\/Scripts|CloudCode\/src)\//i.test(rel)) return null;
  if (rel.split('/').some(s => /^generated$/i.test(s) || s.endsWith('~'))) return null;
  return rel;
}
function isErCode(file) { return erRel(file) !== null; }
function isTest(file) {
  return /(^|\/)Tests?\/|Tests?\.[cC][sS]$/.test(erRel(file) || String(file).replace(/\\/g, '/'));
}

// ── 源码扫描:注释和字符串内容抹成空格(长度和换行不变),顺带记下每条注释 ──
// 字符串从 i 开始(可带 $ @ 前缀),返回结束位置(不含);不是字符串返回 -1。插值花括号里可以再套字符串。
function stringEnd(s, i) {
  let j = i, verbatim = false, interp = false;
  while (s[j] === '$' || s[j] === '@') { if (s[j] === '@') verbatim = true; else interp = true; j++; }
  if (s[j] !== '"') return -1;
  if (s.startsWith('"""', j)) {                       // 原始字符串:同样多的引号收尾
    let n = 0; while (s[j + n] === '"') n++;
    const end = s.indexOf('"'.repeat(n), j + n);
    return end < 0 ? s.length : end + n;
  }
  let depth = 0;
  for (j++; j < s.length; j++) {
    const c = s[j];
    if (c === '\n' && !verbatim) return j;            // 没收尾的普通字符串:到行尾为止
    if (depth) {
      const e = /["$@]/.test(c) ? stringEnd(s, j) : -1;
      if (e > 0) { j = e - 1; continue; }
      if (c === '{') depth++; else if (c === '}') depth--;
      continue;
    }
    if (c === '\\' && !verbatim) { j++; continue; }
    if (c === '"') { if (verbatim && s[j + 1] === '"') { j++; continue; } return j + 1; }
    if (interp && c === '{') { if (s[j + 1] === '{') j++; else depth = 1; }
  }
  return s.length;
}
function scan(source) {
  const comments = [];
  let out = '', i = 0, line = 1, lineStart = true;
  const blank = end => {                              // 把 [i, end) 抹成空格
    const seg = source.slice(i, end);
    out += seg.replace(/[^\r\n]/g, ' ');
    line += (seg.match(/\n/g) || []).length;
    i = end;
  };
  const eol = () => { const e = source.indexOf('\n', i); return e < 0 ? source.length : e; };
  while (i < source.length) {
    const c = source[i];
    if (c === '\n') { out += c; i++; line++; lineStart = true; continue; }
    if (lineStart && c === '#') { blank(eol()); continue; }                     // 预处理行
    const first = lineStart;
    if (!/\s/.test(c)) lineStart = false;
    const two = source.substr(i, 2);
    if (two === '//' || two === '/*') {
      let end = two === '//' ? eol() : source.indexOf('*/', i + 2);
      if (two === '/*') end = end < 0 ? source.length : end + 2;
      const text = source.slice(i, end).trim();
      const start = line;
      blank(end);
      comments.push({ line: start, endLine: line, text, whole: first && two === '//' });
      continue;
    }
    if (c === '"' || c === '$' || c === '@') {
      const end = stringEnd(source, i);
      if (end > 0) { blank(end); continue; }
    }
    if (c === "'") {
      const m = /^'(?:\\[^\n]|[^'\\\n])[^'\n]{0,8}'/.exec(source.substr(i, 12));
      if (m) { blank(i + m[0].length); continue; }
    }
    out += c; i++;
  }
  return { masked: out, comments };
}

// ── lint:没名字的数 + 注释 ──
const NUM_RE = /(?<![\w.])(?:0[xX][0-9a-fA-F_]+[uUlL]{0,2}|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[fFdDmMuUlL]{0,2})(?!\w)|(?<![\w.)\]])\.\d[\d_]*(?:[eE][+-]?\d+)?[fFdDmM]?(?!\w)/g;
const NOT_TYPE = /^(return|else|await|yield|throw|new|in|is|as|case|goto|out|ref)$/;
// 工具要读的标记;ui-truth 是 ER 的界面审计工具读的
const TOOL_MARK = /yide-ok|yide-disable|ui-truth|ReSharper|noinspection|NOLINT|nolint|pragma|SPDX|Copyright|<auto-generated/;
const DECL = /^(public|internal|protected|private|static|abstract|sealed|partial|override|virtual|async|class|struct|interface|enum|record|namespace)\b/;
// 带访问修饰的字段直接 new 一个只装字面量的值(颜色、向量):值已经有名字了
const NAMED_FIELD = /^\s*(?:(?:public|private|protected|internal|static|readonly)\s+)+[\w<>[\]?.]+\s+\w+\s*=\s*new\b\s*[\w.]*\s*\([-\w\s.,]*\)\s*;/;
// 自动属性的初值、表达式体成员的值:名字就在同一行
const AUTO_PROP = /\{[^{}]*\b(?:get|set|init)\b[^{}]*\}\s*=\s*$/;
const MEMBER = /^\s*(?:public|private|protected|internal|static|virtual|abstract|sealed|override)\b/;
const OK_NUMBER = /^(0|1|2|100|0\.5)$/;

function normalNumber(raw) {
  const s = raw.replace(/_/g, '');
  return String(Number(/^0x/i.test(s) ? s.replace(/[uUlL]+$/, '') : s.replace(/[fFdDmMuUlL]+$/, '')));
}
// 本来就在给数起名字的地方:enum 花括号内;const / static readonly 从声明到它自己的分号(多行的表也算)。
function namedRanges(masked) {
  const out = [];
  const close = (from, stopAtSemi) => {
    let d = 0;
    for (let i = from; i < masked.length; i++) {
      const c = masked[i];
      if ('{(['.includes(c)) d++;
      else if ('})]'.includes(c)) { d--; if (d < 0 || (d === 0 && !stopAtSemi)) return i; }
      else if (stopAtSemi && c === ';' && d === 0) return i;
    }
    return masked.length;
  };
  for (const m of masked.matchAll(/\benum\s+\w+[^{};]*\{/g)) out.push([m.index, close(m.index + m[0].length - 1, false)]);
  for (const m of masked.matchAll(/\b(?:const|static\s+readonly)\s[^={};()]*=(?!>)/g)) out.push([m.index, close(m.index + m[0].length, true)]);
  return out;
}
// 行首连续的 [特性] 到第几列为止。
function attrEnd(m) {
  let i = m.search(/\S/), end = 0;
  while (i >= 0 && m[i] === '[') {
    let d = 0, j = i;
    for (; j < m.length; j++) { if (m[j] === '[') d++; else if (m[j] === ']' && --d === 0) break; }
    if (j >= m.length) break;
    end = j + 1;
    i = end; while (/\s/.test(m[i] || '')) i++;
  }
  return end;
}
function badNumbers(m, offset, ranges, okNumber) {
  if (m.length > LINE_MAX || /\bconst |static readonly /.test(m)) return [];
  const attr = attrEnd(m), bad = [];
  if (NAMED_FIELD.test(m.slice(attr))) return [];
  const member = MEMBER.test(m.slice(attr));
  for (const x of m.matchAll(NUM_RE)) {
    const at = offset + x.index;
    if (x.index < attr || okNumber.test(normalNumber(x[0])) || ranges.some(r => at >= r[0] && at <= r[1])) continue;
    let pre = m.slice(0, x.index), raw = x[0];
    const post = m.slice(x.index + raw.length);
    if (/(^|[^\w)\]\s]|\b(return|case))\s*-$/.test(pre)) { pre = pre.slice(0, -1); raw = '-' + raw; }  // 一元负号
    const init = /([\w<>[\]?.,]+)\s+\w+\s*=\s*$/.exec(pre);                    // 带类型的命名初值、默认参数
    if (init && !NOT_TYPE.test(init[1]) && /^\s*[;,)]/.test(post)) continue;
    if (/^\s*;/.test(post) && (AUTO_PROP.test(pre) || (member && /=>\s*$/.test(pre)))) continue;
    if (/\[\s*$/.test(pre) && /^\s*\]/.test(post)) continue;                   // 直接当下标
    if (/(^|[^\w:.])[A-Za-z_]\w*:\s*$/.test(pre)) continue;                    // 命名实参
    bad.push(raw);
  }
  return bad;
}
function lintSource(source, opts) {
  const o = opts || {};
  const { masked, comments } = scan(source);
  const raw = source.split('\n').map(l => l.trim());
  const code = masked.split('\n').map(l => l.replace(/\r$/, ''));
  const found = [];
  if (!o.test) {
    const ranges = namedRanges(masked);
    let offset = 0;
    masked.split('\n').forEach((l, i) => {
      const bad = badNumbers(code[i], offset, ranges, o.okNumber || OK_NUMBER);
      offset += l.length + 1;
      const detail = bad.join(', ');
      if (bad.length) found.push({ line: i + 1, kind: 'num', detail: detail.length > DETAIL_MAX ? detail.slice(0, DETAIL_MAX) + '…' : detail, text: raw[i] });
    });
  }
  const inComment = new Set();
  for (const c of comments) for (let n = c.line; n <= c.endLine; n++) inComment.add(n);
  // 整行 // 下面紧跟着声明:能力地图在没有 /// 时拿它当说明,不算要清的注释。
  // 往下找时跳过的那几行答案都一样,记下来,一段连续注释只找一次。
  const below = new Map();
  const describes = n => {
    let k = n + 1, yes = false;
    for (; k <= raw.length; k++) {
      if (below.has(k)) { yes = below.get(k); break; }
      const m = code[k - 1];
      if (!raw[k - 1] || (inComment.has(k) && !m.trim())) continue;
      const rest = m.slice(attrEnd(m)).trim();
      if (!rest && m.trim()) continue;                    // 只有特性的行
      yes = DECL.test(rest);
      break;
    }
    for (let j = n + 1; j < k; j++) below.set(j, yes);
    return yes;
  };
  const said = new Set();
  for (const c of comments) {
    if (said.has(c.line) || c.text.startsWith('///') || TOOL_MARK.test(c.text) || (c.whole && describes(c.line))) continue;
    said.add(c.line);
    found.push({ line: c.line, kind: 'comment', detail: c.text.replace(/\s+/g, ' ').slice(0, 40), text: raw[c.line - 1] });
  }
  return found.sort((a, b) => a.line - b.line);
}

// ── 这次编辑在这个文件里新增 / 改动的行(trim 后的集合)。fresh:改之前这个文件还不存在 ──
function lineSet(text) { return new Set(String(text).split('\n').map(l => l.trim()).filter(Boolean)); }
function minus(a, b) { return new Set([...a].filter(x => !b.has(x))); }
function addedLines(input, file, fresh) {
  const ti = (input && input.tool_input) || {};
  const res = input && input.tool_response;
  if (typeof ti.command === 'string' && /^\*\*\* (Update|Add) File:/m.test(ti.command)) {
    const base = host.projectDir(input), got = [];
    let mine = false;
    for (const line of ti.command.split(/\r?\n/)) {
      const m = line.match(/^\*\*\*\s+(Update|Add|Delete)\s+File:\s+(.+?)\s*$/);
      if (m) mine = m[1] !== 'Delete' && path.resolve(base, m[2]) === file;
      else if (mine && line[0] === '+' && !line.startsWith('+++')) got.push(line.slice(1));
    }
    return lineSet(got.join('\n'));
  }
  // 新建文件时 structuredPatch 是空数组,看不出改了什么 → 往下走
  const hunks = res && Array.isArray(res.structuredPatch) ? res.structuredPatch : [];
  if (hunks.length && hunks.every(h => h && Array.isArray(h.lines))) {
    const side = c => lineSet(hunks.flatMap(h => h.lines).filter(l => typeof l === 'string' && l[0] === c).map(l => l.slice(1)).join('\n'));
    return minus(side('+'), side('-'));                   // 只变了缩进的旧行不算
  }
  const edits = Array.isArray(ti.edits) ? ti.edits : (typeof ti.new_string === 'string' ? [ti] : []);
  if (edits.length) {
    const all = new Set();
    for (const e of edits) if (e && typeof e.new_string === 'string') for (const l of minus(lineSet(e.new_string), lineSet(e.old_string || ''))) all.add(l);
    return all;
  }
  if (typeof ti.content === 'string') {
    if (res && typeof res.originalFile === 'string') return minus(lineSet(ti.content), lineSet(res.originalFile));
    if (fresh) return lineSet(ti.content);
  }
  return new Set();
}

function rulesText(root) {
  const templates = fs.existsSync(path.join(root, SKILL_DIR, 'practice', 'server-templates.md')) ? ',五种模板见 practice/server-templates.md' : '';
  return [
    `1. 复用:先用 Grep 在 ${SKILL_DIR}/map/ 按关键词查,没命中查 flows/、all/;有现成的就调用,不另写一套。`,
    '2. 数字:不写没名字的数,放哪见 practice/numbers.md;挪旧数时值不变。',
    `3. 调服务端:最好用 practice/server.md 的统一写法${templates};都不合适可以用别的,收尾说明哪里、为什么。`,
    '4. 花钱、领奖、发东西:不管哪种写法,断线重试不能多扣、不能丢。',
    '5. 这次碰到的代码里:重复造的轮子换成现成的,注释删掉(/// 说明和工具要读的标记除外),没用的代码删掉。只清这次碰到的,行为和数值不变;碰钱的、动存档的、动接口的只报不改。',
    `(practice/ 在 ${SKILL_DIR}/ 下。收尾时会按这次改动的行复查数字和注释。)`,
  ].join('\n');
}

// ── 状态:本机私有,按会话存 ──
function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function loadState(sid) {
  const all = readLocalJson(STATE, {});
  const s = isObj(all) && isObj(all[sid]) ? all[sid] : {};
  const out = { t: 0, seq: s.seq || 0, server: s.server ? 1 : 0, money: s.money ? 1 : 0, items: Array.isArray(s.items) ? s.items : [] };
  for (const k of ['told', 'consulted', 'denies', 'fresh']) out[k] = isObj(s[k]) ? s[k] : {};
  return out;
}
function saveState(sid, st) {
  let all = readLocalJson(STATE, {});
  if (!isObj(all)) all = {};
  st.t = Date.now();
  st.items = st.items.slice(-MAX_ITEMS);
  delete all[sid]; all[sid] = st;                         // 移到最新;对象保插入序,裁最旧
  for (const k of Object.keys(all).slice(0, -MAX_SESSIONS)) delete all[k];
  return writeLocalJson(STATE, all) === true;
}
// 这次事件要不要管:有会话 id、没关。返回 { sid, agent, conf } 或 null。
function context(input, G) {
  const conf = (G && G.ercode) || {};
  const sid = input && input.session_id;
  if (typeof sid !== 'string' || !sid || (conf.mode !== 'block' && conf.mode !== 'remind')) return null;
  return { sid, agent: input.agent_id || '', conf };
}
const readFile = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const lintFile = (file, src, conf) => lintSource(src, { test: isTest(file), okNumber: conf.okNumber });

// ── 1) 改之前 ──
const LOOK_TOOL = /^(Grep|Read|Glob|LS|Bash|PowerShell|Skill|Task|Agent)$/;   // Task / Agent:把查地图交给子 agent 也算
// 这个 agent 查过能力地图吗:true / false;transcript 读不到 → null。只认工具调用的输入,钩子自己的拦截文字不算。
function sawMap(input, agent, re) {
  if (host.isCodex()) {
    const turn = readCodexTurn(input.transcript_path);
    return turn ? turn.calls.some(c => re.test(c.text) && !c.text.includes('*** Begin Patch')) : null;
  }
  const fp = agent ? input.agent_transcript_path : input.transcript_path;
  let text;
  try { text = readTail(fp, TRANSCRIPT_MAX).text; } catch { return null; }
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const msg = e && e.message;
    if (!msg || (e.type !== 'assistant' && msg.role !== 'assistant') || !Array.isArray(msg.content)) continue;
    if (msg.content.some(b => b && b.type === 'tool_use' && LOOK_TOOL.test(b.name) && re.test(JSON.stringify(b.input || {})))) return true;
  }
  return false;
}
// 返回要拦的理由;'' = 不拦。
function preCheck(input, G) {
  const c = context(input, G);
  if (!c) return '';
  const ti = input.tool_input || {};
  let named = [];
  if (/^(Write|Edit|MultiEdit)$/.test(input.tool_name)) named = [ti.file_path];
  else if (input.tool_name === 'apply_patch') named = [...String(ti.command).matchAll(/^\*\*\*[ \t]+(?:Update|Add)[ \t]+File:[ \t]+(.+?)[ \t]*\r?$/gm)].map(m => m[1]);   // 只删文件不用查地图
  const files = named.filter(f => typeof f === 'string' && f).map(f => path.resolve(host.projectDir(input), f)).filter(isErCode);
  if (!files.length) return '';

  const st = loadState(c.sid);
  let dirty = false, deny = '';
  for (const f of files) if (!fs.existsSync(f)) { st.fresh[f] = 1; dirty = true; }
  if (!st.consulted[c.agent]) {
    dirty = true;
    const saw = sawMap(input, c.agent, c.conf.mapEvidence);
    const max = saw === null || c.conf.mode === 'remind' ? Math.min(1, c.conf.maxPreDenies) : c.conf.maxPreDenies;
    const n = st.denies[c.agent] || 0;
    if (saw || n >= max) st.consulted[c.agent] = 1;
    else {
      st.denies[c.agent] = n + 1;
      st.told[c.agent] = 1;
      deny = `🗡️ 翼德 ER 代码规矩:要改 ER 代码(${[...new Set(files.map(f => path.basename(f)))].slice(0, 4).join('、')}),这个会话还没查过能力地图。先查再改:\n` +
        rulesText(erRoot(files[0])) + '\n查过之后原样再提交这次修改。';
    }
  }
  // 状态写不进去就没法数拦过几次 → 不拦
  return dirty && !saveState(c.sid, st) ? '' : deny;
}

// ── 2) 改之后 ── files:这次改到的文件(绝对路径)。返回给模型看的文字,没有就是 ''。
function postCheck(input, files, G) {
  const c = context(input, G);
  const mine = c ? files.filter(isErCode) : [];
  if (!mine.length) return '';
  const st = loadState(c.sid);
  const texts = [];
  if (!st.told[c.agent]) { texts.push('🗡️ 翼德 ER 代码规矩:\n' + rulesText(erRoot(mine[0]))); st.told[c.agent] = 1; }
  for (const file of new Set(mine)) {
    const added = addedLines(input, file, !!st.fresh[file]);
    delete st.fresh[file];
    const src = readFile(file);
    const now = src === null ? new Set() : lineSet(src);
    st.items = st.items.filter(i => i.file !== file || now.has(i.text));          // 那一行已经没了 = 清掉了
    if (src === null) continue;
    const text = [...added].join('\n');
    if (/^CloudCode\/src\//i.test(erRel(file)) || c.conf.serverCall.test(text)) st.server = 1;
    if (c.conf.money.test(text)) st.money = 1;
    const news = [];
    let firstId = '';
    for (const f of lintFile(file, src, c.conf)) {
      if (!added.has(f.text) || f.text.length > TEXT_MAX || st.items.some(i => i.file === file && i.kind === f.kind && i.text === f.text)) continue;
      const id = (f.kind === 'num' ? 'n' : 'c') + (++st.seq);
      firstId = firstId || id;
      st.items.push({ id, file, text: f.text, kind: f.kind, detail: f.detail, agent: c.agent });
      news.push(`- [${id}] L${f.line} ${LABEL[f.kind]}:${f.detail}`);
    }
    if (!news.length) continue;
    const rest = news.length > LIST ? `\n…还有 ${news.length - LIST} 处` : '';
    texts.push(`🗡️ 翼德 ER 代码规矩 — ${path.basename(file)} 这次改动里有 ${news.length} 处要清:\n${news.slice(0, LIST).join('\n')}${rest}\n` +
      `收尾前清掉。确实该留的,在收尾回复里单独写一行「保留 ${firstId}: 原因」。`);
  }
  return saveState(c.sid, st) ? texts.join('\n\n') : '';
}

// ── 3) 收尾 ──
// 单独一行、行首就是「保留」才认(前面可以有列表符号和加粗);编号两边可以带 ` * [ ]。
const KEEP_RE = /^[^\S\n]*(?:[-*•][^\S\n]*)*保留[ \t`*[]*([nc]\d+(?:[ \t`*[\]]*[,、，][ \t`*[\]]*[nc]\d+)*)[ \t`*\]]*[:：](.*)$/gm;
// 收尾文字里交代了保留的编号 → 原因。原因太短、照抄示例的「原因」不算。
function keeps(text) {
  const out = {};
  for (const m of text.matchAll(KEEP_RE)) {
    const why = m[2].replace(/^[\s`*]+|[\s`*]+$/g, '');
    if (why.length >= 4 && !why.startsWith('原因')) for (const id of m[1].match(/[nc]\d+/g)) out[id] = why.slice(0, 200);
  }
  return out;
}
const MONEY_REASON = '🗡️ 翼德审计(ER 花钱领奖):这次改到了花钱、领奖或发东西的代码。硬线:不管用哪种写法,断线重试不能多扣、不能丢。' +
  '收尾里写清:同一个 requestId 重发会怎样;是跑测试验证过,还是只读了代码(没验证就标「未验证」)。做法见 ' + SKILL_DIR + '/practice/server.md。';
const SERVER_REASON = '🗡️ 翼德提醒(ER 调服务端):这次改到了和服务端通讯的代码。最好用 ' + SKILL_DIR + '/practice/server.md 里的统一写法;' +
  '都不合适可以用别的。收尾里说一句:用的是哪种写法,或者哪里不合适、为什么。';

function isSub(input) { return input.hook_event_name === 'SubagentStop'; }
// 返回 { reasons: 按 ercode 模式处理的理由, once: 只提醒一次的理由, open: 没清的条数 }。
// 子 agent 收尾只清点它自己的条目,花钱领奖和调服务端留给主会话。lastText 要传这个 agent 自己的收尾文字;
//   子 agent 的拿不到就传 null:没法认「保留」,理由里也就不叫它写。
function stopCheck(input, G, lastText) {
  const none = { reasons: [], once: [], open: 0 };
  const c = context(input, G);
  if (!c || !isObj((readLocalJson(STATE, {}) || {})[c.sid])) return none;
  const st = loadState(c.sid);
  const said = lastText || '', sub = isSub(input), active = input.stop_hook_active === true;
  const reasons = [], once = [];

  const mine = i => !sub || i.agent === input.agent_id;
  const kept = keeps(said);
  for (const i of st.items) if (mine(i) && kept[i.id]) i.kept = kept[i.id];

  const cache = {}, gone = new Set(), open = [], left = [];
  for (const i of st.items) {
    if (i.kept || i.let || !mine(i)) continue;
    if (!(i.file in cache)) { const src = readFile(i.file); cache[i.file] = src === null ? [] : lintFile(i.file, src, c.conf); }
    const hit = cache[i.file].find(f => f.kind === i.kind && f.text === i.text);
    if (!hit) { gone.add(i); continue; }
    open.push(`- [${i.id}] ${path.basename(i.file)}:L${hit.line} ${LABEL[i.kind]}:${hit.detail}`);
    left.push(i);
  }
  st.items = st.items.filter(i => !gone.has(i));
  const max = G.maxList;
  if (open.length) {
    reasons.push(`🗡️ 翼德审计(ER 代码规矩):这次改动里还有 ${open.length} 处没清:\n${open.slice(0, max).join('\n')}\n` +
      (open.length > max ? `…还有 ${open.length - max} 处\n` : '') +
      `数字起名字放到该放的地方(${SKILL_DIR}/practice/numbers.md),值不变;注释删掉(/// 说明和工具要读的标记除外)。` +
      (sub && typeof lastText !== 'string' ? '' : `确实该留的,在收尾回复里单独写一行「保留 ${left[0].id}: 原因」,这一条就放行。`));
  }
  if (!sub) {
    if (st.money) { if (c.conf.moneyStated.test(said)) st.money = 0; else reasons.push(MONEY_REASON); }
    if (st.server) {
      if (c.conf.serverStated.test(said)) st.server = 0;
      else if (!active) { once.push(SERVER_REASON + '\n' + gates.STOP_REMIND); st.server = 0; }
    }
  }
  if (c.conf.mode === 'remind' && !active) {              // 只提醒:这一批说过就算,以后的回合不再说
    for (const i of left) i.let = 1;
    if (!sub) st.money = 0;
  }
  return saveState(c.sid, st) ? { reasons, once, open: open.length } : none;
}
// 收尾闸达上限或空转放行时调:没清的以后不再为它们拦。子 agent 放行只放它自己的条目,主会话的留给主会话交代。
function release(input, G) {
  const c = context(input, G);
  if (!c || !isObj((readLocalJson(STATE, {}) || {})[c.sid])) return;
  const st = loadState(c.sid), sub = isSub(input);
  for (const i of st.items) if (!i.kept && (!sub || i.agent === input.agent_id)) i.let = 1;
  if (!sub) st.money = 0;
  saveState(c.sid, st);
}

module.exports = { erRoot, isErCode, isTest, lintSource, addedLines, rulesText, loadState, saveState, preCheck, postCheck, stopCheck, release, STATE };

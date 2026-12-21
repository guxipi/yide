#!/usr/bin/env node
// 翼德 · skill 一致性体检:三类"漂移"只报告,默认不当失败;另附一份清单。
//   A 正文里的带日期拍板 / 人物原话(阶段性信息被写死成常驻口径)
//   B 插件内部指针指向不存在的文件(文件被移/删后文档还指旧路径)
//   C 同一事实在不同 skill 里写成不同的数(两处口径打架)
//   D 写死的游戏项目文件路径清单(Assets/… 等,定义同 lint-skill-refs.js)。没有项目就查不了存在性,
//     这里只数出来让人看见有多少;路径本身不算错,所以 --strict 也不因 D 失败
//   node scripts/lint-skill-consistency.js [仓库根] [--strict]
// 默认 exit 0(只报告);--strict 时有任何发现就 exit 1。仅 Node 内置模块。
'use strict';
const fs = require('fs');
const path = require('path');
const { extractRefs } = require(path.join(__dirname, 'lint-skill-refs.js'));

// === C 的事实表 ===
// 加一条事实:在下面数组里加一个对象。
//   id      短名,报告里用
//   说明    一句话说清这是哪个数、为什么各处应该一致
//   pattern 正则,恰好一个捕获组,组里是值;写紧,宁可漏抓也别误抓
//   normalize 可选,(值)=>规范化后的值,比如去空格、统一写法
//   files   可选,只在路径(相对仓库根,/ 分隔)匹配这个正则的文件里收集
// 一条事实全仓只有一个值就不报;值多于一个才是发现。现在一致的事实也留着,防以后改了一处忘了另一处。
const FACTS = [
  { id: 'sol模型版本', 说明: 'codex 的 sol 模型版本号,各处文档应写同一个', pattern: /\bgpt-(\d+\.\d+)-sol\b/g },
  { id: 'terra模型版本', 说明: 'codex 的 terra 模型版本号,各处文档应写同一个', pattern: /\bgpt-(\d+\.\d+)-terra\b/g },
  { id: 'kit屏Match', 说明: 'kit 屏 CanvasScaler 1080×2340 的 Match 值', pattern: /1080×2340[\s*\/,，]{0,6}Match\s*(0\.\d+)/g },
  { id: '游戏镜头俯角', 说明: 'V5 游戏镜头的俯角(度)', pattern: /(?:V5[:：]?\s*(?:从南\s*)?|相机俯角\s*|游戏镜头\(俯角\s*|欧拉\s*\()(\d+)\s*(?:°|度|,)/g },
  { id: '游戏镜头FOV', 说明: '游戏镜头竖直 FOV(度)', pattern: /\bFOV\s*(\d+)\b/g },
  { id: '游戏镜头每米像素', 说明: '游戏镜头下地面 1 m 在屏幕上占的像素,同一机位应只有一个数', pattern: /(?:镜头在\s*\d+\s*m\s*距离约\s*|屏幕上约\s*|V5\s*实机约\s*)(\d+(?:\s*~\s*\d+)?)\s*(?:px\/m|像素每米)/g, normalize: v => v.replace(/\s+/g, '') },
  { id: '不分头头身比上限', 说明: '整身生成不分头的 head_ratio 上限', pattern: /head_ratio`?\s*(?:上限\s*)?≤\s*(0\.\d+)/g },
  { id: 'kitlib倒角段数', 说明: 'kitlib 默认倒角段数', pattern: /Bevel\s*(\d+)\s*段/g },
  { id: 'Blender安装版本', 说明: '文档里写的 Blender 默认安装目录版本', pattern: /Blender Foundation[\\/]{1,2}Blender\s*(\d+\.\d+)/g },
];

// === 共用 ===
function listDir(dir) { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } }
function mdFiles(dir, out = []) {
  for (const e of listDir(dir)) {
    const fp = path.join(dir, e.name);
    if (e.isDirectory()) mdFiles(fp, out);
    else if (e.name.endsWith('.md')) out.push(fp);
  }
  return out;
}
function read(fp) { try { return fs.readFileSync(fp, 'utf8'); } catch { return ''; } }
function rel(root, fp) { return path.relative(root, fp).split(path.sep).join('/'); }
function skillNames(root) { return listDir(path.join(root, 'skills')).filter(e => e.isDirectory()).map(e => e.name); }

// 逐行给出"正文"行:跳过开头 YAML frontmatter 和 ``` / ~~~ 围起的代码块。回调 (行文本, 行号)。
function proseLines(text, cb) {
  const lines = text.split(/\r?\n/);
  let i = 0;
  if (lines[0] !== undefined && lines[0].trim() === '---') {
    for (i = 1; i < lines.length; i++) if (lines[i].trim() === '---') { i++; break; }
  }
  let fence = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/^\s*(```|~~~)/);
    if (m) { if (!fence) fence = m[1]; else if (fence === m[1]) fence = null; continue; }
    if (fence) continue;
    cb(l, i + 1);
  }
}

// === A:带日期拍板和人物原话(只查 skills/*/SKILL.md 正文)===
const FULL_DATE = /(?<![\w.\/-])20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![\w.\/-])/g;
const CN_DATE = /(?<!\d)(?:1[0-2]|[1-9])月(?:[12]\d|3[01]|[1-9])日/g;
const SHORT_DATE = /(?<![\w.\/~\-–])(?:1[0-2]|0?[1-9])-(?:3[01]|[12]\d|0?[1-9])(?![\w.\/%×~\-–])/g;
// 短日期后面紧跟量词 → 是范围或计数(3-5 个、4-10 簇),不是日期
const UNIT_AFTER = /^\s*(?:个|条|倍|簇|帧|秒|分钟|分|次|张|页|轮|米|m\b|px|%|头身|档|字|行|列|块|件|段|级|号|层|天|周|h\b|小时|人|面|格|根|单|步|处|屏|组|cm|mm|度|°)/;
const DECISION_AFTER = /^[^。\n]{0,8}?(?:拍板|定|否|要求|改为|实测|起|之后|之前|以后|验证|查实|批|说|原话|修订|确认|决定|测|点名)/;
const QUOTE_RES = [
  /勾哥[^。\n「“"]{0,14}?[:：]\s*[「“"]/g, // 勾哥 11-30:「…」/ 勾哥定:"…"
  /勾哥(?:的)?原话\s*[:：]?\s*[「“"]/g, // 勾哥原话「…」(「勾哥说『可以』时」这种触发词不带冒号,不算)
  /原话\s*[:：]?\s*[「“"]/g, // 他的原话:「…」
];

// 把行内代码和网址替换成等长空白:路径、文件名里的日期不算
function blankCode(line) {
  return line.replace(/`[^`]*`/g, s => ' '.repeat(s.length)).replace(/https?:\/\/[\w\-.~:\/?#\[\]@!$&'*+,;=%]+/g, s => ' '.repeat(s.length));
}
// pos 处是否在一对括号里(同一行)
function inParens(line, pos, len) {
  const before = line.slice(0, pos);
  const open = Math.max(before.lastIndexOf('('), before.lastIndexOf('('));
  if (open < 0) return false;
  const closeBefore = Math.max(before.lastIndexOf(')'), before.lastIndexOf(')'));
  if (closeBefore > open) return false;
  return /[)）]/.test(line.slice(pos + len));
}
function shortDateHits(line) {
  const out = [];
  for (const m of line.matchAll(SHORT_DATE)) {
    const pos = m.index, after = line.slice(pos + m[0].length), before = line.slice(Math.max(0, pos - 6), pos);
    if (UNIT_AFTER.test(after)) continue;
    if (/[A-Za-z]\.?\s?$/.test(before)) continue; // mo.co 1-20 这类帧号 / 编号
    if (inParens(line, pos, m[0].length) || DECISION_AFTER.test(after) || /勾哥/.test(before) || /^\s*勾哥/.test(after)) out.push(m[0]);
  }
  return out;
}
function datedQuoteHitsInText(text) {
  const out = [];
  proseLines(text, (raw, n) => {
    const l = blankCode(raw);
    const dates = [...l.matchAll(FULL_DATE)].map(m => m[0]).concat([...l.matchAll(CN_DATE)].map(m => m[0]), shortDateHits(l));
    for (const d of dates) out.push({ line: n, kind: 'date', match: d });
    const seen = new Set();
    for (const re of QUOTE_RES) for (const m of l.matchAll(re)) {
      const key = m.index + m[0].length; // 同一个引号起点只算一次
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ line: n, kind: 'quote', match: m[0].trim() });
    }
  });
  return out;
}
function checkDatedQuotes(root) {
  const findings = [];
  for (const name of skillNames(root)) {
    const fp = path.join(root, 'skills', name, 'SKILL.md');
    if (!fs.existsSync(fp)) continue;
    for (const h of datedQuoteHitsInText(read(fp))) findings.push(Object.assign({ file: rel(root, fp) }, h));
  }
  return { id: 'A', 名称: '正文里的带日期拍板和人物原话', findings };
}

// === B:插件内部指针指向不存在的文件 ===
const PREFIXES = /^(?:references|scripts|assets|templates|integrations)\//;
const PLACEHOLDER = /[<>*{}…]|XXXX|\$ARGUMENTS|\.\.\.$|\/0X(?:$|[\/.])/; // 0X = 「第几章」占位
const OUTSIDE = /^(?:~|[A-Za-z]:|\/|Assets\/|Packages\/|CloudCode\/|Temp\/|\.meta\/|lessons\/|core\/|https?:)/;
// 从一段行内代码或链接目标里拆出像插件内路径的词
function pointerTokens(s, skills) {
  const out = [];
  for (let tok of s.split(/[\s"'()=,;|]+/)) {
    tok = tok.replace(/^\.\//, '').replace(/#.*$/, '').replace(/(?::\d+(?:-\d+)?)$/, '').replace(/[,.:;。,:;]+$/, '');
    if (!tok || !tok.includes('/')) continue;
    let base = null;
    const env = tok.match(/^\$\{?(CLAUDE_SKILL_DIR|CLAUDE_PLUGIN_ROOT)\}?\/(.*)$/);
    if (env) { base = env[1]; tok = env[2]; }
    if (!tok || PLACEHOLDER.test(tok) || OUTSIDE.test(tok)) continue;
    const first = tok.split('/')[0];
    const ok = base || PREFIXES.test(tok) || /^actions\/[^/]+\.md$/.test(tok) || /^skills\/[^/]+\//.test(tok)
      || (first === '..' && skills.includes(tok.split('/')[1])) || (skills.includes(first) && tok.split('/').length > 1);
    if (ok) out.push({ base, ref: tok });
  }
  return out;
}
// 一个 md 文件里的全部指针:行内代码和 markdown 链接目标(代码块不看)
function pointersInText(text, skills) {
  const out = [];
  proseLines(text, (l, n) => {
    // 同一行里、指针前面点名的 skill(「er-blender `references/04-验收门.md`」):跨 skill 的指针按它解析
    const named = col => skills.filter(s => l.lastIndexOf(s, col) >= 0);
    for (const m of l.matchAll(/`([^`]+)`/g)) for (const p of pointerTokens(m[1], skills)) out.push(Object.assign({ line: n, named: named(m.index) }, p));
    const noCode = l.replace(/`[^`]*`/g, s => ' '.repeat(s.length));
    for (const m of noCode.matchAll(/\]\(([^)\s]+)\)/g)) for (const p of pointerTokens(m[1], skills)) out.push(Object.assign({ line: n, named: named(m.index) }, p));
  });
  return out;
}
function resolves(root, fileAbs, skillRoot, p) {
  const tries = p.base === 'CLAUDE_PLUGIN_ROOT' ? [root]
    : p.base === 'CLAUDE_SKILL_DIR' ? [skillRoot]
    : [path.dirname(fileAbs), skillRoot, root, path.join(root, 'skills')].concat((p.named || []).map(s => path.join(root, 'skills', s)));
  return tries.some(d => fs.existsSync(path.join(d, p.ref)));
}
function checkMissingPointers(root) {
  const skills = skillNames(root);
  const files = [];
  for (const n of skills) files.push(...mdFiles(path.join(root, 'skills', n)).map(f => ({ f, sr: path.join(root, 'skills', n) })));
  files.push(...mdFiles(path.join(root, 'actions')).map(f => ({ f, sr: root }))); // 动作属于根 skill
  for (const n of ['SKILL.md', 'README.md']) if (fs.existsSync(path.join(root, n))) files.push({ f: path.join(root, n), sr: root });
  const findings = [];
  let checked = 0;
  for (const { f, sr } of files) {
    for (const p of pointersInText(read(f), skills)) {
      checked++;
      if (!resolves(root, f, sr, p)) findings.push({ file: rel(root, f), line: p.line, ref: (p.base ? '${' + p.base + '}/' : '') + p.ref });
    }
  }
  return { id: 'B', 名称: '插件内指针指向不存在的文件', checked, findings };
}

// === C:同一事实在各处的值不一致 ===
function factFiles(root) {
  const out = mdFiles(path.join(root, 'skills'));
  for (const e of listDir(path.join(root, 'actions'))) if (e.isFile() && e.name.endsWith('.md')) out.push(path.join(root, 'actions', e.name));
  return out;
}
function checkConflictingValues(root, facts = FACTS) {
  const files = factFiles(root).map(f => ({ rel: rel(root, f), lines: read(f).split(/\r?\n/) }));
  const collected = [];
  const findings = [];
  for (const fact of facts) {
    const values = new Map(); // 值 → [file:line]
    for (const { rel: r, lines } of files) {
      if (fact.files && !fact.files.test(r)) continue;
      lines.forEach((l, i) => {
        const re = new RegExp(fact.pattern.source, fact.pattern.flags.includes('g') ? fact.pattern.flags : fact.pattern.flags + 'g');
        for (const m of l.matchAll(re)) {
          if (m[1] === undefined) continue;
          const v = fact.normalize ? fact.normalize(m[1]) : m[1];
          if (!values.has(v)) values.set(v, []);
          values.get(v).push(`${r}:${i + 1}`);
        }
      });
    }
    const vals = [...values].map(([value, where]) => ({ value, where }));
    collected.push({ id: fact.id, 说明: fact.说明, values: vals });
    if (vals.length > 1) findings.push({ id: fact.id, 说明: fact.说明, values: vals });
  }
  return { id: 'C', 名称: '同一事实在各处的值不一致', facts: collected, findings };
}

// === D:写死的游戏项目文件路径清单(skills/**/*.md + actions/*.md,只报告)===
function listProjectPaths(root) {
  const files = [];
  let total = 0;
  for (const f of factFiles(root)) {
    const refs = extractRefs(read(f));
    if (!refs.length) continue;
    files.push({ file: rel(root, f), refs });
    total += refs.length;
  }
  files.sort((a, b) => b.refs.length - a.refs.length || (a.file < b.file ? -1 : 1));
  return { id: 'D', 名称: '写死的游戏项目文件路径(清单,不算发现)', total, files };
}

function run(root) {
  return { A: checkDatedQuotes(root), B: checkMissingPointers(root), C: checkConflictingValues(root), D: listProjectPaths(root) };
}

function countBy(arr, key) {
  const m = new Map();
  for (const x of arr) m.set(x[key], (m.get(x[key]) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}
function report(r) {
  const o = [];
  const total = r.A.findings.length + r.B.findings.length + r.C.findings.length;
  o.push(`skill 一致性体检:A ${r.A.findings.length} · B ${r.B.findings.length} · C ${r.C.findings.length} · D 清单 ${r.D.total}(只报告,不算失败;--strict 才按 A/B/C 失败退出)`);
  o.push('');
  const dates = r.A.findings.filter(f => f.kind === 'date').length;
  o.push(`[A] ${r.A.名称}:${r.A.findings.length} 处(日期 ${dates},原话 ${r.A.findings.length - dates})`);
  for (const [file, n] of countBy(r.A.findings, 'file')) {
    o.push(`  ${file}  ${n} 处`);
    for (const f of r.A.findings.filter(x => x.file === file)) o.push(`    ${file}:${f.line}  ${f.kind === 'date' ? '日期' : '原话'}  ${f.match}`);
  }
  o.push('');
  o.push(`[B] ${r.B.名称}:查了 ${r.B.checked} 条,缺 ${r.B.findings.length} 条`);
  for (const f of r.B.findings) o.push(`  ${f.file}:${f.line}  ${f.ref}`);
  o.push('');
  o.push(`[C] ${r.C.名称}:${r.C.facts.length} 条事实,${r.C.findings.length} 条不一致`);
  for (const f of r.C.facts) {
    const bad = f.values.length > 1;
    o.push(`  ${bad ? '不一致' : (f.values.length ? '一致' : '未出现')}  ${f.id}(${f.说明})`);
    for (const v of f.values) o.push(`    ${v.value}  ←  ${v.where.join(', ')}`);
  }
  o.push('');
  o.push(`[D] ${r.D.名称}:${r.D.files.length} 个文件共 ${r.D.total} 条(没有项目根查不了存在性,有项目时用 lint-skill-refs.js 查)`);
  for (const f of r.D.files) {
    o.push(`  ${f.file}  ${f.refs.length} 条`);
    for (const p of f.refs) o.push(`    ${p}`);
  }
  o.push('');
  o.push(total ? `共 ${total} 处发现。` : '没有发现。');
  return o.join('\n') + '\n';
}

module.exports = { FACTS, checkDatedQuotes, checkMissingPointers, checkConflictingValues, listProjectPaths, run, datedQuoteHitsInText, pointersInText, report };

if (require.main === module) {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const root = path.resolve(args.find(a => a !== '--strict') || path.join(__dirname, '..'));
  const r = run(root);
  process.stdout.write(report(r));
  const total = r.A.findings.length + r.B.findings.length + r.C.findings.length;
  process.exit(strict && total ? 1 : 0);
}

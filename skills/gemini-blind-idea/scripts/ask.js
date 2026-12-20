#!/usr/bin/env node
// 翼德 · 盲问 Gemini:把一份不带 Claude 观点的题目发给 Antigravity CLI(agy -p),拿回它独立写的原话。
//   node ask.js --brief <题目.md> [--kind idea|critique] [--image a.png ...] [--model <slug>]
//               [--out <目录>] [--timeout 300s] [--resume <conversation_id>]
// 做三件事:1) lint 题目,拦掉带倾向的话;2) 在一个空的临时目录里跑 agy(不给它看 vault 和工程,
// 也不会加载任何 AGENTS.md / GEMINI.md);3) 把原话和用量落成文件,原样打印。
// 仅用 Node 内置模块。退出码:0 成功;2 题目没过 lint 或参数错;3 agy 不在或没登录;4 agy 跑了但没回字。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// 现在用哪个模型只在 skills/ai-routing/SKILL.md 第 8 节写一次,这里的默认值跟它一致。
const DEFAULT_MODEL = 'gemini-4-hydrogen-high';
const MAX_PROMPT_CHARS = 24000; // Windows 命令行上限约 32k,留余量

function die(code, msg) { console.error(msg); process.exit(code); }

function parseArgs(argv) {
  const a = { images: [], kind: 'idea', model: DEFAULT_MODEL, timeout: '300s' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => { if (i + 1 >= argv.length) die(2, `缺少 ${k} 的值`); return argv[++i]; };
    if (k === '--brief') a.brief = next();
    else if (k === '--kind') a.kind = next();
    else if (k === '--image') a.images.push(next());
    else if (k === '--model') a.model = next();
    else if (k === '--out') a.out = next();
    else if (k === '--timeout') a.timeout = next();
    else if (k === '--resume') a.resume = next();
    else die(2, `不认识的参数 ${k}`);
  }
  if (!a.brief) die(2, '用法: node ask.js --brief <题目.md> [--kind idea|critique] [--image a.png ...] [--model <slug>] [--out <目录>] [--resume <id>]');
  if (!['idea', 'critique'].includes(a.kind)) die(2, '--kind 只有 idea 和 critique');
  if (a.kind === 'critique' && !a.images.length) die(2, 'critique 要至少一张 --image');
  return a;
}

// 题目里不许出现的话:出题方自己的点子、倾向、举例。「勾哥原话」那一节不查(原话一字不改)。
const LEADING = [
  /我们?(倾向|觉得|认为|建议|打算|想的是|目前的想法|的想法|的方案)/,
  /(初步|候选|现有|备选)(想法|方案|点子|思路)/,
  /比如说?|例如|譬如|类似于?|像.{0,8}那样/,
  /\bClaude\b|另一个 ?AI|别的模型/i,
  /\b(for example|e\.g\.|such as|something like)\b/i,
  /\b(we|i) (think|prefer|suggest|recommend|are leaning|lean)\b/i,
  /\b(our|my) (current )?(idea|plan|proposal|direction)\b/i,
  /(最好|应该|希望)(是|做成|往|偏)/,
];

function lintBrief(text) {
  const hits = [];
  let inQuote = false;
  text.split(/\r?\n/).forEach((line, idx) => {
    if (/^#{1,6}\s/.test(line)) inQuote = /原话|ORIGINAL/i.test(line);
    if (inQuote) return;
    for (const re of LEADING) {
      const m = line.match(re);
      if (m) { hits.push(`  第 ${idx + 1} 行「${m[0]}」: ${line.trim().slice(0, 80)}`); break; }
    }
  });
  return hits;
}

const TAIL_IDEA = `

---
作答要求(每道题都一样):
你是独立的第二意见。上面就是全部信息,没有别的背景。不要猜出题的人想听什么。
1. 先列出你认为「任何 AI 或普通策划第一反应都会给」的 5 个答案,每个一行。这 5 个和它们的换皮,后面一律不许再出现。
2. 再给 5 个方案,核心各不相同(不是一个点子换五种说法)。每个写四点:一句话说清它是什么;玩家(或看的人)头 30 秒实际经历什么、画面上实际看到什么;它为什么不在第 1 步的名单里;最大的风险或代价。
3. 这 5 个里至少 1 个取材于游戏以外的领域(建筑、戏剧、体育、民俗、工业设计、自然现象都行),写明借的是什么。
4. 最后说你自己押哪一个,以及为了它愿意打破哪条行业惯例(上面写明的固定条件不能破)。
不写代码,不读写文件,不调用任何工具。用中文回答,直接给内容,不要客套话。`;

const tailCritique = names => `

---
作答要求(每道题都一样):
当前文件夹里有这些图:${names.join('、')}。打开看,只凭图和上面的说明作答。
1. 先不管上面写的目标,写你第一眼看到了什么、视线先落在哪、3 秒内读懂了什么、没读懂什么。
2. 再对照上面的目标,指出最弱的 3 处,每处写在图上的位置和原因。
3. 给 3 个改法,其中至少 1 个是推翻现有构图或配色思路的大改,不是微调。
4. 这张图最像哪一类已有作品的套路(哪里会让人觉得见过)。
只许读这几张图,不写代码,不改任何文件。用中文回答,直接给内容,不要客套话。`;

const TAIL_FOLLOWUP = `

---
接着你上一条回答往下说,只答上面这一问,不用重新列方案清单。不写代码,不改任何文件。用中文回答,直接给内容,不要客套话。`;

function findAgy() {
  const cands = [process.env.AGY_BIN, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  return 'agy';
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const briefPath = path.resolve(a.brief);
  if (!fs.existsSync(briefPath)) die(2, `题目文件不存在: ${briefPath}`);
  const brief = fs.readFileSync(briefPath, 'utf8').trim();
  if (!brief) die(2, '题目是空的');

  if (process.env.BLIND_LINT !== '0') {
    const hits = lintBrief(brief);
    if (hits.length) die(2, `题目里有带倾向或举例的话,删掉再发(Gemini 要独立想,不能先看到出题方的点子):\n${hits.join('\n')}\n确属固定条件里绕不开的字眼,设 BLIND_LINT=0 重跑,并在回报里写原因。`);
  }

  const agy = findAgy();
  const st = spawnSync(agy, ['login', '--status'], { encoding: 'utf8' });
  if (st.error) die(3, `找不到 agy。装法(PowerShell): irm https://antigravity.google/cli/install.ps1 | iex ,装完勾哥自己跑一次 agy login。`);
  if (st.status !== 0) die(3, `agy 没登录:请勾哥在终端里跑一次 agy login。(${(st.stdout || st.stderr || '').trim()})`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-blind-'));
  const names = [];
  for (const img of a.images) {
    const src = path.resolve(img);
    if (!fs.existsSync(src)) die(2, `图不存在: ${src}`);
    const name = `img${names.length + 1}${path.extname(src).toLowerCase()}`; // 换成中性文件名,文件名也可能带倾向
    fs.copyFileSync(src, path.join(work, name));
    names.push(name);
  }

  // 追问接着上一条答,不再重走「先列 5 个再给 5 个」那套,否则它会把整套流程重做一遍。
  const tail = a.resume ? TAIL_FOLLOWUP : (a.kind === 'critique' ? tailCritique(names) : TAIL_IDEA);
  const prompt = brief + tail;
  if (prompt.length > MAX_PROMPT_CHARS) die(2, `题目太长(${prompt.length} 字,上限 ${MAX_PROMPT_CHARS})。盲问的题目只放原话、固定条件和问题,压到两千字以内。`);

  const args = ['-p', prompt, '--model', a.model, '--mode', 'plan', '--print-timeout', a.timeout, '--output-format', 'json', '--disable-slash-commands'];
  if (a.resume) args.push('--conversation', a.resume);
  const t0 = Date.now();
  const r = spawnSync(agy, args, { cwd: work, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  const secs = Math.round((Date.now() - t0) / 1000);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}

  let env = null;
  try { env = JSON.parse((r.stdout || '').trim()); } catch {}
  if (!env || env.status !== 'SUCCESS' || !env.response) {
    die(4, `agy 没回字(exit=${r.status}, ${secs}s)。stdout: ${(r.stdout || '').slice(0, 600)}\nstderr: ${(r.stderr || '').slice(0, 600)}`);
  }

  const outDir = path.resolve(a.out || path.dirname(briefPath));
  fs.mkdirSync(outDir, { recursive: true });
  const stem = path.basename(briefPath).replace(/\.[^.]+$/, '');
  const u = env.usage || {};
  const head = [
    `<!-- Gemini 独立作答,原文未改。模型 ${a.model} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${secs}s`,
    `     用量 in ${u.input_tokens ?? '?'} / out ${u.output_tokens ?? '?'} / thinking ${u.thinking_tokens ?? '?'} · conversation ${env.conversation_id}`,
    `     题目 ${path.basename(briefPath)}${names.length ? ' · 图 ' + a.images.map(p => path.basename(p)).join(', ') : ''} -->`,
    '',
  ].join('\n');
  const mdPath = path.join(outDir, `${stem}.gemini.md`);
  fs.writeFileSync(mdPath, head + env.response.trim() + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, `${stem}.gemini.json`), JSON.stringify({ model: a.model, kind: a.kind, seconds: secs, sent_prompt: prompt, ...env }, null, 2), 'utf8');

  console.log(env.response.trim());
  console.error(`\n[gemini-blind] ${a.model} · ${secs}s · in ${u.input_tokens ?? '?'} / out ${u.output_tokens ?? '?'} · 原话存在 ${mdPath}`);
}

main();

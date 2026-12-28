/* 物品品阶门:品阶只画在物品贴纸的切边上。有一条不过就退出码 1,稿不许交。
   用法:node check_rarity.js <稿.html> [rarity_truth.json] [--state "<网址后缀>"]… [--allow "<选择器>"]… [--no-items]
     --state     要核的状态,接在文件网址后面,比如 "?shot=final"、"#shot&st=full";可以写多个。不写就核 ?shot=final。
     --allow     勾哥批过的品阶色面(比如领奖胶带)。会打印出来,评审页照抄。
     --no-items  这屏确实没有物品。不写时,一件物品都没核到算不过。
   稿里每件物品贴纸带 data-ic(图标名)和内联 --e(切边色);不是物品的贴纸(人物、纸片)带 data-noitem="是什么"。
   查四样:切边色 = 工程真品阶(真值表由 rarity_truth.js 生成)、切边真的画出来了、贴纸都标了、图背后没有品阶色的底板 / 格子 / 边框 / 光晕。
   查不到:画进位图或 canvas 的底板,要看图。 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const EDGE = { common: '#C9D6E6', uncommon: '#4CC26B', rare: '#3B8BEA', epic: '#9A3CF5', legendary: '#FC6520', mythic: '#E5333D', ink: '#1C1440' /* 战旗、徽记不包白边,只有墨线 */ };
const args = process.argv.slice(2), files = [], states = [], allow = [];
let noItems = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--state') states.push(args[++i]);
  else if (args[i] === '--allow') allow.push(args[++i]);
  else if (args[i] === '--no-items') noItems = true;
  else files.push(args[i]);
}
if (!files[0]) { console.error('用法见文件头'); process.exit(2); }
if (!states.length) states.push('?shot=final');
const html = path.resolve(files[0]);
const truthFile = files[1] || path.join(path.dirname(html), 'rarity_truth.json');
const truth = fs.existsSync(truthFile) ? JSON.parse(fs.readFileSync(truthFile, 'utf8')) : null;

// 在稿的页面里跑
function inspect(EDGE, allow) {
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const WHITE = [255, 255, 255], INK = rgb('#1C1440');
  // 底板常把品阶色调亮或压暗当渐变,所以沿「品阶色→白」「品阶色→墨」两条线比。普通品阶是浅灰蓝,调亮后和纸面分不开,只认原色。
  const tierOf = c => {
    for (const k of Object.keys(EDGE)) {
      if (k === 'ink') continue;
      const t = rgb(EDGE[k]);
      if (k === 'common') { if (dist(c, t) <= 6) return k; continue; }
      for (let s = 0; s <= .5; s += .05) if (dist(c, mix(t, WHITE, s)) <= 12 || (s <= .3 && dist(c, mix(t, INK, s)) <= 12)) return k;
    }
    return null;
  };
  const colours = s => [...String(s).matchAll(/rgba?\(([^)]+)\)/g)].map(m => m[1].split(/[ ,/]+/).map(Number)).filter(c => c.length < 4 || c[3] > .15);
  const shown = e => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < .05) return false; } return true; };
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '');
  const at = e => (e.closest('.scr') || {}).id || '';
  const allowed = e => allow.some(s => e.closest(s));

  const items = [], untagged = [], pics = [], faces = [], used = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const r = e.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || !shown(e)) continue;
    const s = getComputedStyle(e);
    if (e.dataset.ic) items.push({ ic: e.dataset.ic, e: e.style.getPropertyValue('--e').trim().toUpperCase(), at: at(e), filter: s.filter });
    else if (e.classList.contains('stk') && !e.dataset.noitem && !e.closest('[data-noitem]')) untagged.push(at(e) + ' ' + name(e));
    if ((e.tagName === 'IMG' || /url\(/.test(s.backgroundImage)) && r.width >= 24 && r.height >= 24) pics.push({ e, r });
    let tier = null;
    for (const p of [null, '::before', '::after']) {
      const q = p ? getComputedStyle(e, p) : s;
      if (p && (q.content === 'none' || q.content === 'normal')) continue;
      const border = ['Top', 'Right', 'Bottom', 'Left'].filter(d => parseFloat(q['border' + d + 'Width']) > 0).map(d => q['border' + d + 'Color']).join(' ');
      for (const c of colours([q.backgroundColor, q.backgroundImage.replace(/url\([^)]*\)/g, ''), border, q.boxShadow].join(' '))) tier = tier || tierOf(c);
    }
    if (tier) faces.push({ e, r, tier });
  }
  const plates = new Map();
  for (const f of faces) {
    const hit = pics.find(p => {
      if (p.e === f.e) return true;
      const cx = p.r.left + p.r.width / 2, cy = p.r.top + p.r.height / 2;
      return cx > f.r.left && cx < f.r.right && cy > f.r.top && cy < f.r.bottom && f.r.width >= p.r.width * .7 && f.r.height >= p.r.height * .7;
    });
    if (!hit) continue;
    if (allowed(f.e)) { used.add(name(f.e)); continue; }
    const key = at(f.e) + ' ' + name(f.e) + ' ' + f.tier;
    plates.set(key, (plates.get(key) || 0) + 1);
  }
  return { items, untagged, plates: [...plates], used: [...used] };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rar'));
// 网盘上的稿先拷到本机再开;<base> 让 img/、fonts/ 仍从原目录读
const base = '<base href="file:///' + encodeURI(path.dirname(html).replace(/\\/g, '/')) + '/">';
const src = fs.readFileSync(html, 'utf8');
fs.writeFileSync(path.join(tmp, 'p.html'), /<head[^>]*>/i.test(src) ? src.replace(/<head[^>]*>/i, m => m + base) : src.replace(/^(\s*<!doctype[^>]*>)?/i, m => m + base));
const port = 9400 + process.pid % 500;
const chrome = spawn(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(tmp, 'prof'), '--window-size=1700,1200', 'about:blank']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJson = u => new Promise((ok, no) => http.get(u, x => { let d = ''; x.on('data', c => d += c); x.on('end', () => ok(JSON.parse(d))); }).on('error', no));
const quit = code => { chrome.kill(); process.exit(code); };

(async () => {
  let tabs;
  for (let i = 0; i < 60 && !tabs; i++) try { tabs = await getJson(`http://127.0.0.1:${port}/json`); } catch { await sleep(200); }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const wait = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (wait[m.id]) { wait[m.id](m); delete wait[m.id]; } };
  const call = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  await call('Page.enable');

  const bad = new Set(), used = new Set(); let n = 0, stuck = false;
  for (const st of states) {
    await call('Page.navigate', { url: 'about:blank' });   // 只换 # 后缀不会重新载入
    await call('Page.navigate', { url: 'file:///' + path.join(tmp, 'p.html').replace(/\\/g, '/') + st });
    await sleep(2500);
    const m = await call('Runtime.evaluate', { returnByValue: true, expression: `(${inspect})(${JSON.stringify(EDGE)},${JSON.stringify(allow)})` });
    const r = m.result && m.result.result && m.result.result.value;
    if (!r) { console.error('页面里跑不起来', st, JSON.stringify(m).slice(0, 400)); quit(2); }
    const say = t => bad.add(`[${st}] ${t}`);
    for (const x of r.items) {
      if (x.ic === 'undefined' || x.ic === 'x') { say(`${x.at} 物品没有图标名`); continue; }
      n++;
      if (!truth) { stuck = true; continue; }
      if (!(x.ic in truth)) { say(`${x.at} ${x.ic}:真值表里没有`); continue; }
      const want = (truth[x.ic] ? EDGE[truth[x.ic]] : '#FFF').toUpperCase(), full = want === '#FFF' ? '#FFFFFF' : want;
      if (x.e !== want && x.e !== full) { say(`${x.at} ${x.ic}:切边是 ${x.e || '(无)'},应该是 ${want}(${truth[x.ic] || '无品阶'})`); continue; }
      const c = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16)).join(', ');
      if (!x.filter.includes(`rgb(${c})`)) say(`${x.at} ${x.ic}:--e 写对了,切边没画出来`);
    }
    r.untagged.forEach(u => say(`贴纸没标 data-ic,也没标 data-noitem:${u}`));
    r.plates.forEach(([k, c]) => say(`图背后有品阶色底板:${k} ×${c}`));
    r.used.forEach(u => used.add(u));
  }
  if (stuck) bad.add('没有真值表 ' + truthFile + ',先跑 rarity_truth.js');
  if (!n && !noItems) bad.add('一件物品都没核到:给物品贴纸加 data-ic 和 --e;这屏真没有物品才加 --no-items');
  for (const b of bad) console.log('不过', b);
  if (used.size) console.log('放行的品阶色面(要有勾哥批过的出处):', [...used].join('、'));
  console.log(`${bad.size ? '不过' : '通过'}:${states.length} 个状态,核了 ${n} 件物品,${bad.size} 条不过`);
  ws.close(); quit(bad.size ? 1 : 0);
})().catch(e => { console.error(e); quit(2); });

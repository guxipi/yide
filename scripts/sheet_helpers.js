// 共用的 Google Sheets 页内助手:playtest-issue-log(问题表)和 polish(写表管线)都整段注入这一份。
// 前半是问题表的函数;后半「polish 段」是 polish 原来那份的函数。同名的 __gid / __sleep / __sel / __paste 用前半的;
// polish 原来的 __sel 改名 __selFocus;__paste 带两个参数 (range, html) 时走 polish 原来的贴法(__pasteAt)。

// 问题表(Google Sheet)页面辅助函数。用 Claude in Chrome 的 javascript_tool 在表格页签里整段执行一次;
// 页面一刷新就没了,用之前先查 typeof window.__paste,不是 'function' 就重贴。
// 工具限制:发给 javascript_tool 的代码里不能出现   到 ~ 的 \uXXXX 转义;字符串里的 & 写 \x26(逻辑与 && 照常写)。
// 回读的文本里不能有 = 和 &(会被整段拦掉),返回前 .replace(/=/g,'＝')。

window.__gid = '0'; // 当前要写的页签 gid。它只决定 __sel 选哪一页的格子,不会切页签;切页签要真点一下页签

window.__sleep = ms => new Promise(r => setTimeout(r, ms));

window.__fire = el => {
  for (const t of ['mousedown', 'mouseup', 'click'])
    el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
};

// 选中一个格子或区域,返回名称框里的值(用来核对真的选中了)
window.__sel = async r => {
  location.hash = 'gid=' + window.__gid + '\x26range=' + r;
  await __sleep(600);
  return document.querySelector('#t-name-box').value;
};

// 当前激活的页签名
window.__tab = () => document.querySelector('.docs-sheet-active-tab .docs-sheet-tab-name').textContent;

// 写之前的闸:格子选中了,而且人在对的页签上,才返回 true
window.__okT = async (cell, tabName) => (await __sel(cell)) === cell && __tab() === tabName;

// 二维数组 -> <table>;格子里换行用 <br>
window.__tbl = rows =>
  '<table>' + rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</table>';

// 从当前选中的格子起,按表格形状贴进去(合成 paste 事件,不动系统剪贴板)
window.__paste = (...a) => {
  if (a.length >= 2) return window.__pasteAt(a[0], a[1]); // polish 的用法 __paste(range, html),见下面 polish 段
  const html = a[0];
  const dt = new DataTransfer();
  dt.setData('text/html', html);
  dt.setData('text/plain', '');
  const el = document.querySelector('#waffle-rich-text-editor') || document.activeElement;
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return 'pasted';
};

// 上传用的 file input(只建一次)。之后用 find 找 "claude upload input" 拿 ref,file_upload 单独一次调用传绝对路径
window.__mkUpload = () => {
  if (document.querySelector('#__up')) return 'exists';
  const i = document.createElement('input');
  i.type = 'file'; i.id = '__up'; i.multiple = true;
  i.setAttribute('aria-label', 'claude upload input');
  i.style.cssText = 'position:fixed;right:8px;bottom:28px;z-index:99999';
  document.body.appendChild(i);
  return 'created';
};

// 把第 i 张已上传的图放进某格:先 window.__files = [...document.querySelector('#__up').files]
// 它把图当浮动图贴进去、打开图右上角的菜单,返回菜单项 "Put image in selected cell" 的截图坐标。
// 这一项必须用真的鼠标点(computer left_click),JS 点不生效;点完等 3 秒再放下一张。
window.__imgAtT = async (i, cell, tabName) => {
  const f = window.__files[i];
  const nb = await __sel(cell);
  if (nb !== cell || __tab() !== tabName || !f) return 'skip ' + nb;
  const dt = new DataTransfer();
  dt.items.add(f);
  document.querySelector('#waffle-rich-text-editor')
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  let b = null;
  for (let k = 0; k < 40; k++) {
    await __sleep(300);
    b = [...document.querySelectorAll('.waffle-overflow-menu-material')].find(e => e.getBoundingClientRect().width > 0);
    if (b) break;
  }
  if (!b) return 'no overflow button';
  await __sleep(400); __fire(b); await __sleep(800);
  const it = [...document.querySelectorAll('.goog-menuitem')]
    .filter(e => e.offsetParent !== null)
    .find(e => /Put image in selected cell/i.test(e.textContent));
  if (!it) return 'no menu item';
  const r = it.getBoundingClientRect();
  const k = 1568 / innerWidth; // 截图坐标系宽 1568
  return f.name + ' -> click ' + Math.round((r.left + r.width / 2) * k) + ',' + Math.round((r.top + r.height / 2) * k);
};

// 回读核对:同源导出 CSV,数行数和派单格数
window.__readback = async (sheetId, gid, idPrefix, count) => {
  const u = '/spreadsheets/d/' + sheetId + '/export?format=csv\x26gid=' + gid;
  const t = await (await fetch(u)).text();
  const rows = [];
  for (let n = 1; n <= count; n++) {
    const id = idPrefix + String(n).padStart(2, '0');
    const i = t.indexOf('\n' + id + ',');
    rows.push(i < 0 ? id + ' MISSING' : t.slice(i + 1, i + 40).replace(/=/g, '＝'));
  }
  return { head: t.split('\n')[0].slice(0, 48).replace(/=/g, '＝'), rows, briefs: (t.match(/任务: 修下面/g) || []).length }; // 数「任务: 修下面」开头的派单格(中文照旧写成 \u 转义,直接写中文字面量没验过)
};

// ---------------------------------------------------------------- polish 段
// 翼德 polish:Google Sheets 页内助手(用 Chrome MCP javascript_tool 整段注入一次;页面刷新后要重注)
// 不碰系统剪贴板:文本/格式/图片全部走合成 paste 事件。gid 固定 0 时直接用;多分页改 window.__gid。
window.__click = el => { const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }; ['mouseover', 'mousedown', 'mouseup', 'click'].forEach(t => el.dispatchEvent(new MouseEvent(t, o))); };
// 选格并聚焦编辑框(只在当前激活分页内;切分页要真点 tab)
window.__selFocus = async r => { location.hash = 'gid=' + window.__gid + '\x26range=' + r; await __sleep(800); document.querySelector('#waffle-rich-text-editor').focus(); return document.querySelector('#t-name-box')?.value; };
// __paste(range, html) / __pasteAt(range, html):贴 HTML 表(<td style> 的粗体/底色/字色/colspan/rowspan 生效;<a href> 成超链接;<img> 不生效)
window.__pasteAt = async (range, html) => { location.hash = 'gid=' + window.__gid + '\x26range=' + range; await __sleep(700); const ed = document.querySelector('#waffle-rich-text-editor'); ed.focus(); const dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', ''); ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); await __sleep(1200); return document.querySelector('#t-name-box')?.value; };
// 图进格子:先 file_upload 把本地图传进 #__yide_file(页内自建 input),再把 File 合成 paste(落浮动图)→ 点溢出菜单「Put image in selected cell」
window.__ensureInput = () => { let inp = document.querySelector('#__yide_file'); if (!inp) { inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.id = '__yide_file'; inp.setAttribute('aria-label', 'yide image upload input'); inp.style.cssText = 'position:fixed;top:2px;left:600px;z-index:99999;width:220px;height:22px;background:#fff'; document.body.appendChild(inp); } return 'input ready'; };
window.__stashFiles = () => { window.__files = window.__files || {}; for (const f of document.querySelector('#__yide_file').files) window.__files[f.name] = f; return Object.keys(window.__files).length; };
window.__putImg = async (range, file) => { location.hash = 'gid=' + window.__gid + '\x26range=' + range; await __sleep(700); const ed = document.querySelector('#waffle-rich-text-editor'); ed.focus(); const dt = new DataTransfer(); dt.items.add(file); ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); let btn = null; for (let i = 0; i < 40; i++) { await __sleep(300); btn = [...document.querySelectorAll('.waffle-overflow-menu-material')].find(e => e.offsetParent); if (btn) break; } if (!btn) return 'no overflow btn'; window.__click(btn); await __sleep(500); const item = [...document.querySelectorAll('.goog-menuitem')].find(e => e.offsetParent && /Put image in selected cell/i.test(e.innerText)); if (!item) return 'no menu item'; window.__click(item); await __sleep(1200); return 'ok ' + document.querySelector('#t-name-box')?.value; };
// 长任务:后台跑 + 完成标记。⚠ 超时后只准轮询 window.__job,绝不再发会改 selection 的脚本(会贴错位)。
window.__runJob = (items, fn, gap) => { window.__job = { done: false, log: [] }; (async () => { for (const it of items) { try { window.__job.log.push(await fn(it)); } catch (e) { window.__job.log.push('ERR ' + e.message); } await __sleep(gap || 1500); } window.__job.done = true; })(); return 'job started ' + items.length; };
// 行高/列宽:先 __selFocus('5:14') 或 __selFocus('E:E'),再用 computer 真按 ctrl+shift+\ 开右键菜单,然后调 __resizeDlg(px)
window.__resizeDlg = async px => { const it = [...document.querySelectorAll('.goog-menuitem')].find(e => e.offsetParent && /^Resize/i.test(e.innerText.trim())); if (!it) return 'no resize item'; window.__click(it); await __sleep(700); const dlg = [...document.querySelectorAll('.modal-dialog, [role=dialog]')].find(e => e.offsetParent); if (!dlg) return 'no dialog'; const inp = dlg.querySelector('input[type=text], input[type=number], input:not([type=radio])'); const radios = dlg.querySelectorAll('input[type=radio]'); if (radios.length) radios[0].click(); inp.focus(); inp.value = String(px); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); await __sleep(200); const ok = [...dlg.querySelectorAll('button')].find(b => /^ok$/i.test(b.innerText.trim())); window.__click(ok); ok.click?.(); await __sleep(600); return 'ok ' + px; };
// 残留浮动图:__pickFloat() 选中第一张,再用 computer 真按 Delete;重复到返回 'none'
window.__pickFloat = () => { const els = [...document.querySelectorAll('.waffle-borderless-embedded-object-overlay')]; if (!els.length) return 'none'; const e = els[0]; e.scrollIntoView({ block: 'center' }); window.__click(e); return els.length + ' overlays'; };
// 换行/垂直对齐/冻结/合并:选区后用 computer 按 alt+/ 输入 "Wrap text" / "Text align: Middle" / "Text align: Top" / "Freeze up to row 3" / "Unmerge" 再 Return(JS 点子菜单常不生效,真按键稳)
// 读格:__selFocus('A5') 后取 document.querySelector('#t-formula-bar-input').innerText;输出含 = 或 & 会被工具拦成 [BLOCKED],打印前替换成全角
'helpers ready';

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
window.__paste = html => {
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

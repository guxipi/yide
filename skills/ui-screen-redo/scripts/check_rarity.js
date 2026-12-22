/* 核对稿里每一件物品的切边颜色 = 工程里的真品阶。用法:node check_rarity.js <稿.html> [rarity_truth.json] ;有一件不对就退出码 1。
   稿里物品贴纸要带 data-ic(图标名)和内联 --e(切边色)。真值表从工程 GameContentCatalog → ItemDefinition / Cosmetics.Catalog 读。 */
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path'),http=require('http');
const EDGE={common:'#C9D6E6',uncommon:'#4CC26B',rare:'#3B8BEA',epic:'#9A3CF5',legendary:'#FC6520',mythic:'#E5333D',/* 战旗、徽记不包白边,只有墨线 */ink:'#1C1440'};
const html=path.resolve(process.argv[2]),truth=JSON.parse(fs.readFileSync(process.argv[3]||path.join(path.dirname(html),'rarity_truth.json'),'utf8'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rar'));fs.copyFileSync(html,path.join(tmp,'p.html'));const PORT=9400+process.pid%500;
const p=spawn(process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir='+path.join(tmp,'prof'),'--window-size=1700,1200','about:blank']);
const sl=ms=>new Promise(r=>setTimeout(r,ms)),get=u=>new Promise((r,j)=>http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>r(JSON.parse(d)))}).on('error',j));
(async()=>{let t;for(let i=0;i<60;i++){try{t=await get(`http://127.0.0.1:${PORT}/json`);break}catch(e){await sl(200)}}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let id=0;const q={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(q[m.id]){q[m.id](m.result);delete q[m.id];}};const c=(m,a={})=>new Promise(r=>{const i=++id;q[i]=r;ws.send(JSON.stringify({id:i,method:m,params:a}))});
await c('Page.enable');await c('Page.navigate',{url:'file:///'+path.join(tmp,'p.html').replace(/\\/g,'/')+'?shot=final'});await sl(2500);
const r=(await c('Runtime.evaluate',{returnByValue:true,expression:`(()=>{const L=[...document.querySelectorAll('[data-ic]')].map(e=>({ic:e.dataset.ic,e:e.style.getPropertyValue('--e').trim().toUpperCase(),at:(e.closest('.scr')||{}).id,drawn:getComputedStyle(e).filter!=='none'}));const un=[...document.querySelectorAll('.stk:not([data-ic])')].length;return {L,un}})()`})).result.value;
let bad=0;for(const x of r.L){if(!(x.ic in truth)){if(x.ic==='undefined'||x.ic==='x')continue;console.log('真值表里没有',x.ic,x.at);bad++;continue;}const w=(truth[x.ic]?EDGE[truth[x.ic]]:'#FFF').toUpperCase();if(x.e!==w||!x.drawn){console.log('不对',x.at,x.ic,'现在',x.e||'(无)','应该',w,truth[x.ic]||'无品阶');bad++;}}
console.log(`核了 ${r.L.length} 件,不对 ${bad} 件;没标图标名的贴纸 ${r.un} 个`);ws.close();p.kill();process.exit(bad?1:0);})().catch(e=>{console.error(e);p.kill();process.exit(2)});

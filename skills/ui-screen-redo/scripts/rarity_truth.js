/* 从 ER 工程读出物品的真品阶和现行图标,写成 check_rarity.js 用的真值表。
   用法:node rarity_truth.js <Extraction 工程根> <map.json> <out.json>
   map.json:{"稿里的 data-ic 名":"GameContentCatalog 里的 Id" | "cosmetic:frame.xxx" | null(货币、材料、人物这类没品阶的,白边) | "ink"(战旗、徽记,不包白边只有墨线)}
   同时打印每件现行图标的工程路径:稿里用的图不是它,就是旧图。 */
const fs=require('fs'),path=require('path'),cp=require('child_process');const [root,mapF,out]=process.argv.slice(2);const map=JSON.parse(fs.readFileSync(mapF,'utf8'));
const R=['common','uncommon','rare','epic','legendary','mythic'],cat=fs.readFileSync(path.join(root,'Assets/Resources/Core/GameContentCatalog.asset'),'utf8').split(/\r?\n(?=  - Id: )/);
const cos=fs.readFileSync(path.join(root,'UGSConfig/ConfigHub/seed/Cosmetics.Catalog.tsv'),'utf8').split(/\r?\n/).map(l=>l.split('\t'));
const E={},need=new Set();for(const k in map){const v=map[k];if(!v||v==='ink'||v.startsWith('cosmetic:'))continue;const e=cat.find(x=>x.replace(/\r/g,'').startsWith('  - Id: '+v+'\n'));if(!e){E[k]={miss:1};continue;}const g=n=>(e.match(new RegExp(n+': \\{fileID: -?\\d+, guid: (\\w+)'))||[])[1];E[k]={icon:g('Icon'),def:g('ItemDefinition')};Object.values(E[k]).forEach(x=>x&&need.add(x));}
const P={};if(need.size)cp.execFileSync('git',['grep','-E',[...need].join('|'),'--','*.meta'],{cwd:root,maxBuffer:1e8}).toString().split('\n').forEach(l=>{const m=l.match(/^(.*?)\.meta:.*guid: (\w+)/);if(m)P[m[2]]=m[1];});
const T={_:new Date().toISOString().slice(0,10)+' 从工程读出;null = 没有品阶,贴白边'};let bad=0;
for(const k in map){const v=map[k];let r=null;if(v==='ink')r='ink';else if(v&&v.startsWith('cosmetic:')){const row=cos.find(c=>c[0]===v.slice(9));if(!row){console.log('目录里没有',k,v);bad++;}else r=row[3];}else if(v){const e=E[k];if(e.miss){console.log('目录里没有',k,v);bad++;}else if(e.def&&P[e.def]){const m=fs.readFileSync(path.join(root,P[e.def]),'utf8').match(/_?[rR]arity: (\d)/);r=m?R[+m[1]]:null;}}T[k]=r;console.log(k.padEnd(16),String(r).padEnd(10),(E[k]&&P[E[k].icon])||'');}
fs.writeFileSync(out,JSON.stringify(T,null,1));process.exit(bad?1:0);

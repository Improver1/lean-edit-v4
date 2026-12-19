'use strict';
const fs=require('node:fs'),path=require('node:path');
const L=require('./lean.cjs');
const root=fs.realpathSync(process.cwd()), cache=L.cacheFile+'.map';
const norm=s=>s.toLowerCase(),uniq=a=>[...new Set(a)];
const words=s=>s.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}][\p{L}\d]{2,}/gu)||[];
const stop=new Set('new the this that and for with keep return class async void final true false int double list string boolean number static test tests field file index rows query value valuekey flutter dart none both null from import using format change update add use code settings false عند على غير بدون ضمن بعد قبل كما حسب عند إلى صفر أضف فقط يعمل افحص اختبار اختبارات تعديل'.split(' '));
const testFile=f=>/(^|[/.\\_-])(?:tests?|specs?|__tests__)(?:[/.\\_-]|$)/i.test(f);
const doc=f=>/\.(md|rst|txt|svg|csv|lock|toml|xml|ya?ml)$/i.test(f);
const ui=f=>/(?:^|[\/_.-])(?:ui|views?|pages?|components?|widgets?|screens?|layouts?|sheet|dialog|panel|form|modal|controller|templates?|frontend)(?:[\/_.-]|$)/i.test(f);
const locale=f=>/(?:locali[sz]|i18n|l10n|locale|translations?|[\/_.-]strings?[./_-]|\.arb$|[\/_.-]messages[./_-])/i.test(f);
const configs={Micro:[1300,2],Focused:[3400,6],Batch:[8200,10],Deep:[10800,16]};
function classify(task){
 if(/migration|architecture|cross.service|rewrite|refactor.+(?:all|entire)|ترحيل|معمارية|إعادة هيكلة|عدة أقسام/i.test(task))return 'Deep';
 if(/(?:interface|screen|widget|front.?end|feature|تطوير|طوّر|شاشة|ميزة|نافذة|واجهة)/i.test(task)&&task.length>110||task.length>320)return 'Batch';
 if(task.length<160&&/typo|rename|label|colour|color|إملائ|لون|تسمية/i.test(task))return 'Micro';
 return 'Focused';
}
function memory(off){
 const fresh={version:4,index:{},outcomes:[]};
 if(off)return fresh;
 try{
  const s=fs.lstatSync(cache);
  if(s.isFile()&&s.size<24000000){
   const db=JSON.parse(fs.readFileSync(cache,'utf8'));
   if(db.version===4&&db.index&&Array.isArray(db.outcomes))return db;
  }
 }catch{}
 return fresh;
}
function save(db,off){
 if(off)return;
 const dest=cache+'.'+process.pid+'.tmp';
 try{
  if(!path.relative(root,L.cacheBase).startsWith('..')&&!path.isAbsolute(path.relative(root,L.cacheBase)))throw Error();
  fs.mkdirSync(L.cacheBase,{recursive:true,mode:0o700});
  if(fs.realpathSync(L.cacheBase)!==L.cacheBase)throw Error();
  db.outcomes=db.outcomes.slice(-40);
  const data=JSON.stringify(db);
  if(Buffer.byteLength(data)>23500000)throw Error();
  fs.writeFileSync(dest,data,{flag:'wx',mode:0o600});fs.renameSync(dest,cache);
 }catch{process.stderr.write('Project memory unavailable. Continuing locally.\n')}
}
function inspect(file){
 const raw=L.read(file);if(!raw)return;
 const defs=[],deps=[];
 const decl=/^\s*(?:(?:public|private|sealed|abstract|export|default|internal|open|partial|data|final|static|async|pub)\s+)*(?:class|enum|trait|def|fn|func|protocol|interface|record|function|struct|object|fun|type|module)\s+([\p{L}_$][\w$\p{L}]*)/u;
 raw.lines.forEach((s,i)=>{
  if(s.length>1500)return;
  const d=s.match(decl);
  if(d&&defs.length<400)defs.push([i+1,d[1]]);
  if(deps.length<100&&/^\s*(?:import|from|use|#include|require|export|using|(?:const|let|var).*require\()/.test(s)){
   const m=s.match(/['"<]([a-z0-9_@.\/:+-]+)['">]/i)||s.match(/(?:import|from|using|use)\s+([\w.:]+)/);
   if(m)deps.push(m[1].split('/').pop().replace(/^\.+/,'').slice(0,120));
  }
 });
 return {file,defs,deps:uniq(deps),stamp:L.fileStamp(file)};
}
function discover(task,opts){
 const off=opts.private,db=memory(off);
 const family=classify(task);
 const recent=db.outcomes.filter(o=>o.family===family).slice(-3);
 const escalate=recent.length>=2&&recent.slice(-2).every(o=>!o.passed&&o.mode===family);
 const mode=opts.mode||(escalate?({Micro:'Focused',Focused:'Batch',Batch:'Deep'})[family]:null)||family;
 if(!Object.hasOwn(configs,mode))throw Error('Unknown mode');
 const [defaultLimit,maxFiles]=configs[mode];
 const learned=db.outcomes.filter(o=>o.mode===mode&&o.passed&&o.tokens>0);
 const maxTokens=opts.limit||((learned.length>=2&&learned.slice(-2).every(o=>o.packed<defaultLimit*0.55)&&!escalate)?Math.max(1200,Math.floor(defaultLimit*0.85)):defaultLimit);
 if(!Number.isInteger(maxTokens)||maxTokens<600||maxTokens>32000)throw Error('Use 600..32000 tokens');
 const raw=uniq(task.match(/[\p{L}_][\p{L}\d_$]{2,}/gu)||[]);
 const declared=uniq(task.match(/(?<![\w.:/\\-])(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.[a-z][a-z0-9]{0,8}(?![\w/\\])/g)||[]).filter(f=>!/\.(?:exe|bat|sh|dll|cmd)$/i.test(f));
 const terms=uniq(raw.map(norm).filter(w=>w.length>=4&&!stop.has(w)));
 const signals=uniq(raw.filter(t=>/[a-z][A-Z]|[a-z]_[a-z]/.test(t)&&!stop.has(norm(t))).map(norm));
 const hints=uniq(raw.flatMap(words).filter(s=>!stop.has(s)&&s.length>=4));
 const wanted=declared.map(norm);
 const scopes=(opts.paths||['.']).map(s=>L.checked(s,true));
 let pool=L.inventory(scopes,[]).filter(f=>!(/\.(?:min\.css|wasm|ico|ttf|bin|map|pdf|svg|woff2?|chunk\.js|pdb|apk|aab)$/i.test(f)));
 const size=pool.length,limit=opts.maxFiles||3500;
 if(!Number.isSafeInteger(limit)||limit<1||limit>30000)throw Error('Invalid inventory cap.');
 const fileRank=f=>wanted.includes(norm(path.basename(f)))||wanted.includes(norm(f))?1000:hints.filter(h=>norm(f).includes(h)).length*5+(testFile(f)?1:0);
 if(size>limit){
  const ranked=pool.map(file=>({file,rank:fileRank(file)})).sort((a,b)=>b.rank-a.rank);
  pool=ranked.slice(0,limit).map(o=>o.file);
 }
 let reused=0,bytes=0,skipped=0;
 const index=[],byBase=new Map(),edges=new Map(),keys=new Set();
 for(const f of pool){
  const id=L.hash(f),m=db.index[id];
  let rec;
  try{
   if(m?.file===f&&m.stamp===L.fileStamp(f)){rec=m;reused++}
   else{
    const b=fs.statSync(f).size;
    if(b>4194304||bytes+b>96*1024*1024){skipped++;continue}
    bytes+=b;rec=inspect(f);
   }
  }catch{skipped++;continue}
  if(!rec)continue;
  keys.add(id);index.push(rec);db.index[id]=rec;
  const name=path.basename(f);
  for(const key of uniq([name,path.parse(name).name])){
   if(!byBase.has(key))byBase.set(key,[]);
   byBase.get(key).push(f);
  }
 }
 if(scopes[0]==='.'&&size<=limit)for(const id in db.index)if(!keys.has(id))delete db.index[id];
 if(Object.keys(db.index).length>limit*2)db.index=Object.fromEntries([...keys].map(id=>[id,db.index[id]]));
 for(const r of index){
  const dest=uniq(r.deps.flatMap(d=>byBase.get(d)||byBase.get(d.split(/[.:]/).pop())||[])).filter(f=>f!==r.file).slice(0,60);
  r.links=dest;
  for(const f of dest){if(!edges.has(f))edges.set(f,[]);edges.get(f).push(r.file)}
 }
 // Discard common symbols and select discoverable identifiers before matching prose.
 const names=new Set(index.flatMap(r=>r.defs.map(d=>norm(d[1]))));
 const important=uniq([...signals,...terms.filter(t=>names.has(t))]);
 const specific=important.filter(w=>names.has(w)||w.length>=7&&!declared.some(f=>testFile(f)&&norm(path.parse(f).name)===w));const anchors=specific.length?specific:important.length?important:terms.filter(t=>t.length>=5).slice(0,18);
 const stems=uniq(anchors.flatMap(s=>s.length>=8?[s.slice(0,Math.max(7,s.length-1))]:[]));
 const candidates=[],core=new Set();
 for(const r of index){
  const f=r.file,b=norm(path.basename(f));
  const explicit=wanted.includes(norm(f))||wanted.includes(b);
  if(doc(f)&&!explicit&&!locale(f))continue;
  const own=r.defs.filter(([i,d])=>important.includes(norm(d)));
  const strong=explicit||own.length;
  const prefix=stems.some(t=>norm(f).replace(/[_-]/g,'').includes(t));
  const named=words(path.parse(f).name).filter(t=>hints.includes(t)||hints.includes(t.replace(/s$/,'')));
  const rank=(explicit?140:0)+own.length*85+(prefix?10:0)+named.length*9;
  if(strong)core.add(f);
  candidates.push({r,f,rank,explicit,own});
 }
 const activeFiles=new Set(candidates.filter(c=>c.rank>0||c.r.links.some(f=>core.has(f))).map(c=>c.f));
 // Literal search covers dynamic consumers even without imports.
 const extra=uniq([...anchors,...stems]).slice(0,30);
 if(extra.length){
  try{for(const f of L.inventory(scopes,extra))activeFiles.add(f)}catch{L.notices.add('Partial literal inventory')}
 }
 const rows=[];
 let scanSize=0;
 for(const c of candidates.sort((a,b)=>b.rank-a.rank)){
  if(!activeFiles.has(c.f))continue;
  if((scanSize+=fs.statSync(c.f).size)>64*1024*1024){skipped++;break}
  const src=L.read(c.f);if(!src)continue;
  const hits=[],matched=new Set();
  src.lines.forEach((line,i)=>{
   const l=norm(line.slice(0,1500));
   let ok=false;
   for(const w of anchors)if(l.includes(w)){matched.add(w);ok=true}
   if(ok||stems.some(t=>l.includes(t)))hits.push(i+1);
  });
  const related=c.r.links.some(f=>core.has(f));
  if(!c.rank&&!hits.length)continue;
  const score=c.rank+Math.min(hits.length,10)*3+matched.size*10+(ui(c.f)&&hits.length?28:0)+(related?8:0);
  rows.push({...c,score,hits,src});
 }
 rows.sort((a,b)=>b.score-a.score||a.f.localeCompare(b.f));
 const eligible=rows.filter(c=>(c.explicit||(!testFile(c.f)&&!locale(c.f)))&&(c.explicit||c.own.length||c.hits.length||!core.size));
 const top=eligible.slice(0,Math.max(1,maxFiles-2));
 if(!top.length)throw Error('No primary sources found. Supply a path or identifier, or use scoped editing.');
 const plans=new Map(),dictionary=new Set();
 const pick=(c,mode,lo,hi,weight)=>{
  const lines=c.src.lines;
  let end=lines.length;if(lines[end-1]===''&&end>1)end--;
  const a=Math.max(1,lo),b=Math.min(end,hi);if(a>b)return;
  if(!plans.has(c.f))plans.set(c.f,{mode,file:c.f,src:c.src,windows:[]});
  plans.get(c.f).windows.push({a,b,weight});
 };
 for(const c of top){
  const lines=c.src.lines,len=lines.length;
  const mode=c.explicit||c.own.length||ui(c.f)||!core.size||(!c.r.links.some(f=>core.has(f))&&c.hits.length>1)?'edit':'read';
  const base=(mode==='edit'?80:15)+(c.explicit?12:0);
  const anchorsHere=uniq([...c.own.map(d=>d[0]),...c.hits]);
  pick(c,mode,1,Math.min(10,len),base);
  if(len<=120||ui(c.f)&&len<=360&&c.hits.length>1&&mode==='edit'){
   pick(c,mode,1,len,base+8);
  }else{
   const blocks=c.r.defs.filter(([i])=>/^\S/.test(lines[i-1]));
   if(c.explicit&&!anchorsHere.length)pick(c,mode,1,Math.min(85,len),base+4);
   for(const i of anchorsHere.slice(0,38)){
    const j=blocks.findLastIndex(([n])=>n<=i);
    const start=blocks[j]?.[0],end=(blocks[j+1]?.[0]||len+1)-1;
    const def=blocks[j]?.[1]||'';
    const importantBlock=c.own.some(d=>d[0]===start)||hints.some(h=>norm(def).includes(h)&&h.length>=5);
    if(start&&end-start<215&&(importantBlock||ui(c.f)&&end-start<130))pick(c,mode,start-1,end,base+(importantBlock?28:9));
    else pick(c,mode,i-(ui(c.f)?18:5),i+(ui(c.f)?12:6),base+2);
   }
   if(c.own.length)for(const [i] of c.own)pick(c,mode,i-2,i+20,base+20);
   if(ui(c.f)&&!c.own.length){
    const siblings=blocks.filter(([n,name])=>words(name).some(w=>hints.includes(w)&&w.length>4)&&!anchorsHere.includes(n));
    for(const [n,name] of siblings.slice(0,5)){
     const end=(blocks.find(([k])=>k>n)?.[0]||len+1)-1;
     if(end-n<75)pick(c,mode,n,end,base-3);
     lines.forEach((s,j)=>{if(s.includes(name+'(')&&j+1<n)pick(c,mode,j-2,j+6,base-1)});
    }
   }
   if(mode==='read'&&c.hits.length&&c.hits.length<4){
    for(const [n] of c.r.defs.slice(0,2))pick(c,mode,n,n+4,base+1);
    const callers=top.filter(o=>o.r.links.includes(c.f));
    const called=new Set();
    for(const a of callers)for(const i of a.hits)for(const m of a.src.lines[i-1].matchAll(/\.(\w+)\(/g))called.add(m[1]);
    lines.forEach((s,j)=>{if(called.has(L.signature(s))&&!/=>/.test(s))pick(c,mode,j+1,j+2,base+3)});
   }
  }
  if(ui(c.f))for(const s of lines){
   const m=s.match(/(?:\b(?:tr|translate|t|i18n|gettext|localize|lang)|\.\w*(?:tr|text))\(\s*['"]([\w.-]{3,72})['"]/i);
   if(m)dictionary.add(m[1]);
  }
 }
 if(dictionary.size)for(const r of index.filter(r=>locale(r.file)&&!testFile(r.file)).slice(0,22)){
  const src=L.read(r.file);if(!src)continue;
  const c={src,f:r.file};
  src.lines.forEach((s,i)=>{const m=s.match(/^\s*['"]?([\w.-]{3,72})['"]?\s*[:=]/);if(m&&dictionary.has(m[1]))pick(c,'edit',i,i+2,76)});
 }
 const test=rows.find(c=>testFile(c.f)&&c.hits.length);
 if(test&&mode!=='Micro'){
  pick(test,'read',1,Math.min(45,test.src.lines.length),46);
  for(const i of test.hits.slice(0,5))pick(test,'read',i-1,i+2,36);
 }
 // Budget for entire windows, keeping high priority definitions and UI paths intact.
 const {Tiktoken}=require('./vendor/lite.cjs'),enc=new Tiktoken(require('./vendor/o200k_base.cjs'));
 const count=s=>enc.encode(s,[],[]).length;
 let left=maxTokens-count(task)-590;
 const windows=[...plans.values()].flatMap(p=>p.windows.map(w=>({...w,p}))).sort((a,b)=>b.weight-a.weight);
 let cut=false;
 const used=new Map();
 for(const {a,b,p} of windows){
  if(used.size>=maxFiles&&!used.has(p.file)){cut=true;continue}
  const taken=used.get(p.file)||new Set(),args=[];
  for(let i=a;i<=b;i++)if(!taken.has(i))args.push(i);
  if(!args.length)continue;
  const need=count(args.map(i=>i+'|'+p.src.lines[i-1]+'\n').join(''))+(taken.size?0:count(p.file)+12);
  if(need>left){cut=true;continue}
  left-=need;args.forEach(i=>taken.add(i));used.set(p.file,taken);
 }
 const files=[];
 for(const p of plans.values()){
  if(!used.has(p.file))continue;
  const ranges=[];
  for(const i of [...used.get(p.file)].sort((a,b)=>a-b)){
   const last=ranges.at(-1);
   if(last&&last[1]===i-1)last[1]=i;else ranges.push([i,i]);
  }
  files.push({file:p.file,mode:p.mode,ranges});
 }
 for(const file of uniq([...declared.filter(f=>f.includes('/')&&testFile(f)&&!fs.existsSync(f)),...(opts.create||[])])){
  if(!files.some(s=>s.file===file))files.push({file,mode:'new'});
 }
 if(!files.some(f=>f.mode==='edit'))throw Error('Insufficient scope. Narrow the task or increase the packet budget.');
 const metadata=[];
 for(const f of ['pubspec.yaml','package.json','pyproject.toml','Cargo.toml','go.mod','composer.json','pom.xml','build.gradle']){
  if(!pool.includes(f))continue;
  const rows=L.read(f)?.lines||[];
  const hint=rows.slice(0,70).find(s=>/^\s*(?:["']?name["']?\s*[:=]|module\s+|<artifactId>|namespace\s+)/.test(s));
  if(hint&&hint.length<130)metadata.push(f+' '+hint.trim());
 }
 const summary={mode,family,maxTokens,inventory:size,indexed:index.length,skipped,reused,partial:cut||size>pool.length||!!skipped||L.notices.size>0,notices:[...L.notices],files,
 relations:files.map(({file})=>({file,imports:db.index[L.hash(file)]?.links||[],consumers:(edges.get(file)||[]).slice(0,20)})),
 history:learned.length,estimate:learned.length?Math.round(learned.reduce((n,x)=>n+x.tokens,0)/learned.length):null};
 save(db,off);
 return {summary,spec:{task:task+(metadata.length?'\nProject metadata: '+metadata.join(' | '):''),files,maxTokens}};
}
module.exports={discover,save,memory,cache,classify,configs};





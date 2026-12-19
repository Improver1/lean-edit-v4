#!/usr/bin/env node
'use strict';
// Node 18.3+, one local process per batch. Repository data is never executed.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {parseArgs}=require('node:util'),{spawnSync}=require('node:child_process');
const {createHash,randomBytes}=require('node:crypto'),{createInterface}=require('node:readline');
const hash=s=>createHash('sha256').update(s).digest('hex');
const help=[
 'node lean.cjs [-t ticket] [-p folder/file] "literal" ["alternative"...]  OR, insensitive',
 '  --focus  source windows with matching paths and nearby symbols (1200 tokens)',
 '  --plan NEW.json   emit a read-only starter plan for batch.cjs from visible lines',
 '  -m [hints]  map folders or rank paths, definitions and related tests',
 '  -o file     outline with imports   -l references only   -c 1 context',
 '  -r file:1-20   ranges; -o, -p, -r and --log FILE can repeat and combine',
 '  -n 6 files   -b 750 output tokens   --fresh repeat seen lines   --stats usage',
 '  --no-store no local state   --forget remove local project metadata',
 '  Example: node lean.cjs -t fix32 -p src -p test "parse" "invalid" -r src/api.js:8-17',
 'Use a new -t for each task. Counts use o200k_base, exclude commands and chat.',
 'Search skips ignored/generated, binary, hidden and >4 MiB files. Use -r for large text.',
 'Local cache stores relative paths, symbols, dependency basenames, fingerprints and counters.',
 'Keys, source bodies and raw query strings are not saved. LEAN_V4_STORE overrides cache base.'
].join('\n');
const options={plan:{type:'string'}};
for(const k of ['r','p','o','log','b','n','t','c']) options[k]={type:'string',multiple:['r','p','o','log'].includes(k)};
for(const k of ['focus','m','l','stats','fresh','no-store','forget','help']) options[k]={type:'boolean'};
const clean=s=>s.replace(/\x1b\[[\d;?]*[ -/]*[@-~]/g,'').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,'');
const slash=s=>s.split(path.sep).join('/');
const root=fs.realpathSync(process.cwd());
const lower=s=>s.toLowerCase();
const genDirs=['node_modules','dist','build','coverage','target','vendor','venv','__pycache__','Pods','out','.git'];
const skip=/(\.min\.(?:css|js)|\.lock|\.map|\.generated\.\w+|\.(g|freezed)\.dart|package-lock\.json|pnpm-lock\.yaml|\.(?:zip|tar|gz|7z|rar|exe|dll|so|jar|png|jpg|webp|gif|ttf|woff2?|otf|pdf|mp[34]|ico|bin|log|db|sqlite|class|pyc))$/i;
const secret=/(^|\/)(?:\.env(?:\..*)?|[^/]*\.(?:env|pem|p12|pfx|jks|keystore|key)|id_(?:rsa|ed25519)|(?:key|local)\.properties|\.npmrc|\.netrc|credentials(?:\..*)?|secrets?(?:\..*)?|service[-_]?account[^/]*\.json)$/i;
const sizeLimit=4*1024*1024;
function inside(s) {
  const relative=path.relative(root,s);
  return relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
}
function checked(p,folder=false){
  if(!p||/[\r\n\x00]/.test(p))throw Error('Invalid path');
  const abs=path.resolve(root,p);
  if(!inside(abs))throw Error('Choose a path inside the project.');
  const real=fs.realpathSync(abs);
  if(!inside(real)||real!==abs)throw Error('Symlinks and external paths are excluded.');
  const file=slash(path.relative(root,real)||'.');
  if(secret.test(file)||file.split('/').includes('.git'))throw Error('Excluded private file.');
  const st=fs.statSync(real);
  if(!st.isFile() && !(folder&&st.isDirectory()))throw Error('Expected a regular file.');
  return file;
}
function allowed(file){
  return file && !/[\x00-\x1f]/.test(file) && !secret.test(file) && !skip.test(file) &&
    file.split('/').every(part=>!part.startsWith('.')&&!genDirs.includes(part));
}
const cacheBase=path.resolve(process.env.LEAN_V4_STORE||path.join(process.env.LOCALAPPDATA||os.homedir(),'.cache','lean-edit-v4'));
const cacheFile=path.join(cacheBase,hash(root)+'.json');
const empty=()=>({version:4,files:{},tasks:{},counts:{runs:0,tokens:0,skipped:0}});
let v,terms,db,task,store,cap,context,n,tk,used=0,skipped=0,cut=false;
const notices=new Set(), sources=new Map(), headers=new Set(), delivered=new Map(), results=[];
function getState(){
  if(!store)return empty();
  try{
    const stat=fs.lstatSync(cacheFile);
    if(!stat.isFile()||stat.size>32*1024*1024)return empty();
    const x=JSON.parse(fs.readFileSync(cacheFile,'utf8'));
    if(x.version===4&&x.files&&x.tasks&&x.counts)return x;
  }catch(e){if(e.code!=='ENOENT')notices.add('cache rebuilt');}
  return empty();
}
function save(){
  if(!store)return;
  const temp=cacheFile+'.'+randomBytes(8).toString('hex')+'.tmp';
  try {
    fs.mkdirSync(cacheBase,{recursive:true,mode:0o700});
    if(inside(fs.realpathSync(cacheBase)))throw Error('Cache inside repository');
    for(const k of Object.keys(db.tasks))if(Date.now()-db.tasks[k].time>7*86400000)delete db.tasks[k];
    const trim=(o,count)=>Object.fromEntries(Object.entries(o).sort((a,b)=>b[1].time-a[1].time).slice(0,count));
    db.tasks=trim(db.tasks,24);
    db.files=trim(db.files,3000);
    for(const t of Object.values(db.tasks))t.seen=trim(t.seen,150);
    fs.writeFileSync(temp,JSON.stringify(db),{mode:0o600,flag:'wx'});
    fs.renameSync(temp,cacheFile);
  } catch(e) {try{fs.unlinkSync(temp)}catch{} process.stderr.write('Local metadata could not be saved.\n');}
}
function key(file){return hash(file).slice(0,32)}
function fileStamp(file){
  const s=fs.statSync(file,{bigint:true});
  return [s.size,s.mtimeNs,s.ctimeNs,s.ino].join('.');
}
function cli(name,args){
  const r=spawnSync(name,args,{cwd:root,windowsHide:true,encoding:'utf8',shell:false,maxBuffer:64*1024*1024});
  if(r.error?.code==='ENOENT')return null;
  if(r.error)throw r.error;
  if(r.status!==0&&!(name==='rg'&&r.status===1))throw Error('Search incomplete. '+clean(r.stderr).slice(0,160));
  return r.stdout.split('\0').filter(Boolean).map(x=>slash(x).replace(/^\.\//,''));
}
const exclusions=[...genDirs.map(d=>d+'/'),'*.min.js','*.min.css','*.map','*.lock','*.log','*.g.dart','*.freezed.dart','*.generated.*','*.key','*.env','*.pem','*.keystore','*.jks','credentials*','key.properties','local.properties','secrets.*'];
function inventory(scopes,patterns){
  const args=['--no-config','--no-require-git','-0','--max-filesize','4M'];
  for(const g of exclusions)args.push('--iglob','!'+g);
  if(patterns.length){
    args.push('-l','-F','-i');
    for(const q of patterns)args.push('-e',q);
  }else args.push('--files');
  const found=cli('rg',[...args,'--',...scopes]);
  if(found!==null)return Array.from(new Set(found.filter(allowed))).sort();
  const fallback=[];
  function walk(p){
    if(fs.lstatSync(p).isSymbolicLink())return;
    if(fs.statSync(p).isFile()){if(allowed(p))fallback.push(p);return;}
    if(fs.existsSync(path.join(p,'.gitignore'))||fs.existsSync(path.join(p,'.ignore'))){
      notices.add('No rg, ignored tree skipped. Use -r.');return;
    }
    for(const item of fs.readdirSync(p,{withFileTypes:true})){
      const s=slash(path.join(p,item.name));
      if(!item.isSymbolicLink()&&allowed(s))walk(s);
    }
  }
  if(fs.existsSync('.git')){
    try{
      const names=cli('git',['-c','core.fsmonitor=false','ls-files','-z','--cached','--others','--exclude-standard','--',...scopes]);
      if(names)return [...new Set(names.filter(allowed))].sort();
    }catch{notices.add('git unavailable');}
  }
  for(const s of scopes)walk(s);
  return [...new Set(fallback)].sort();
}
function read(file){
  if(sources.has(file))return sources.get(file);
  if(!fs.existsSync(file))return;
  const real=fs.realpathSync(file);
  if(!inside(real)||real!==path.resolve(file)||secret.test(file))return;
  const st=fs.statSync(file);
  if(!st.isFile()||st.size>sizeLimit)return;
  const data=fs.readFileSync(file);
  if(data.includes(0))return;
  const s={lines:data.toString('utf8').replace(/^\ufeff/,'').split(/\r?\n/),sig:hash(data)};
  if(sources.size<10)sources.set(file,s);
  return s;
}
function signature(s){
  const t=s.trim().slice(0,256);
  if(!t||/^(?:return|if|for|switch|else|while|catch|new|throw|assert|await|print)\b/.test(t))return '';
  const m=t.match(/^(?:(?:[\w$<>.,?\[\]]+)\s+){0,6}(?:class|struct|interface|trait|enum|type|def|fn|func|function|record|module|sub|fun|protocol|object|get|set|const|let|var|val)\s+([\p{L}_$][\w$\p{L}]*)/u)||
    t.match(/^(?:(?:[\w$<>.,?\[\]]+)\s+){1,6}([\p{L}_$][\w$\p{L}]*)\s*\(/u)||
    t.match(/^(?:async\s+)?([\w$]+)\s*\([^;]*\)\s*(?:\{|=>|:)/)||
    t.match(/^(?:create\s+(?:or\s+replace\s+)?(?:procedure|table|view|function)\s+|#\s*define\s+)([\w$]+)/i);
  return m?m[1].slice(0,70):'';
}
function outline(file){
  const id=key(file),stamp=fileStamp(file),old=db.files[id];
  if(old?.file===file&&old.stamp===stamp){old.time=Date.now();return old;}
  const src=read(file);
  if(!src)return;
  const defs=[],deps=new Set();
  for(let i=0;i<src.lines.length&&defs.length<140;i++){
    const line=src.lines[i].trim().slice(0,256),name=signature(line);
    if(name)defs.push([i+1,name]);
    if(deps.size<30&&/^(?:import|from|use|require|#include|export)\b/.test(line)){
      const dep=line.match(/['"<]([a-zA-Z0-9_@.\/:+-]+)['">]/)||line.match(/^(?:import|from|use)\s+([\w.:]+)/);
      if(dep)deps.add(dep[1].split('/').pop().slice(0,70));
    }
  }
  const meta={file,stamp,defs,deps:[...deps],time:Date.now()};
  db.files[id]=meta;
  return meta;
}
function count(text){
  if(!tk){
    const {Tiktoken}=require('./vendor/lite.cjs');
    tk=new Tiktoken(require('./vendor/o200k_base.cjs'));
  }
  return tk.encode(text,[],[]).length;
}
function add(s){
  s=clean(s)+'\n';
  if(s.length>(cap-used)*14||used+count(s)>cap-18){cut=true;return false;}
  used+=count(s);
  results.push(s);return true;
}
function short(s,width,col=0){
  if(s.length<=width)return s;
  const pos=Math.max(0,Math.min(s.length-width,col-Math.floor(width/3)));
  return (pos?'…':'')+s.slice(pos,pos+width).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g,'')+(pos+width<s.length?'…':'');
}
function mapRepo(scopes){
  const names=inventory(scopes,[]);
  const all=new Set(names),groups=new Map();
  if(scopes.length===1&&scopes[0]==='.')for(const [id,m] of Object.entries(db.files)){
    if(!all.has(m.file)||!fs.existsSync(m.file)||m.stamp!==fileStamp(m.file))delete db.files[id];
  }
  for(const f of names){
    const folder=f.split('/').slice(0,-1).slice(0,2).join('/')||'.';
    groups.set(folder,1+(groups.get(folder)||0));
  }
  const parts=terms.flatMap(t=>t.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^\p{L}\d]+/u)).filter(t=>t.length>=2);
  if(!parts.length){
    add(names.length+' paths · '+[...groups].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([k,v])=>k+'='+v).join(' '));
    const roots=names.filter(s=>!s.includes('/')&&/(?:package.json|go.mod|pubspec.yaml|pom.xml|makefile|cargo.toml|pyproject.toml|gradle|\\.sln|\\.csproj|requirements.txt)$/i.test(s));
    if(roots.length)add(roots.slice(0,12).join(' '));
    if(scopes[0]==='.')return;
  }
  const sorted=[];
  for(const file of names){
    const base=lower(path.basename(file)),s=lower(file);
    const meta=db.files[key(file)];
    let score=0;
    for(const k of parts){
      if(base.includes(k))score+=6;
      else if(s.includes(k))score+=3;
      else if(meta&&meta.stamp===fileStamp(file)&&meta.defs.some(x=>lower(x[1]).includes(k)))score+=2;
    }
    if(score||!parts.length)sorted.push({file,score});
  }
  sorted.sort(order);
  if(parts.length&&!sorted.length){notices.add('No path matches. Try literal search.');return;}
  for(const {file} of sorted.slice(0,n))showOutline(file,true);
  if(sorted.length>n)cut=true;
}
function showOutline(file,brief=false){
  const meta=outline(file);
  if(!meta){notices.add('Binary or large file. Use -r.');return;}
  const lines=meta.defs.slice(0,brief?5:140).map(([i,d])=>d+'@'+i);
  if(brief){add(file+(lines.length?' '+lines.join(' '):'')+(meta.defs.length>5?' …':''));return;}
  add(file);
  if(meta.deps.length)add('imports '+meta.deps.join(' '));
  for(let i=0;i<lines.length;i+=6)if(!add(lines.slice(i,i+6).join(' ')))break;
}
function order(a,b){return b.score-a.score||a.file.length-b.file.length||(a.file<b.file?-1:1)}

function wasSeen(file,sig,no){
  if(v.fresh||!v.t||!store)return false;
  const prev=task.seen[key(file)];
  return prev?.sig===sig && prev.ranges.some(([a,b])=>a<=no&&no<=b);
}
function sendLines(file,sig,pairs,exact=false){
  if(!delivered.has(file))delivered.set(file,{sig,lines:new Set()});
  const sent=delivered.get(file).lines;
  let prev=-1;
  for(const [no,line] of pairs){
    if(sent.has(no))continue;
    if(wasSeen(file,sig,no)){skipped++;continue;}
    const begin=headers.has(file)?'':file+'\n';
    const body=(prev===no-1?'':no+'|')+line;
    if(!add(begin+body)){
      if(!exact&&!headers.has(file))add(file+' @'+no);
      return false;
    }
    prev=no;sent.add(no);headers.add(file);
  }
  return true;
}
function remember(){
  if(!v.t||!store)return;
  for(const [file,{sig,lines}] of delivered){
    if(!lines.size)continue;
    const id=key(file),old=task.seen[id];
    const parts=old?.sig===sig?old.ranges.slice():[];
    for(const i of lines)parts.push([i,i]);
    parts.sort((a,b)=>a[0]-b[0]);
    const ranges=[];
    for(const [i,j] of parts){
      const last=ranges.at(-1);
      if(last&&i<=last[1]+1)last[1]=Math.max(j,last[1]);
      else ranges.push([i,j]);
    }
    task.seen[id]={sig,ranges:ranges.slice(-160),time:Date.now()};
  }
}
async function ranges(){
  const groups=new Map();
  for(const range of v.r||[]){
    const m=/^(.+):(\d+)(?:-(\d+))?$/.exec(range);
    if(!m)throw Error('Use -r file:start-end');
    const file=checked(m[1]),a=+m[2],b=+(m[3]||m[2]);
    if(a<1||a>b||!Number.isSafeInteger(b))throw Error('Invalid 1-based range.');
    if(!groups.has(file))groups.set(file,[]);
    groups.get(file).push([a,b]);
  }
  for(const [file,intervals] of groups){
    const src=read(file);
    if(!src&&fs.statSync(file).size<=sizeLimit)throw Error('Binary file.');
    const end=Math.max(...intervals.map(k=>k[1]));
    if(src){
      const want=new Set();
      for(const [a,b] of intervals){
        if(b>src.lines.length)notices.add('EOF '+src.lines.length);
        for(let i=a;i<=Math.min(b,src.lines.length);i++)want.add(i);
      }
      const numbered=function*(){for(const i of [...want].sort((a,b)=>a-b))yield [i,src.lines[i-1]];};
      sendLines(file,src.sig,numbered(),true);
    }else{
      const stream=fs.createReadStream(file,{encoding:'utf8'});let i=0;
      try{
        for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
          if(line.includes('\0'))throw Error('Binary file.');
          i++;
          if(intervals.some(([a,b])=>i>=a&&i<=b)){
            // Large files are always reread; they are not fingerprinted by content.
            if(!add((headers.has(file)?'':file+'\n')+i+'|'+line))break;
            headers.add(file);
          }
          if(i>=end)break;
        }
      }finally{stream.destroy();}
      if(!cut&&i<end)notices.add('EOF '+i);
    }
  }
}
function search(scopes){
  const words=[...new Set(terms.map(lower))];
  const found=inventory(scopes,terms),rows=[],hitsByWord=new Set();
  for(const file of found){
    const src=read(file);
    if(!src)continue;
    const picks=new Map(),refs=[];
    let total=0,best=0;
    for(let i=0;i<src.lines.length;i++){
      const line=src.lines[i],s=lower(line);
      const positions=words.map(w=>s.indexOf(w));
      if(!positions.some(pos=>pos>=0))continue;
      total++;
      const name=lower(signature(line));
      const comment=/^\s*(?:\/\/|# |\/\*|\* |<!--|-- )/.test(line);
      for(let j=0;j<words.length;j++){
        const col=positions[j];
        if(col<0)continue;
        hitsByWord.add(j);
        const q=words[j],end=col+q.length;
        const exact=(col===0||!/\w/.test(s[col-1]))&&(end===s.length||!/\w/.test(s[end]));
        const score=(exact?5:0)+(name===q?14:name?4:0)+(comment?-10:0)+
          (/^\s*(?:import|from|export|require)\b/.test(line)?3:0)+
          (/^['"]?\s*[:=]/.test(s.slice(end,end+12))?3:0)+
          (/(^|[./_])(test|tests|spec)\b|_test\./i.test(file)?1:0);
        if(!picks.has(j))picks.set(j,[]);
        const list=picks.get(j);
        if(list.length<30||score>list.at(-1).score){
          list.push({i:i+1,col,score});
          list.sort((a,b)=>b.score-a.score||a.i-b.i);if(list.length>30)list.pop();
        }
        best=Math.max(score,best);
      }
      if(refs.length<72)refs.push(i+1);
    }
    if(total)rows.push({file,total,refs,picks,score:best+3*(picks.size-1),sig:src.sig});
    if(!headers.has(file))sources.delete(file);
  }
  if(!rows.length){notices.add('No literal hits in scope.');return;}
  if(hitsByWord.size<words.length)notices.add('No hits #'+words.map((_,j)=>hitsByWord.has(j)?0:j+1).filter(Boolean).join(','));
  rows.sort(order);
  const preferred=new Set();
  for(let j=0;j<words.length;j++){
    let top;
    for(const row of rows)if(row.picks.has(j)&&(!top||row.picks.get(j)[0].score>top.picks.get(j)[0].score))top=row;
    if(top)preferred.add(top);
  }
  const picked=[...new Set([...preferred,...rows])].slice(0,n);
  if(picked.length<rows.length)notices.add('sample '+picked.length+'/'+rows.length+' files');
  if(v.l){
    for(const r of picked)add(r.file+':'+r.refs.join(',')+(r.total>r.refs.length?'…('+r.total+')':''));
    return;
  }
  const slots=[];
  for(const r of picked){
    const src=read(r.file);
    if(!src||src.sig!==r.sig){notices.add('File changed, rerun.');continue;}
    const meta=outline(r.file);
    if(v.focus && cap-used>100 && !headers.has(r.file)){
      const ids=r.refs.slice(0,8);
      const near=new Set();
      for(const i of ids){
        const def=meta?.defs.filter(([line])=>line<=i).pop();
        if(def)near.add(def[1]+'@'+def[0]);
      }
      // Keep each window self-identifying even if the budget runs out before later files.
      r.legend=' ['+ids.join(',')+(r.total>ids.length?' +'+(r.total-ids.length):'')+'] '+[...near].slice(0,4).join(' ');
    }
    const chosen=new Map();
    for(let round=0;round<30;round++)for(const list of r.picks.values()){
      const hit=list[round];
      if(hit&&!chosen.has(hit.i))chosen.set(hit.i,hit.col);
    }
    r.src=src;r.chosen=chosen;r.numbers=new Set();
    if(chosen.size<r.total)notices.add('sampled lines');
    let ix=0;for(const i of chosen.keys())slots.push([ix++,r,i]);
  }
  slots.sort((a,b)=>a[0]-b[0]);
  let estimate=used;
  if(v.focus){
    for(const [,r,i] of slots){
      if(estimate>=cap*0.62)break;
      if(wasSeen(r.file,r.sig,i))continue;
      r.numbers.add(i);
      estimate+=count(short(r.src.lines[i-1],340,r.chosen.get(i)||0))+3;
    }
  }
  for(const [,r,i] of slots){
    if(estimate>=cap){cut=true;break;}
    for(let j=Math.max(1,i-context);j<=Math.min(i+context,r.src.lines.length);j++){
      if(r.numbers.has(j))continue;
      if(wasSeen(r.file,r.sig,j)){r.numbers.add(j);continue;}
      const text=short(r.src.lines[j-1],340,r.chosen.get(j)||0);
      estimate+=count(text)+1;
      r.numbers.add(j);
    }
  }
  for(const r of picked){
    if(!r.src)continue;
    const pairs=[...r.numbers].sort((a,b)=>a-b).map(i=>[i,short(r.src.lines[i-1],340,r.chosen.get(i)||0)]);
    if(r.legend && pairs.some(([i])=>!wasSeen(r.file,r.sig,i)) && add(r.file+r.legend))headers.add(r.file);
    sendLines(r.file,r.sig,pairs);
    // Never mark an abbreviated line as fully read.
    const deliveredSet=delivered.get(r.file).lines;
    for(const [i,text] of pairs)if(text!==r.src.lines[i-1])deliveredSet.delete(i);
  }
}
async function log(file){
  file=checked(file);
  const errors=new Map(),tail=new Map(),distinct=new Set();
  let no=0;
  for await(const raw of createInterface({input:fs.createReadStream(file),crlfDelay:Infinity})){
    no++;
    const line=clean(raw).trim();
    if(!line)continue;
    const pos=line.search(/(?:\b(?:fail(?:ed|ure|ures)?|fatal|panic|error|exception|assertionerror|traceback|not ok|expected|actual)\b|\w+(?:Error|Exception):|\[E\]|فشل|خطأ)/i);
    const shortLine=short(line,260,Math.max(pos,0));
    if(pos>=0&&errors.size<12&&!distinct.has(shortLine)){
      distinct.add(shortLine);errors.set(no,shortLine);
    }
    tail.set(no,shortLine);if(tail.size>4)tail.delete(tail.keys().next().value);
  }
  add(file+' · '+no+' lines');
  const chosen=new Map([...tail].reverse());
  for(const [i,s] of errors)chosen.set(i,s);
  for(const [i,s] of chosen)if(!add(i+'|'+s))break;
}
function flags(){
  const parsed=parseArgs({options,allowPositionals:true});
  v=parsed.values; terms=parsed.positionals;
  if(terms.length>32||terms.some(s=>!s.trim()||/[\r\n]/.test(s)||s.length>512))throw Error('Use 1–32 short single-line literals.');
  const num=(key,d,a,b)=>{
    const x=Number(v[key]??d);
    if(!Number.isSafeInteger(x)||x<a||x>b)throw Error('-'+key+' accepts '+a+'..'+b);
    return x;
  };
  cap=num('b',v.focus?1200:750,60,32000);context=num('c',v.focus?3:1,0,120);n=num('n',6,1,50);
}
async function main(){
  flags();
  if(!process.argv[2]||v.help){console.log(help);return;}
  store=!v['no-store']&&!inside(cacheBase);
  if(v.forget){
    if(!store)throw Error('Cache unavailable.');
    if(fs.existsSync(cacheFile))fs.unlinkSync(cacheFile);
    console.log('Project metadata cleared.');return;
  }
  db=getState();
  const id=v.t?hash(v.t):'default';
  task=db.tasks[id]??={time:0,seen:{},runs:0,tokens:0,skipped:0};
  const scopes=[...new Set((v.p||['.']).map(p=>checked(p,true)))];
  const action=v.m||v.r||v.o||v.log||terms.length;
  if(v.stats&&!action){
    const stats=v.t?task:db.counts;
    console.log('o200k_base · '+stats.tokens+' output tokens / '+stats.runs+' calls · '+stats.skipped+' repeat lines suppressed · '+Object.keys(db.files).length+' indexed files');return;
  }
  if(!action)throw Error('Specify search literals or -m, -o, -r, --log or --stats.');
  if(v.plan){
    if(!v.plan.endsWith('.json') || v.m || v.l || v.log || v.o || !(v.r||terms.length))
      throw Error('Use --plan NEW.json with search or ranges only.');
    v.fresh=true;
  }
  if(!store&&!v['no-store'])notices.add('No external cache.');
  for(const file of v.log||[])await log(file);
  if(v.r)await ranges();
  for(const f of v.o||[])showOutline(checked(f));
  if(v.m)mapRepo(scopes);
  else if(terms.length)search(scopes);
  if(cut)notices.add('partial; narrow or raise -b');
  if(skipped)notices.add('seen '+skipped);
  if(!results.length&&!notices.size)notices.add('No additional lines.');
  if(v.focus && v.t && store && task.runs && !cut)notices.add('prior '+task.tokens+'t/'+task.runs);
  let footer=notices.size?'['+Array.from(notices).join(' · ')+']\n':'';
  if(count(footer)>17)footer=cut?'[partial]\n':skipped?'[sample, seen '+skipped+']\n':'[sample, check scope]\n';
  let text=results.join('')+footer;
  if(count(text)>cap){text='[budget exceeded, narrow query or raise -b]\n';delivered.clear();}
  const total=count(text);
  if(v.plan){
    const files=[];
    for(const [file,{lines}] of delivered){
      const ranges=[];
      for(const i of [...lines].sort((a,b)=>a-b)){
        const last=ranges.at(-1);
        if(last&&last[1]+1===i)last[1]=i;
        else ranges.push([i,i]);
      }
      if(ranges.length)files.push({file,mode:'read',ranges});
    }
    if(!files.length)throw Error('No full source lines available for a plan.');
    fs.writeFileSync(v.plan,JSON.stringify({task:'',files},null,2),{flag:'wx',mode:0o600});
  }
  remember();
  task.time=Date.now();
  for(const group of [task,db.counts]){group.runs++;group.tokens+=total;group.skipped+=skipped;}
  save();
  process.stdout.write(text);
}
module.exports={inventory,signature,checked,read,hash,cacheBase,cacheFile,fileStamp,notices};if(require.main===module)main().catch(e=>{console.error(clean(e.message).slice(0,240));process.exitCode=2;});



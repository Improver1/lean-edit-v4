#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),{createInterface}=require('node:readline');
const {Tiktoken}=require('./vendor/lite.cjs');
const tk=new Tiktoken(require('./vendor/o200k_base.cjs'));
async function session(file){
 const r={input:0,cached:0,output:0,commands:0,failedCommands:0,commandOutputEstimate:0,turns:0};
 let active=false;
 for await(const line of createInterface({input:fs.createReadStream(file,'utf8')})){
  if(!line.trim())continue;
  const e=JSON.parse(line.replace(/^\uFEFF/,''));
  if(e.type==='turn.failed'||e.type==='error')throw Error('Failed session: '+file);
  if(e.type==='turn.started'){if(active)throw Error('Overlapping turns');active=true;}
  if(e.type==='turn.completed'){
   const u=e.usage;
   if(!active||!u||![u.input_tokens,u.output_tokens,u.cached_input_tokens].every(x=>Number.isSafeInteger(x)&&x>=0)||u.cached_input_tokens>u.input_tokens)throw Error('Unsupported usage: '+file);
   active=false;r.turns++;r.input+=u.input_tokens;r.output+=u.output_tokens;r.cached+=u.cached_input_tokens;
  }
  if(e.type==='item.completed'&&e.item?.type==='command_execution'){
   r.commands++;
   if(e.item.exit_code!==0)r.failedCommands++;
   r.commandOutputEstimate+=tk.encode(e.item.aggregated_output||'',[],[]).length;
  }
 }
 if(!r.turns||active)throw Error('Incomplete session: '+file);
 r.total=r.input+r.output;r.nonCachedPlusOutput=r.total-r.cached;
 return r;
}
module.exports={session};if(require.main===module)(async()=>{
 if(process.argv.length!==4)throw Error('Expected baseline.jsonl candidate.jsonl');
 const [baseline,candidate]=await Promise.all(process.argv.slice(2).map(session));
 const savingsPercent={};
 for(const k of ['total','nonCachedPlusOutput','commands','commandOutputEstimate'])savingsPercent[k]=baseline[k]?+(100*(1-candidate[k]/baseline[k])).toFixed(2):null;
 console.log(JSON.stringify({baseline,candidate,savingsPercent},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;});


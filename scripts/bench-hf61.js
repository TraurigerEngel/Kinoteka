const fs=require('fs'),vm=require('vm'),{performance}=require('perf_hooks'),assert=require('assert/strict');
const path=require('node:path');
if(!process.argv[2])throw Error('Pass the original HF60 source directory as argument');
const games=Array.from({length:10003},(_,i)=>({game:'Фильм '+((i*1021)%10003),category:'Фильмы',year:1990+i%30,addedAt:new Date(1600000000000+((i*1021)%10003)*1000).toISOString()}));
function context(root){
 const read=p=>fs.readFileSync(path.join(root,'app',p),'utf8');
 const js=read('games.js'), b=read('shared/kinoteka-bridge.js'), c=read('core.js');
 let ctx={games,sort:{},sortedRowsCache:null,posterExistsByKey:new Map(),entryNameNorm:g=>g.game.toLowerCase(),keys:0,dates:0};
 vm.runInNewContext(b.slice(b.indexOf('function movieKey('),b.indexOf('async function boot()'))+';this.db=makeDatabase({state:JSON.stringify({items:[],favorites:[],trash:[]})});'+c.match(/function validAddedAt.*$/m)[0]+'\n'+js.slice(js.indexOf('// HF52: sorting'),js.indexOf('function filtered(){')),ctx);
 const fn=ctx.db.getPosterKeyFor,v=ctx.validAddedAt;ctx.db.getPosterKeyFor=x=>(ctx.keys++,fn(x));ctx.validAddedAt=x=>(ctx.dates++,v(x));games.forEach((g,i)=>ctx.posterExistsByKey.set(fn(g),i%2===0));return ctx;
}
let a=context(path.resolve(process.argv[2])),b=context(path.resolve(__dirname,'..'));
for(let mode of ['added-desc','poster-missing']){
 for(let ctx of [a,b]){
 let t=[];ctx.sort.value=mode;
 for(let i=0;i<6;i++){ctx.sortedRowsCache=null;ctx.keys=ctx.dates=0;let start=performance.now();ctx.result=ctx.getSortedRows();if(i)t.push(performance.now()-start)}
 console.log(mode,ctx===a?'base':'HF61',ctx.keys,ctx.dates,t.sort((a,b)=>a-b).map(n=>n.toFixed(1)));
 }
 assert.deepEqual(Array.from(a.result,r=>r.i),Array.from(b.result,r=>r.i));
}

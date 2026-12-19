'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {DatabaseSync}=require('node:sqlite');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const games=read('app/games.js');
const bridge=read('app/shared/kinoteka-bridge.js');
const storage=read('src-tauri/src/storage.rs');
const between=(text,start,end)=>{const a=text.indexOf(start),b=text.indexOf(end,a+1);assert(a>=0&&b>a);return text.slice(a,b);};
async function sortTest(){
  let keys=0,dates=0,renders=0;
  const batches=[];
  const ctx={
    games:Array.from({length:10003},(_,i)=>({game:String(i),addedAt:new Date(i*1000).toISOString()})),
    sort:{value:'poster-missing'},sortedRowsCache:null,filteredCache:null,posterSortPending:false,
    posterSortRequestId:0,posterExistsByKey:new Map(),entryNameNorm:g=>g.game,
    db:{getPosterKeyFor:({name})=>{keys++;return 'local:'+name;}},
    validAddedAt:()=>{dates++;return true;},render(){renders++;},
    async posterInvoke(cmd,{keys}){
      assert.equal(cmd,'poster_exists_batch');batches.push(keys.length);
      ctx.posterExistsByKey.set('local:0',true);
      return keys.map(k=>Number(k.slice(6))%2===1);
    }
  };
  vm.runInNewContext(between(games,'// HF52: sorting','function filtered(){'),ctx);
  await ctx.ensurePosterSortState();
  assert.equal(ctx.posterExistsByKey.size,10003);
  assert.equal(ctx.posterExistsByKey.get('local:0'),true);
  assert.equal(renders,1);assert.equal(batches.length,21);assert(Math.max(...batches)<=500);
  keys=0;
  const rows=ctx.getSortedRows();
  assert.equal(keys,10003);
  assert.equal(rows.slice(0,5001).every(x=>x.i>0&&x.i%2===0),true);
  assert.equal(ctx.getSortedRows(),rows);
  ctx.sort.value='added-desc';
  assert.equal(ctx.getSortedRows()[0].i,10002);assert.equal(dates,10003);
  const cache={};
  vm.runInNewContext(between(games,'const posterCache=', 'const posterAutoBusy=')+
    between(games,'function posterCachePut','function posterRefreshKey')+
    'Object.assign(this,{posterCache,posterCredits,chars:()=>posterCacheChars});',cache);
  for(let i=0;i<42;i++)cache.posterCachePut(i,null);
  assert.equal(cache.posterCache.size,40);
  cache.posterCredits.set(50,{author:'TEST'});
  for(let i=50;i<56;i++)cache.posterCachePut(i,'x'.repeat(6*1024*1024));
  assert.equal(cache.posterCache.size,5);assert(!cache.posterCredits.has(50));
  cache.posterCachePut(55,null);assert.equal(cache.chars(),24*1024*1024);
}
async function saveTest(){
  const sql=storage.match(/"(UPDATE state SET revision=[^"]+)"/)[1];
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE state(id INTEGER PRIMARY KEY,revision INTEGER,updated_at TEXT,payload TEXT)');
  const state=JSON.stringify({items:[{name:'Тест',year:2026,category:'Фильмы',rating:'Нормально'}],favorites:[],trash:[]});
  sqlite.prepare('INSERT INTO state VALUES(1,7,NULL,?)').run(state);
  const update=sqlite.prepare(sql);
  let count=0,uiCount=0;
  const ctx={console:{error(){}},clearTimeout,document:{readyState:'loading',addEventListener(){},documentElement:{style:{setProperty(){}}}},
    window:{__TAURI__:{core:{invoke:async(cmd,p)=>{
      if(cmd==='persist_movies_ui'){uiCount++;return {ok:true};}
      assert.equal(cmd,'persist_movies_state');count++;
      const rev=Number(p.expectedRevision);
      const result=update.run({'?1':rev+1,'?2':'test','?3':p.state,'?4':rev});
      if(result.changes!==1)throw Error('conflict');
      return {ok:true,revision:String(rev+1)};
    }}}}};
  vm.runInNewContext(bridge.replace('  async function boot() {','  window.test={makeDatabase,flushBeforeLeave}; async function boot() {'),ctx);
  const {makeDatabase,flushBeforeLeave}=ctx.window.test;
  assert.throws(()=>makeDatabase({state:'{'}));
  assert.throws(()=>makeDatabase({state:'{}'}));
  const adapter=makeDatabase({state,revision:'7'}),stale=makeDatabase({state,revision:'7'});
  const first=adapter.moveGameToTrash(1);
  assert.equal((await adapter.emptyTrash()).ok,false);
  assert.equal((await first).ok,true);assert.equal(count,1);
  assert.equal((await adapter.restoreTrash(1)).ok,true);
  assert.equal((await stale.moveGameToTrash(1)).ok,false);
  assert.equal(JSON.parse(stale.getGamesSync()).length,1);
  const row=sqlite.prepare('SELECT * FROM state').get();
  assert.equal(row.revision,9);assert.equal(JSON.parse(row.payload).items.length,1);
  ctx.saveUITimer=123;
  ctx.saveUI=()=>adapter.replaceUISync('{"search":"test"}').ok;
  assert.equal(await flushBeforeLeave(),true);assert.equal(uiCount,1);
  sqlite.exec('DELETE FROM state');
  assert.equal((await adapter.moveGameToTrash(1)).ok,false);
  assert.equal(await flushBeforeLeave(),false);
  ctx.window.KinotekaDialog={confirm:async()=>false};
  assert.equal(await flushBeforeLeave(),false);
  ctx.window.KinotekaDialog.confirm=async()=>true;
  assert.equal(await flushBeforeLeave(),true);
  sqlite.close();
}
(async()=>{await sortTest();await saveTest();console.log('HF61 PASS | 10003 rows, poster batches, cache, dates, write conflicts, SQLite revision, close timer');})()
.catch(e=>{console.error(e);process.exitCode=1;});

const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 const page=await browser.newPage({viewport:{width:1040,height:820}});
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>console.log('Page error',e.message));
 try{
 await page.addInitScript(()=>{window.__TAURI__={core:{invoke:async cmd=>cmd==='library_state'?{games:'[]',entries:'[]',trash:'[]',state:JSON.stringify({items:[],favorites:[],trash:[]}),revision:0,ui:JSON.stringify({sort:'score-asc',search:'',mediaCategory:'Все'})}:cmd==='prepare_viewport'?1920:{ok:true}}}});
 await page.goto(require('node:url').pathToFileURL(require('node:path').resolve('app/index.html')).href);
 await page.waitForTimeout(650);
 await page.waitForFunction(()=>typeof refreshDuplicateSet==="function");
 const ig=await page.evaluate(()=>!!document.getElementById('gameEntries'));
 const cards=ig?'[data-view="cards"]':'[data-kinoteka-view="cards"]';
 const table=cards.replace('cards','table');
 await page.evaluate(ig=>{
   games=[{id:11,game:'Контекст',year:2020,category:'Фильмы',rating:'Понравилось',favorite:false,score10:10,extra_json:JSON.stringify({igScore10:10})}];
   window.writes=[];
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{writes.push(text);if(window.fail)throw Error('denied')}}});
   document.execCommand=()=>{if(!window.fallback)throw Error('blocked');return true};
   filteredCache=sortedRowsCache=null;refreshDuplicateSet();render();
 },ig);
 const text=ig?'Контекст':'Контекст (2020)';
 for(const view of [table,cards]){
   console.log(view);
   await page.click(view);
   await page.fill('#search','Конт');
   await page.waitForTimeout(420);
   const name=view===table?'#tbody td.title':ig?'.ig-card-name':'.kinoteka-card-title';
   const selected=view===table?'#tbody tr[data-selected="1"]':ig?'.ig-card.is-selected':'.kinoteka-film-card.is-selected';
   await page.evaluate(()=>{window.fail=window.fallback=false;writes.length=0});
   await page.click(name);
   await page.waitForSelector(selected);
   assert.deepEqual(await page.evaluate(()=>writes.slice()),[text]);
   assert.equal(await page.locator('.toast-stack-item').last().locator('.toast-text').textContent(),'«'+text+'» скопировано');
   await page.keyboard.press('Control+c');
   assert.deepEqual(await page.evaluate(()=>writes.slice()),[text,text]);
   await page.keyboard.press('Escape');
   assert.equal(await page.inputValue('#search'),'Конт');
   assert.equal(await page.locator(selected).count(),0);
   await page.keyboard.press('Control+c');
   assert.equal(await page.evaluate(()=>writes.length),2);
   await page.evaluate(()=>window.fail=true);
   await page.click(name);
   await page.waitForSelector('.toast-stack-item.error');
   assert.equal(await page.locator('.toast-stack-item').last().evaluate(el=>el.classList.contains('error')),true);
   assert.equal(await page.locator('textarea[readonly]').count(),0);
   await page.evaluate(()=>window.fallback=true);
   await page.click(name);
   await page.waitForSelector(selected);
   assert.equal(await page.locator('.toast-stack-item').last().evaluate(el=>el.classList.contains('success')),true);
   await page.evaluate(()=>{search.focus();search.select()});
   await page.keyboard.press('Control+c');
   assert.equal(await page.evaluate(()=>writes.length),4);
 }
 if(!ig)assert.equal(await page.evaluate(()=>cardCopyLabel({game:'Контекст'})),'Контекст');
 console.log('Clipboard checks OK');
 }finally{await browser.close()}
})();

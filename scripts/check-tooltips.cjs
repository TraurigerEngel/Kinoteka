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
 const long='Очень длинное название <A&B> '+ 'За пределами экрана '.repeat(7).trim();
 await page.evaluate(({ig,long})=>{
   games=[long,'Кит',long+' 2',long+' 3',long+' 4',long+' 5'].map((game,i)=>({id:i+1,game,category:'Фильмы',rating:'Понравилось',favorite:false,extra_json:'{}'}));
   window.writes=[];
   (ig?window.igrotekaRuntime:window.kinotekaRuntime).copyText=async text=>{writes.push(text);return true};
   filteredCache=sortedRowsCache=null;refreshDuplicateSet();render();
 },{ig,long});
 const tip=page.locator('#libraryTitleTip.visible');
 for(const view of [table,cards]){
   await page.click(view);
   const titles=page.locator(view===table?'#tbody td.title input':ig?'.ig-card-name':'.kinoteka-card-title');
   await titles.first().waitFor();
   await page.evaluate(()=>document.fonts.ready);
   assert.equal(await titles.count(),6);
   const labels=await titles.evaluateAll(els=>els.map(el=>el.value||el.textContent));
   const small=titles.nth(labels.indexOf('Кит'));
   console.log(view,labels.map(x=>x.length));
   await small.hover();
   await page.waitForTimeout(170);
   assert.equal(await tip.count(),0);
   assert.equal(await small.getAttribute('title'),null);
   for(const i of [labels.indexOf(long),labels.indexOf(long+' 5')]){
     const el=titles.nth(i);
     assert.equal(await el.getAttribute('title'),null);
     await el.hover();
     await page.waitForTimeout(170);
     console.log(i,await el.evaluate(el=>[el.matches(":hover"),el.scrollHeight,el.clientHeight,el.getBoundingClientRect().y]));
     await tip.waitFor();
     await page.waitForTimeout(170);
     assert.equal(await tip.textContent(),labels[i]);
     const box=await tip.boundingBox();
     assert(box.x>=0&&box.y>=0&&box.x+box.width<=1041&&box.y+box.height<=821);
     assert.equal(await tip.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
     await el.click();
     assert.equal(await page.evaluate(()=>writes.at(-1)),labels[i]);
     await tip.waitFor({state:'hidden'});
   }
   await page.keyboard.press('Tab');
   const target=titles.nth(labels.indexOf(long));
   await target.scrollIntoViewIfNeeded();
   await target.evaluate(el=>(el.closest('article')||el).focus({preventScroll:true}));
   await tip.waitFor();
   await page.keyboard.press('Escape');
   await tip.waitFor({state:'hidden'});
 }
 console.log('Title tooltips OK');
 }finally{await browser.close()}
})();

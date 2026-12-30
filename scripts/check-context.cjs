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
   window.removed=[];window.copied=[];
   const remove=async index=>{removed.push(games[index].id);return false};
   if(ig){copyGameNameFromRow=row=>copied.push(row.querySelector('.game-name').value);deleteGameAtIndex=remove;copyCardTitle=g=>copied.push(g.game)}
   else{copyEntryNameFromRow=row=>copied.push(row.querySelector('.entry-name').value);deleteEntryAtIndex=remove;copyCardNameYear=g=>copied.push(cardCopyLabel(g))}
   filteredCache=sortedRowsCache=null;refreshDuplicateSet();render();
 },ig);
 const menu='.library-context-menu';
 for(const view of [table,cards]){
   await page.click(view);
   const item=page.locator(view===table?'#tbody tr':ig?'.ig-card':'.kinoteka-film-card').first();
   if(view===table){
     await item.locator(ig?'.game-name':'.entry-name').click();
     assert.deepEqual(await page.evaluate(()=>copied.splice(0)),['Контекст']);
     assert.equal(await item.locator('.rating-dot-left').innerText(),'');
     assert.equal(await item.locator('.rating-dot-right').innerText(),'10');
     const checkScore=async value=>{
       await page.evaluate(value=>{
         games[0].score10=value;games[0].extra_json=JSON.stringify({igScore10:value});
         filteredCache=sortedRowsCache=null;render();
       },value);
       return item.evaluate(row=>{
         const cell=row.querySelector('td.title'),dots=row.querySelectorAll('.rating-center .rating-dot');
         for(const dot of dots){
           const ring=getComputedStyle(dot);
           const bounds=dot.getBoundingClientRect(),cellBounds=dot.closest('td').getBoundingClientRect();
           if(bounds.left<cellBounds.left-0.1||bounds.right>cellBounds.right+0.1)throw Error('Clipped marker');
           if(dot.textContent){
             if(ring.borderTopWidth!=='0px'||ring.backgroundColor!=='rgba(0, 0, 0, 0)'||ring.boxShadow!=='none'||ring.borderRadius!=='0px')throw Error('Unexpected score decoration');
           }else if(parseFloat(ring.width)>8)throw Error('Unexpected circle');
         }
         return [dots[0].textContent,dots[1].textContent,getComputedStyle(cell,'::after').display,
           dots[0].nextElementSibling.getBoundingClientRect().left,row.querySelector('input').getBoundingClientRect().left,dots[1].getBoundingClientRect().left+dots[1].getBoundingClientRect().width/2];
       });
     };
     const ten=await checkScore(10);
     assert.deepEqual(ten.slice(0,2),['','10']);
     assert.notEqual(ten[2],'none');
     assert.deepEqual(await checkScore(null),['','',...ten.slice(2)]);
     assert.deepEqual(await checkScore(4),['','4',...ten.slice(2)]);
     await checkScore(10);
     await page.screenshot({path:'forms/table-score.png'});
     for(const width of [820,1920]){
       await page.setViewportSize({width,height:1080});
       await checkScore(10);
       await page.screenshot({path:'forms/score-'+width+'.png'});
     }
     await page.setViewportSize({width:1040,height:820});
     await item.click({button:'right'});
     assert.equal(await page.locator(menu).count(),0);
     await page.waitForFunction(()=>removed.length>0);
     assert.deepEqual(await page.evaluate(()=>removed.splice(0)),[11]);
     continue;
   }
   await item.click({button:'right'});
   await page.waitForSelector(menu);
   await page.waitForTimeout(740);
   assert.deepEqual(await page.evaluate(()=>removed),[]);
   await page.screenshot({path:'forms/'+(view===table?'table-menu':'card-menu')+'.png'});
   await page.keyboard.press('ArrowDown');
   assert.equal(await page.evaluate(()=>document.activeElement.dataset.cardContextAction),'trash');
   await page.keyboard.press('Escape');
   assert.equal(await page.locator(menu).count(),0);
   await item.focus();await page.keyboard.press('Shift+F10');
   await page.waitForSelector(menu);
   await page.keyboard.press('Enter');
   assert.equal(await page.evaluate(()=>copied.at(-1)),ig?'Контекст':'Контекст (2020)');
   await item.click({button:'right'});
   await page.click(menu+' .danger');
   await page.click('#cancelConfirm');await page.waitForTimeout(460);
   assert.deepEqual(await page.evaluate(()=>removed),[]);
   await item.click({button:'right'});await page.click(menu+' .danger');
   await page.click('#confirmAction');await page.waitForTimeout(1350);
   assert.deepEqual(await page.evaluate(()=>removed.splice(0)),[11]);
 }
 console.log('Context menu checks passed');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

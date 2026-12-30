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
 const count=()=>page.locator(ig?'#gameGrid article':'#kinotekaCardGrid article').count();
 const number=()=>page.locator('.pageCurrent').innerText();
 await page.evaluate(()=>{
   games=Array.from({length:249},(_,i)=>({id:i+1,game:'Test '+String(i+1).padStart(3,'0'),rating:i===1?'Избранное':'Понравилось',category:'Фильмы',favorite:i===1,extra_json:'{}'}));
   filteredCache=sortedRowsCache=null;refreshDuplicateSet();render();
 });
 const prefix=ig?'igroteka':'kinoteka';
 const trigger='.'+prefix+'-sort-control .'+prefix+'-select-trigger';
 await page.evaluate(async()=>{
   for(const weight of [400,500,600,700]){
     const faces=await document.fonts.load(weight+' 14px Inter','Поиск Ёж ёлка Test 123');
     if(!faces.some(face=>face.status==='loaded'&&face.weight===String(weight)))throw Error('Missing Inter '+weight);
   }
   await document.fonts.ready;
 });
 const checkFont=async selector=>{
   const style=await page.locator(selector).first().evaluate(el=>{
     const css=getComputedStyle(el);
     return [css.fontFamily.split(',')[0].replaceAll('"',''),css.fontSize,css.fontWeight];
   });
   console.log(selector,style);
   assert.deepEqual(style,['Inter','14px','500']);
 };
 await checkFont('#search');
 await checkFont(trigger+' span');
 const choose=async value=>{
   await page.click(trigger);
   const name=await page.locator('#sort option[value="'+value+'"]').textContent();
   await page.getByText(name,{exact:true}).filter({visible:true}).last().click();
   assert.equal(await page.inputValue('#sort'),value);
 };
 assert.equal(await page.inputValue('#sort'),'score-asc');
 assert.match(await page.locator(trigger).innerText(),/Оценка/);
 await page.click(table);
 await choose('game-desc');
 assert.equal(await page.evaluate(()=>filtered()[0].g.game),'Test 249');
 await page.fill('#search','Test 243');
 assert(await page.isVisible('#searchClear'));
 await page.screenshot({path:'forms/search.png'});

 console.log('Clear control',await page.locator('#searchClear').evaluate(b=>[getComputedStyle(b).pointerEvents,getComputedStyle(b).opacity,b.disabled,b.className]));
 await page.click('#searchClear');
 assert.equal(await page.inputValue('#search'),'');
 assert.equal(await page.inputValue('#sort'),'game-desc');
 assert(await page.evaluate(()=>document.activeElement===search));
 assert(!await page.isVisible('#searchClear'));
 await page.click(cards);
 await page.waitForTimeout(300);
 const colors=await page.evaluate(ig=>{
   const style=q=>{const el=document.querySelector(q);const c=getComputedStyle(el);return [c.color,c.backgroundColor,c.borderTopColor,c.fontSize,c.opacity]};
   return [style(ig?'.ig-star[aria-pressed=false]':'.kinoteka-card-favorite:not(.is-on)'),style(ig?'#modeTabs button[aria-pressed=false]':'#mediaTabs button:not(.active)'),style('#modeEdit'),style(ig?'#viewTabs button[aria-pressed=false]':'.kinoteka-view-btn:not(.active)')];
 },ig);
 console.log('Appearance',JSON.stringify(colors));
 await page.screenshot({path:'forms/appearance.png'});
 assert.equal(colors[0][0],'rgb(255, 255, 255)');
 for(const style of colors.slice(1))assert.equal(style[1],'rgba(10, 11, 13, 0.65)');
 await choose('score-desc');
 await page.click(trigger);
 await checkFont('.'+prefix+'-select-menu-sort .'+prefix+'-select-option');
 await page.screenshot({path:'forms/sort.png'});
 await page.keyboard.press('Escape');
 await page.click('#reset');
 await page.waitForTimeout(1100);
 assert.equal(await page.inputValue('#sort'),'game-asc');
 if(ig){
 const result=await page.evaluate(()=>{
   games=[['A',4,false],['B',9,true],['C',0,false]].map(([game,score,favorite],i)=>({game,id:i+1,rating:favorite?'Избранное':'Запланировано',favorite,extra_json:JSON.stringify({igScore10:score,igCover:i===0?'local:game:'+'a'.repeat(36):null})}));
   return Array.from(sort.options,o=>{sort.value=o.value;return getSortedRows().map(r=>r.g.game).join('')});
 });
 console.log(result);
 assert.deepEqual(result,['ABC','CBA','BAC','ABC','CBA','ABC','BAC','BAC','CAB','BCA']);
 }
 console.log('Search and sorting passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

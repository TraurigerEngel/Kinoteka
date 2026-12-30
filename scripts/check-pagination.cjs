const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 const page=await browser.newPage({viewport:{width:1040,height:820}});
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>console.log('Page error',e.message));
 try{
 await page.addInitScript(()=>{window.__TAURI__={core:{invoke:async cmd=>cmd==='library_state'?{games:'[]',entries:'[]',trash:'[]',state:JSON.stringify({items:[],favorites:[],trash:[]}),revision:0,ui:null}:cmd==='prepare_viewport'?1920:{ok:true}}}});
 await page.goto(require('node:url').pathToFileURL(require('node:path').resolve('app/index.html')).href);
 await page.waitForTimeout(650);
 await page.waitForFunction(()=>typeof refreshDuplicateSet==="function");
 const ig=await page.evaluate(()=>!!document.getElementById('gameEntries'));
 const cards=ig?'[data-view="cards"]':'[data-kinoteka-view="cards"]';
 const table=cards.replace('cards','table');
 const count=()=>page.locator(ig?'#gameGrid article':'#kinotekaCardGrid article').count();
 const number=()=>page.locator('.pageCurrent').innerText();
 await page.evaluate(()=>{
   games=Array.from({length:249},(_,i)=>({id:i+1,game:'Test '+String(i+1).padStart(3,'0'),rating:'Запланировано',category:'Фильмы',favorite:false,extra_json:'{}'}));
   filteredCache=sortedRowsCache=null;refreshDuplicateSet();render();
 });
 await page.click(table);
 assert.equal(await page.locator('.pageTotal').innerText(),'10');
 await page.click(cards);
 assert.equal(await count(),24);
 assert.equal(await page.locator('.pageTotal').innerText(),'11');
 assert(await page.isDisabled('.pageFirst'));
 await page.click('.pageNext');
 assert.equal(await number(),'2');
 await page.click(table);
 assert.equal(await number(),'1');
 await page.click(cards);
 assert.equal(await number(),'2');
 const width=async()=> (await page.locator('.pageIndicator').boundingBox()).width;
 const firstWidth=await width();
 await page.click('.pageIndicator');
 for(const bad of ['0','12','2.1','abc','']){
   await page.fill('.pageJump',bad);await page.press('.pageJump','Enter');
   assert.equal(await page.getAttribute('.pageJump','aria-invalid'),'true');
 }
 await page.press('.pageJump','Escape');
 assert.equal(await number(),'2');
 await page.click('.pageIndicator');await page.fill('.pageJump','11');await page.press('.pageJump','Enter');
 console.log('After jump',await page.evaluate(()=>[currentPage,document.querySelector('#pagination').innerText,document.querySelector('.pageJump')?.value]));
 assert.equal(await number(),'11');
 assert.equal(await count(),9);
 assert.equal(await width(),firstWidth);
 assert(await page.isDisabled('.pageNext'));
 await page.waitForTimeout(350);
 await page.screenshot({path:'forms/pages.png'});
 await page.click('.pageFirst');await page.click('.pageLast');await page.click('.pagePrev');
 assert.equal(await number(),'10');
 await page.fill('#search','Test 243');await page.waitForTimeout(500);
 assert.equal(await count(),1);
 assert.equal(await page.locator('.pageIndicator').count(),0);
 await page.fill('#search','');await page.waitForTimeout(500);
 assert.equal(await number(),'1');
 console.log('Pagination passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

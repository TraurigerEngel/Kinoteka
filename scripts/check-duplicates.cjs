const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1040,height:820}});
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>console.log(err.message));
  await page.addInitScript(()=>{
    const extra_json=JSON.stringify({igModes:['solo','coop'],igScore10:9,igCover:'local:game:11111111-2222-4333-8444-555555555555'});
    const trash=[{id:1,game:'Test',category:'Фильмы',year:2024,rating:'Избранное',favorite:true,score10:9,extra_json},
      {id:2,game:'Other',rating:'Понравилось',favorite:false},{id:3,game:'Third',rating:'Нормально',favorite:false}];
    window.__TAURI__={core:{invoke:async cmd=>cmd==='library_state'?{state:JSON.stringify({items:[],favorites:[],trash}),games:'[]',trash:JSON.stringify(trash),revision:0,ui:null}:cmd==='prepare_viewport'?1920:{ok:true,revision:1}}};
  });
  await page.goto(require('node:url').pathToFileURL(require('node:path').resolve('app/index.html')).href);
  await page.waitForFunction(()=>typeof readTrash==='function'&&readTrash().length===3);
  const click=s=>page.click(s),idle=()=>page.waitForFunction(()=>!trashBusy);
  const ig=await page.evaluate(()=>!!document.getElementById('gameEntries'));
  const name=ig?'.game-entry-name':'.kinoteka-entry-name';
  const restore='.restore-duplicate';
  await click('#add');
  await page.fill(name,'  tESt ');
  if(!ig){
    await page.fill('.kinoteka-entry-year','2023');
    assert.equal(await page.locator(restore).count(),0);
    await page.fill('.kinoteka-entry-year','2024');
    await page.selectOption('.kinoteka-entry-category','Сериалы');
    assert.equal(await page.locator(restore).count(),0);
    await page.selectOption('.kinoteka-entry-category','Фильмы');
  }
  await page.waitForSelector(restore);
  await click(ig?'#addGameRow':'#addEntryRow');
  await page.locator(name).nth(1).fill('Новая игра');
  await click('#saveAdd');
  assert(await page.locator(name).first().evaluate(el=>el===document.activeElement));
  assert.equal(await page.evaluate(()=>games.length),0);
  await page.evaluate(()=>{const original=db.restoreTrash;db.restoreTrash=async()=>{db.restoreTrash=original;return {ok:false}}});
  await click(restore);
  await idle();
  assert.equal(await page.locator(restore).innerText(),'Повторить');
  assert.equal(await page.evaluate(()=>readTrash().length),3);
  await click(restore);
  await idle();
  assert.equal(await page.locator(name).count(),1);
  assert.equal(await page.inputValue(name),'Новая игра');
  assert.deepEqual(await page.evaluate(()=>[games.length,games[0].favorite,typeof points==='function'?points(games[0]):games[0].score10,readTrash().length]),[1,true,9,2]);
  await click(ig?'#addGameRow':'#addEntryRow');
  await page.locator(name).nth(1).fill('  НОВАЯ   игра ');
  await click('#saveAdd');
  assert(await page.locator(name).nth(1).evaluate(el=>el===document.activeElement));
  assert.match(await page.innerText('.duplicate-warning'),/строке 1/);
  await page.locator(name).nth(1).fill('Test');
  if(!ig)await page.locator('.kinoteka-entry-year').nth(1).fill('2024');
  assert.match(await page.innerText('.duplicate-warning'),/коллекции/);
  await click('#cancelAdd');
  await page.waitForTimeout(500);
  await click('#modeEdit');
  await page.locator('.edit-game:visible,[data-edit-movie]:visible').first().click();
  const field=ig?'#editName':'#movieEdit [name=titleText]';
  await page.fill(field,'Other');
  if(!ig)await page.fill('#movieEdit [name=year]','');
  await click('dialog[open] [type=submit]');
  await page.waitForSelector('dialog[open] .restore-duplicate');
  assert(await page.locator(field).evaluate(el=>el===document.activeElement));
  await click('dialog[open] .restore-duplicate');
  await idle();
  await page.waitForSelector('dialog[open]',{state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>games.map(g=>g.game).sort()),['Other','Test']);
  assert.equal(await page.evaluate(()=>readTrash().length),1);
  console.log('Duplicate checks OK');
 }finally{await browser.close()}
})();

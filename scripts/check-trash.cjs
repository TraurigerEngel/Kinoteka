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
  const closed=async()=>{await idle();assert(await page.isHidden('#trashModal'))};
  const open=async()=>{await click('#trashData');await page.waitForSelector('#trashModal.open');await page.waitForTimeout(330)};
  await open();
  await page.screenshot({path:'forms/trash.png'});
  const meta=await page.innerText('[data-restore-trash="1"]');
  assert.equal(meta,'Восстановить');
  const info=()=>page.evaluate(()=>{
    const g=games.find(x=>x.game==='Test')||readTrash().find(x=>x.game==='Test');
    return [g.favorite,typeof coverKey==='function'?points(g):g.score10,typeof coverKey==='function'?coverKey(g):kinotekaPosterKey(g)];
  });
  const expected=await info();
  assert(expected[0]&&expected[1]===9&&expected[2]);
  await click('[data-delete-trash="2"]');
  await page.waitForSelector('#cancelConfirm:focus');
  await page.waitForTimeout(330);
  await page.screenshot({path:'forms/trash-confirm.png'});
  await page.keyboard.press('Escape');
  await idle();
  assert(await page.isVisible('#trashModal'));
  assert.equal(await page.locator('.trash-item').count(),3);
  await click('[data-restore-trash="1"]');
  await idle();
  assert.equal(await page.evaluate(()=>games.length),1);
  assert.deepEqual(await info(),expected);
  assert(await page.isVisible('#trashModal'));
  await click('[data-delete-trash="2"]');
  await click('#confirmAction');
  await closed();
  assert.equal(await page.evaluate(()=>readTrash().length),1);
  await open();
  await click('#emptyTrash');
  await click('#cancelConfirm');
  await idle();
  assert.equal(await page.evaluate(()=>readTrash().length),1);
  await click('#emptyTrash');
  await click('#confirmAction');
  await closed();
  assert.equal(await page.evaluate(()=>readTrash().length),0);
  assert(await page.evaluate(()=>typeof deleteGameAtIndex==='function'?deleteGameAtIndex(0):deleteEntryAtIndex(0)));
  await open();
  await click('[data-restore-trash]');
  await closed();
  assert.deepEqual(await info(),expected);
  assert.equal(await page.evaluate(()=>games.length),1);
  console.log('Trash round trip and confirmation checks passed');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

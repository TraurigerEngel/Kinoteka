const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:850}});
  page.setDefaultTimeout(6000);
  page.on('pageerror',err=>console.log('Page error',err.message));
  await page.addInitScript(()=>{
    window.writes=[];window.rejectPaste=false;
    const extra_json=JSON.stringify({igModes:['solo'],igCover:'local:game:11111111-2222-4333-8444-555555555555'});
    const game={id:1,game:'Test',rating:'Понравилось',favorite:false,extra_json};
    const movie={name:'Test',category:'Фильмы',year:2024,rating:'Понравилось'};
    const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    window.__TAURI__={core:{invoke:async(cmd,args)=>{
      if(cmd==='library_state')return {games:JSON.stringify([game]),trash:'[]',state:JSON.stringify({items:[movie],favorites:[],trash:[]}),revision:0,ui:null};
      if(cmd==='prepare_viewport')return 1920;
      if(cmd==='poster_get')return {exists:true,dataUrl};
      if(cmd==='poster_exists_batch')return [true];
      if(cmd==='poster_clipboard_set'&&rejectPaste)throw Error('Unavailable');
      if(['poster_set','poster_clipboard_set','poster_remove'].includes(cmd))writes.push(cmd);
      return {ok:true,dataUrl,revision:1};
    }}};
  });
  await page.goto(require('node:url').pathToFileURL(require('node:path').resolve('app/index.html')).href);
  await page.waitForTimeout(700);
  const ig=await page.evaluate(()=>!!document.getElementById('gameEntries'));
  await page.click(ig?'[data-view="cards"]':'[data-kinoteka-view="cards"]');
  await page.click('#modeEdit');
  const trigger=page.locator(ig?'.ig-cover-action':'[data-poster-choose]').first();
  const menu=page.locator(ig?'.ig-game-menu':'.kinoteka-poster-menu');
  const open=async()=>{await trigger.click();await menu.waitFor({state:'visible'});await page.waitForTimeout(220)};
  const action=async i=>{await open();await menu.locator('button').nth(i).click()};
  const confirm=async yes=>{
    await page.waitForSelector('#cancelConfirm:focus');
    if(yes)await page.click('#confirmAction');else await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#confirmModal.open'));
    await page.waitForTimeout(150);
  };
  await open();
  await page.screenshot({path:'forms/artwork-menu.png'});
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  await open();await page.mouse.click(10,300);await menu.waitFor({state:'hidden'});
  await action(1);await confirm(false);
  await action(2);await confirm(false);
  const chooser=page.waitForEvent('filechooser');
  await action(0);
  await (await chooser).setFiles({name:'one.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await confirm(false);
  assert.deepEqual(await page.evaluate(()=>writes),[]);
  await page.keyboard.press('Control+v');await confirm(true);
  await page.waitForFunction(()=>writes.length===1);
  await page.evaluate(()=>window.rejectPaste=true);
  await action(1);await confirm(true);
  await page.waitForSelector('[class$="-paste-dialog"]');
  await page.keyboard.press('Escape');
  await action(2);await confirm(true);
  await page.waitForFunction(()=>writes.length===2);
  assert.deepEqual(await page.evaluate(()=>writes),['poster_clipboard_set','poster_remove']);
  console.log('Artwork checks passed');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

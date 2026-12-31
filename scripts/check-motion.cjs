const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1250,height:840}});
  page.setDefaultTimeout(5800);
  page.on('pageerror',err=>console.log('Page error',err.message));
  await page.addInitScript(()=>{
    const game={id:1,game:'Example',rating:'Понравилось',favorite:false,extra_json:'{}'};
    const movie={name:'Example',category:'Фильмы',year:2024,rating:'Понравилось'};
    const trash=[{...game,id:2,game:'Trash'}];
    window.__TAURI__={core:{invoke:async cmd=>cmd==='library_state'?
      {games:JSON.stringify([game]),trash:JSON.stringify(trash),state:JSON.stringify({items:[movie],favorites:[],trash}),revision:0,ui:null}:
      cmd==='prepare_viewport'?1920:{ok:true}}};
  });
  await page.goto(require('node:url').pathToFileURL(require('node:path').resolve('app/index.html')).href);
  await page.waitForTimeout(650);
  const ig=await page.evaluate(()=>!!document.getElementById('gameEntries'));
  const prefix=ig?'igroteka':'kinoteka';
  async function check(selector,close){
    console.log('Motion',selector);
    await page.waitForSelector(selector,{state:'visible'});
    const read=()=>page.evaluate(selector=>{
      const layer=document.querySelector(selector);
      const native=layer.matches('dialog');
      const panel=native?layer:layer.querySelector('[role="dialog"]');
      const bg=getComputedStyle(layer,native?'::backdrop':null),box=getComputedStyle(panel);
      return [bg.animationName,bg.animationDuration,box.animationName,box.animationDuration,box.animationTimingFunction];
    },selector);
    const expected=(suffix,ms)=>[prefix+'ModalBackdrop'+suffix,ms,prefix+'ModalDialog'+suffix,ms,'cubic-bezier(0.22, 0.61, 0.36, 1)'];
    assert.deepEqual(await read(),expected('In','0.28s'));
    await page.waitForTimeout(310);
    await close();
    assert.deepEqual(await read(),expected('Out','0.26s'));
    await page.waitForSelector(selector,{state:'hidden'});
    assert(await page.evaluate(()=>!document.querySelector('.closing')&&!document.body.classList.contains('modal-open')));
  }
  const esc=()=>page.keyboard.press('Escape');
  await page.evaluate(()=>openModal());
  await check('#modal',()=>page.click('#closeAdd'));
  await page.evaluate(()=>{openModal();closeModal();openModal()});
  await check('#modal',esc);
  await page.click('#trashData');
  await check('#trashModal',()=>page.mouse.click(15,100));
  await page.evaluate(()=>{void openConfirmDialog({title:'Test',message:'Test'})});
  await check('#confirmModal',()=>page.click('#cancelConfirm'));
  await page.evaluate(()=>{void (window.IgrotekaDialog||window.KinotekaDialog).alert('Test')});
  await check('.'+prefix+'-native-dialog-layer',()=>page.click('.'+prefix+'-native-dialog-btn'));
  await page.evaluate(ig=>{if(ig)openCoverPasteDialog(null,null);else openPosterPasteDialog('local:test')},ig);
  await check('.'+prefix+'-paste-backdrop',esc);
  if(!ig){
    await page.click('#mediaYearPicker');
    await check('#yearPickerModal',esc);
    await page.click('#integrationOpen');
    await check('#integrationModal',()=>page.click('#integrationClose'));
    await page.evaluate(()=>{void askScore10(games[0])});
    await check('.kinoteka-score-modal-layer',esc);
  }
  await page.click(ig?'[data-view="table"]':'[data-kinoteka-view="table"]');
  await page.click('#modeEdit');
  await page.locator('.edit-game:visible,[data-edit-movie]:visible').first().click();
  await check(ig?'#modePicker':'#movieEdit',esc);
  console.log('Modal motion passed');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

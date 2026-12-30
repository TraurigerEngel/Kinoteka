const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=f=>fs.readFileSync('app/'+f,'utf8');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
 for(const mode of ['reduce','no-preference']){
  const p=await browser.newPage({reducedMotion:mode,viewport:{width:1920,height:1080}});
  p.setDefaultTimeout(5000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const btn=read('index.html').match(/<button[^>]+id="reset".*?<\/button>/s)[0];
  await p.setContent('<div class="toolbar"><input id="search">'+btn+'</div>');
  await p.addStyleTag({content:read('styles.css')});
  const js=read('runtime.js');
  await p.addScriptTag({content:'const $=id=>document.getElementById(id),search=$("search"),sort={value:"game-asc",dispatchEvent(){}},mediaCategoryFilter=null,mediaYearFilter=null;let count=0,currentPage=1,gameMode="all",quickFilter="",mediaCategory="Все",mediaYear="",filteredCache,sortedRowsCache;function render(){updateResetButtonState()}function saveUI(){count++}\n'+js.slice(0,js.indexOf('if(e.key==="Escape")'))+'});updateResetButtonState()'});
  assert(await p.isDisabled('#reset'));
  for(const key of [false,true]){
    await p.evaluate(()=>{search.value="test";currentPage=3;quickFilter='test';sort.value='other';updateResetButtonState()});
    const spec=await p.evaluate(()=>{let b=$('reset'),e=new KeyboardEvent('keydown',{code:'KeyZ',ctrlKey:true,cancelable:true,bubbles:true});search.dispatchEvent(e);return [b.offsetWidth,b.offsetHeight,e.defaultPrevented,search.value]});
    assert.deepEqual(spec,[42,42,false,'test']);
    await p.waitForTimeout(850);
    if(key)await p.keyboard.press('Control+z');else await p.evaluate(()=>$('reset').click());
    const motion=await p.evaluate(()=>{let b=$('reset');b.click();return [getComputedStyle(b).animationDuration,getComputedStyle(b.firstElementChild).animationDuration,search.value,currentPage,sort.value,count]});
    console.log(mode,motion);
    assert.deepEqual(motion,['0.82s','0.82s','',1,'game-asc',key?2:1]);
    await p.waitForFunction(()=>$('reset').classList.contains('reset-fade-out'));
    await p.waitForFunction(()=>$('reset').disabled);
  }
  assert.deepEqual(errors,[]);await p.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

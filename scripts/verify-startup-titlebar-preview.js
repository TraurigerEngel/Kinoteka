'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const source = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const html = source('app/index.html');
const bridge = source('app/shared/kinoteka-bridge.js');
const styles = source('app/styles.css');
const titlebar = source('app/shared/tauri-titlebar.css');

const js = source('app/shared/startup-transition.js');
const runtime = source('app/runtime.js');
const rust = source('src-tauri/src/lib.rs');
const dev = JSON.parse(source('src-tauri/tauri.conf.json'));
const release = JSON.parse(source('src-tauri/tauri.release.conf.json'));

// Exact window hit-test parity with Software Hub: native resize is disabled.
for (const [label,conf] of [['dev',dev],['release',release]]) {
  const w = conf.app.windows[0];
  assert.equal(w.label, 'main');
  assert.equal(w.maximized,true,`${label} maximized`);
  assert.equal(w.visible,false,`${label} hidden at Tauri creation`);
  assert.equal(w.center,true,`${label} centered`);
  assert.equal(w.backgroundColor,'#020203',`${label} matches dark background`);
  assert.equal(w.decorations,false);
  assert.equal(w.resizable,false,`${label} must not expose native resize hit zones`);
}
assert.doesNotMatch(rust, /fn window_ready\s*\(|window\.maximize\(\)/);
assert.doesNotMatch(bridge, /showNativeWindow|revealStaticFirstPaint|invoke\(['"]window_ready['"]\)/);
assert.doesNotMatch(rust,/window_minimize, window_close, window_ready/);
assert.match(rust,/window_minimize, window_close/);

// First visible frame: synchronous titlebar creation at the very START of body.
// Do not build it at DOMContentLoaded after styles, frontend bootstrap or SQLite.
const bodyStart = html.indexOf('<body>');
const earlyScript = html.indexOf('<script id="kinoteka-titlebar-first-paint">', bodyStart);
assert.ok(bodyStart>=0 && earlyScript>bodyStart && earlyScript<html.indexOf('<main class="wrap">'), 'Titlebar precedes the library');
const earlyEnd = html.indexOf('</script>', earlyScript);
const earlyCode = html.slice(html.indexOf('\n',earlyScript)+1,earlyEnd);
assert.match(earlyCode, /shadow\.innerHTML\s*=\s*`/);
assert.match(earlyCode, /<span class="name">Кинотека<\/span>/);
assert.match(earlyCode, /\.bar\s*\{[^}]*height:42px/);
assert.match(earlyCode, /\.actions button\s*\{[^}]*width:46px;height:42px/);
assert.match(earlyCode, /\.actions button\.close:hover/);
assert.match(earlyCode, /document\.body\.prepend\(host\)/);
assert.match(earlyCode, /shared\/tauri-titlebar\.css/);
assert.doesNotMatch(earlyCode, /__TAURI__|window_ready|setTimeout|DOMContentLoaded|fetch\(/);
assert.doesNotMatch(bridge, /document\.createElement\(['"]div['"]\);\s*host\.id\s*=\s*['"]kinotekaCustomTitlebar/);
assert.match(bridge, /const host = document\.getElementById\('kinotekaCustomTitlebar'\)/);
assert.match(bridge, /const shadow = host\?\.shadowRoot/);
assert.match(bridge, /if \(await flushBeforeLeave\(\)\) invoke\('window_close'\)/);
assert.match(titlebar, /cursor: pointer;\s*-webkit-app-region: no-drag;/);
assert.match(titlebar, /button:hover,[\s\S]*?button:focus-visible/);
assert.match(bridge, /invoke\('window_minimize'\)/);
assert.match(bridge, /if \(await flushBeforeLeave\(\)\) invoke\('window_close'\)/);

// Exercise the first-paint creation without Tauri APIs, SQLite, or late scripts.
const roots=[];
const earlyDoc={
  getElementById(id){return roots.find(x=>x.id===id)||null;},
  createElement(tag){assert.equal(tag,'div'); return {attachShadow(){this.shadowRoot={innerHTML:''};return this.shadowRoot;}};},
  body:{prepend(host){roots.unshift(host);}},
};
vm.runInNewContext(earlyCode,{document:earlyDoc});
assert.equal(roots.length,1);
assert.ok(roots[0].shadowRoot.innerHTML.includes('<span class="name">Кинотека</span>'));
vm.runInNewContext(earlyCode,{document:earlyDoc});
assert.equal(roots.length,1, 'Titlebar must never be recreated');

// No fixed delay or animation-frame dependency in a hidden WebView.
assert.equal((rust.match(/window\.show\(\)/g)||[]).length,1);
assert.match(rust,/STARTUP_SHOWN\.swap\(true/);
assert.match(rust,/run_on_main_thread[\s\S]+present_library\(pending\.clone\(\)\)/);
assert.match(rust,/window_minimize, window_close, present_library/);
assert.match(bridge,/finally\s*\{[^}]*invoke\('present_library'\)/);
assert.match(html, /<html[^>]+class="app-loading"[^>]+data-kinoteka-startup="loading"/);
assert.doesNotMatch(html+styles,/kinotekaStartupSplash|kinoteka-startup-splash|kinoteka-route-overlay|route-transition|startup-transition\.css|routeHandoff|kinoteka-startup-library-reveal/);
assert.match(html,/shared\/startup-transition\.js/);
assert.match(styles,/html\.app-loading body > :not\(#kinotekaCustomTitlebar\):not\(#kinotekaStartupError\)\{visibility:hidden!important\}/);
assert.doesNotMatch(runtime.slice(runtime.indexOf('function initializeKinotekaLibrary()'),runtime.indexOf('/* Kinoteka v66')), /setTimeout|document\.fonts|requestAnimationFrame/);
assert.doesNotMatch(bridge.slice(bridge.indexOf('function installTitlebar()'),bridge.indexOf('function resultState(')), /setTimeout|requestAnimationFrame|document\.fonts/);
assert.doesNotMatch(bridge.slice(bridge.indexOf('async function boot()')), /setTimeout\s*\(|requestAnimationFrame\s*\(|document\.fonts\.ready/);
assert.match(bridge,/if \(await flushBeforeLeave\(\)\) invoke\('window_close'\)/);
assert.match(bridge,/invoke\('window_minimize'\)/);
assert.match(earlyCode,/class="min"[^>]+aria-label="Свернуть"><svg class="window-control-icon"/);
assert.match(earlyCode,/class="close"[^>]+aria-label="Закрыть"><svg class="window-control-icon"/);
assert.match(titlebar,/width: 46px/);
assert.match(titlebar,/height: 42px/);
assert.match(titlebar,/stroke-width:1\.7/);

// Idempotent handoff: no extra animation or repeated library reveal.
let changes=0;
const data = new Proxy({kinotekaStartup:'loading'},{set(o,k,v){changes++;o[k]=v;return true;}});
const splashContext={window:{},document:{documentElement:{dataset:data}}};
vm.runInNewContext(js,splashContext,{filename:'startup-transition.js'});
assert.equal(splashContext.window.kinotekaStartup.markReady(),true);
assert.equal(splashContext.window.kinotekaStartup.markReady(),false);
assert.equal(data.kinotekaStartup,'ready');
assert.equal(changes,1);

// Drive the actual bridge through a deferred database read, without any clock.
async function lifecycle(mode){
  const events=[],actions={'.bar':{},'.min':{},'.close':{}};
  let start,resolveDB,rejectDB;
  const seed=new Promise((res,rej)=>{resolveDB=res;rejectDB=rej;});
  const ctx=vm.createContext({
    setTimeout,clearTimeout,innerWidth:1040,innerHeight:820,devicePixelRatio:mode==='dpi'?1.5:1,
    requestAnimationFrame(fn){if(events.at(-1)==='frame')ctx.innerWidth=1920;
      if(mode==='ok' && events.slice(-2).every(e=>e==='frame'))ctx.screenY=0;
      events.push('frame');fn();},
    console:{error(){}}, CustomEvent:class{},dispatchEvent(){},
    __TAURI__:{core:{invoke(cmd){events.push(cmd);if(cmd==='library_state')return seed;if(cmd==='prepare_viewport')return mode==='empty'?null:mode==='dpi'?2880:1920;
      if(cmd==='present_library')return mode!=='empty';}}},
    document:{
      readyState:'loading',
      fonts:{load(){return mode==='font'?Promise.reject(Error('font')):Promise.resolve([]);}},
      addEventListener(name,fn){if(name==='DOMContentLoaded')start=fn;},
      getElementById(){return {shadowRoot:{querySelector:key=>actions[key]}};},
      querySelectorAll(){return [];},
      documentElement:{get offsetWidth(){events.push("layout");return 1040;},style:{setProperty(){}},dataset:{},classList:{remove(name){events.push(name);}}},
      createElement(tag){return {tag,style:{},setAttribute(){},append(...nodes){this.close=nodes.at(-1);}};},
      body:{appendChild(el){
        if(el.tag==='script'){
          if(mode==='script'&&el.src==='runtime.js'){el.onerror(new Error('script'));return;}
          if(el.src==='runtime.js'){
            ctx.db=ctx.kinotekaDatabase;
            vm.runInContext(runtime.slice(runtime.indexOf('function initializeKinotekaLibrary()'),runtime.indexOf('/* Kinoteka v66')),ctx);
          }
          el.onload();
        }else{
          events.push(el.id,el.close.textContent);
          el.close.onclick();
        }
      }}
    },
    fillFilters(){},loadUI(){},updateResetButtonState(){},mediaCategoryFilter:null,mediaYearFilter:null,mediaCategory:'Все',
    migrateEntryStatuses:x=>x,refreshDuplicateSet(){},render(){
      events.push('render:'+ctx.games.length+'@'+ctx.innerWidth);
      if(mode==='render')throw Error('render');
    },updateTrashIndicator(){events.push('trash');}
  });
  ctx.window=ctx;
  vm.runInContext(js,ctx);
  vm.runInContext(bridge,ctx);
  const completed=start();
  assert.equal(typeof actions['.close'].onclick,'function');
  assert.deepEqual(events,['library_state']);
  if(mode==='db')rejectDB(new Error('db'));
  else resolveDB({state:JSON.stringify({items:mode==='empty'?[]:[{name:'Тест'}],favorites:[],trash:[]}),ui:null,revision:'0'});
  await completed;
  const earlyError=mode==='db'||mode==='script';
  const fallback=mode==='empty';
  const expected=['library_state'];
  if(!earlyError){
    expected.push('prepare_viewport');
    if(!fallback)expected.push(...Array(mode==='ok'?4:3).fill('frame'));
    expected.push(fallback?'render:0@1040':'render:1@1920');
  }
  if(earlyError||mode==='render'){
    expected.push('kinotekaStartupError','Закрыть','window_close');
    assert.notEqual(ctx.document.documentElement.dataset.kinotekaStartup,'ready');
  }else{
    expected.push('trash','app-loading','layout');
    assert.equal(ctx.document.documentElement.dataset.kinotekaStartup,'ready');
  }
  if(earlyError||fallback)expected.push('present_library');
  if(!fallback)expected.push(...Array(earlyError?4:3).fill('frame'),'reveal_library');
  assert.deepEqual(events,expected,mode);
}
Promise.all(['ok','empty','db','script','render','font','dpi'].map(lifecycle))
  .then(()=>console.log('HF68 PASS: viewport before render, 150% scaling, fallback and error paths'))
  .catch(error=>{console.error(error);process.exitCode=1;});

'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'../app',f),'utf8');
const css=read('styles.css'),runtime=read('runtime.js');
const ripple=css.match(/\.toolbar \.resetFilters::after\{([^}]+)\}/)[1];
assert.doesNotMatch(ripple,/(?:opacity|transform|border):[^;]*!important/);
assert.match(css,/@keyframes resetFilterIconPauseFixV100\{[^@]*rotate:360deg/);
assert.match(css,/@keyframes resetFilterButtonV832\{[^@]*scale:\.955/);
for(const file of fs.readdirSync(require('node:path').join(__dirname,'../app'),{recursive:true})){
  if(/\.(?:js|css|html|svg)$/i.test(file))assert.doesNotMatch(read(file),/prefers-reduced-motion/i,file);
}
assert.match(css,/animation:resetFilterButtonV832 \.82s/);
assert.match(css,/animation:resetFilterRippleV832 \.74s/);
assert.match(css,/animation:resetFilterIconPauseFixV100 \.82s/);
for(const reduced of [false,true])for(const mode of ['end','cancel']){
 const classes=new Set(),handlers={},timers=new Map();
 let id=0;
 const btn={disabled:false,setAttribute(){},addEventListener(k,f){handlers[k]=f},removeEventListener(k){delete handlers[k]},
   classList:{add:k=>classes.add(k),remove:(...keys)=>keys.forEach(k=>classes.delete(k)),contains:k=>classes.has(k)}};
 const ctx={window:{matchMedia:()=>({matches:reduced}),setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:k=>timers.delete(k)},
   $:()=>btn,search:{value:'abc'},quickFilter:'',mediaCategory:'Все',mediaYear:'',currentPage:1,
   sort:{value:'year-desc',dispatchEvent(){}},Event,mediaCategoryFilter:null,mediaYearFilter:null,
   document:{querySelectorAll:()=>[]},saveUI(){},render(){ctx.updateResetButtonState()}};
 vm.runInNewContext(runtime.slice(0,runtime.indexOf('document.addEventListener("keydown"')),ctx);
 const fire=ms=>{const [key,x]=[...timers][0];assert.equal(x.ms,ms);timers.delete(key);x.fn()};
 for(let i=0;i<2;i++){
   ctx.search.value='abc';ctx.updateResetButtonState();assert(!btn.disabled);btn.onclick();
   assert(classes.has('reset-press'));assert.equal(ctx.search.value,'');assert.equal(ctx.sort.value,'game-asc');
   btn.onclick();assert.equal(timers.size,1);
   {
     if(mode==='end')handlers.animationend({target:btn,animationName:'resetFilterButtonV832'});
     else fire(1000);
     assert(classes.has('reset-fade-out'));
     if(mode==='end')handlers.transitionend({target:btn,propertyName:'opacity'});
     else fire(960);
   }
   assert(btn.disabled);assert.equal(classes.size,0);assert.equal(timers.size,0);
 }
}
console.log('HF63 PASS: identical reset press, fade, repeat and fallback with both OS motion settings');

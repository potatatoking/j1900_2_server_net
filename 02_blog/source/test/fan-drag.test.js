import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source = (await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/\nload\(\);\s*$/, '');
function harness(reduced = false) {
  const handlers = {}, frames = new Map(), timers = new Map(), commits = [], captures = [];
  let next = 1;
  const knob = { style: {}, setAttribute() {} };
  const panel = { classList: {add(){},remove(){}}, getBoundingClientRect: () => ({top:0,right:300}), setPointerCapture(id){captures.push(id)}, querySelectorAll: () => [], querySelector: () => knob };
  const preview = {hidden:true,innerHTML:''};
  const root = {addEventListener(type,fn){(handlers[type]??=[]).push(fn)}};
  const fallback = {addEventListener(){}};
  const context = vm.createContext({
    document:{querySelector:s=>s==='#fan-navigation'?root:s==='#fan-panel'?panel:s==='#fan-panel .fan-knob'?knob:s==='#fan-preview'?preview:fallback,addEventListener(){},body:{classList:{add(){},remove(){}}}},
    window:{addEventListener(){},matchMedia:()=>({matches:reduced})},location:{protocol:'file:',pathname:'/',hash:'#life'},URLSearchParams,
    requestAnimationFrame:fn=>{const id=next++;frames.set(id,fn);return id},cancelAnimationFrame:id=>frames.delete(id),
    setTimeout:fn=>{const id=next++;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id),commits
  });
  vm.runInContext(source,context);
  const run = code => vm.runInContext(code,context);
  run("fanOpen=true;fanSelection=3;selectFanPage(3,false);navigateFanSelection=()=>{commits.push(fanPages[fanSelection].id)}");
  const target={closest:s=>s==='#fan-panel'?panel:s==='.fan-knob'?knob:null};
  const event=(angle,extra={})=>({target,pointerId:1,button:0,clientX:300-Math.cos(angle*Math.PI/180)*264,clientY:Math.sin(angle*Math.PI/180)*264,preventDefault(){},...extra});
  const dispatch=(type,angle,extra)=>{for(const fn of handlers[type]||[])fn(event(angle,extra))};
  return {run,knob,commits,captures,dispatch};
}
test('fan drag previews the nearest existing page and keeps the charm on its page position',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);h.dispatch('pointermove',44);
  assert.equal(h.run('fanSelection'),3);
  h.dispatch('pointermove',45.1);assert.equal(h.run('fanSelection'),4);
  const expected=h.run('fanPoint(fanPages[4].angle,264)');
  assert.ok(Math.abs(parseFloat(h.knob.style.left)-expected.x/3)<.001);
  assert.ok(Math.abs(parseFloat(h.knob.style.top)-expected.y/3)<.001);
  assert.equal(h.commits.length,0);
});
test('releasing a moved fan enters the selected page immediately; taps and cancelled drags do not',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);h.dispatch('pointermove',49);h.dispatch('pointerup',49);
  assert.deepEqual(h.commits,['articles']);
  const tap=harness();tap.dispatch('pointerdown',39.375);tap.dispatch('pointermove',39.475);tap.dispatch('pointerup',39.475);assert.deepEqual(tap.commits,[]);
  const cancelled=harness();cancelled.dispatch('pointerdown',39.375);cancelled.dispatch('pointermove',60);cancelled.dispatch('pointercancel',60);cancelled.dispatch('pointerup',60);assert.deepEqual(cancelled.commits,[]);
});
test('restored fan retains all eight pages, keyboard endpoints and reduced-motion navigation',()=>{
  const h=harness(true);assert.equal(h.run('fanPages.length'),8);
  h.dispatch('keydown',39.375,{key:'Home'});assert.equal(h.run('fanSelection'),0);
  h.dispatch('keydown',39.375,{key:'End'});assert.equal(h.run('fanSelection'),7);
  h.dispatch('keydown',39.375,{key:'Enter'});assert.deepEqual(h.commits,['friends']);
});

test('fast releases use their final position even without an intervening move',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);
  assert.deepEqual(h.captures,[1]);
  h.dispatch('pointerup',61.875);
  assert.deepEqual(h.commits,['about']);
  const lastMove=harness();lastMove.dispatch('pointerdown',39.375);lastMove.dispatch('pointermove',50.625);lastMove.dispatch('pointerup',73.125);
  assert.deepEqual(lastMove.commits,['talk']);
});
test('secondary touches cannot steal or cancel an active drag',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);
  h.dispatch('pointerdown',16.875,{pointerId:2,isPrimary:false});
  h.dispatch('pointercancel',16.875,{pointerId:2});
  h.dispatch('pointerup',61.875);
  assert.deepEqual(h.commits,['about']);
  assert.deepEqual(h.captures,[1]);
});
test('lost capture clears a gesture and the next drag still works',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);h.dispatch('pointermove',50.625);h.dispatch('lostpointercapture',50.625);h.dispatch('pointerup',61.875);
  assert.deepEqual(h.commits,[]);
  h.dispatch('pointerdown',39.375);h.dispatch('pointerup',61.875);
  assert.deepEqual(h.commits,['about']);
});

test('drag clicks cannot override a selection and a fresh toggle tap still opens the fan',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);h.dispatch('pointerup',61.875);
  h.dispatch('click',39.375,{detail:1,target:{closest:s=>s==='[data-fan-page]'?{dataset:{fanPage:'work'}}:null}});
  assert.deepEqual(h.commits,['about']);
  const fresh=harness();fresh.dispatch('pointerdown',39.375);fresh.dispatch('pointerup',61.875);
  fresh.run('openFanNavigation=()=>commits.push("opened");fanOpen=false');
  const toggle={closest:s=>s==='#fan-toggle'?{}:null};
  fresh.dispatch('pointerdown',0.0,{target:toggle});fresh.dispatch('click',0.0,{target:toggle,detail:1});
  assert.deepEqual(fresh.commits,['about','opened']);
});

// Both direct release and keyboard End must reach the new final leaf.
test('last friend leaf is reachable by dragging and previews only published friends',()=>{
  const h=harness();h.dispatch('pointerdown',39.375);h.dispatch('pointerup',89);
  assert.deepEqual(h.commits,['friends']);
  h.run("state.friends=[{status:'pending',name:'Private pending',description:'Hidden draft'},{status:'published',name:'Friend <garden>',description:'Hello & welcome'}]");
  const preview=h.run("fanPreviewContent(fanPages.at(-1))");
  assert.match(preview,/Friend &lt;garden&gt;/);assert.match(preview,/Hello &amp; welcome/);
  assert.doesNotMatch(preview,/Private pending|Hidden draft/);
});

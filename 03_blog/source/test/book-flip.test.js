import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source=await fs.readFile(new URL('../public/app.js',import.meta.url),'utf8');
function setup({mobile=false,reduced=false}={}) {
  const animations=[];
  const animate=()=>{let resolve;const finished=new Promise(r=>resolve=r);const a={finished,cancel(){},finish:resolve};animations.push(a);return a;};
  const left={innerHTML:'old-left'},right={innerHTML:'old-right'},front={innerHTML:''},back={innerHTML:''};
  const leaf={hidden:true,animate,querySelector:s=>s.includes('front')?front:back,querySelectorAll:()=>[front,back]};
  const spread={dataset:{bookId:'b',spread:'0'},isConnected:true,querySelector:s=>({' .unused':null,'.book-page-left':left,'.book-page-right':right,'.book-turning-leaf':leaf,'.book-spread-pages':{animate}}[s]||null)};
  const body={};
  const context=vm.createContext({document:{body,activeElement:body},modal:{open:true,querySelector:()=>spread},state:{readingHistory:[{id:'b'}]},window:{matchMedia:()=>({matches:mobile})},motionReduced:()=>reduced,
    readingBookSpreads:()=>Array.from({length:4},(_,i)=>({left:i,right:i,leftNum:i*2+1,rightNum:i*2+2,totalPages:8})),renderBookPageInner:(page)=>String(page)});
  vm.runInContext(source.slice(source.indexOf('let bookPageFlip = null;'),source.indexOf('function stopBookAnimations()'))+source.slice(source.indexOf('function turnBookSpread('),source.indexOf('function updateBookCoverPreview(')),context);
  return {turn:(...args)=>context.turnBookSpread(...args),stop:()=>context.stopBookPageFlip(),spread,left,right,leaf,front,back,animations};
}
const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};

test('rapid turns coalesce without snapping and clamp queued requests to book boundaries',async()=>{
  const h=setup();h.turn(1);h.turn(1);h.turn(1);h.turn(1);
  assert.equal(h.animations.length,1);assert.equal(h.spread.dataset.spread,'1');
  h.animations[0].finish();await settle();
  assert.equal(h.animations.length,2);assert.equal(h.spread.dataset.spread,'3');
  h.animations[1].finish();await settle();
  assert.equal(h.left.innerHTML,'3');assert.equal(h.right.innerHTML,'3');assert.equal(h.leaf.hidden,true);
  h.turn(1);assert.equal(h.animations.length,2);
});
test('cancelling a turn preserves reusable faces and never replays queued navigation',async()=>{
  const h=setup();h.turn(1);h.turn(1);h.stop();h.animations[0].finish();await settle();
  assert.equal(h.animations.length,1);assert.equal(h.leaf.querySelector('.book-leaf-front'),h.front);
  h.turn(-1);assert.equal(h.animations.length,2);
});
test('mobile gets a short transition while reduced motion changes pages immediately',async()=>{
  const h=setup({mobile:true});h.turn(1);assert.equal(h.animations.length,1);h.animations[0].finish();await settle();assert.equal(h.right.innerHTML,'1');
  const reduced=setup({reduced:true});reduced.turn(1);assert.equal(reduced.animations.length,0);assert.equal(reduced.left.innerHTML,'1');
});

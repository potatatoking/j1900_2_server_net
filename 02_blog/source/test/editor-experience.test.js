import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup() {
  const handlers = {};
  const window = {addEventListener() {}};
  const context = vm.createContext({window, setTimeout,
    document: {querySelectorAll:()=>[], documentElement:{}, addEventListener(name, callback) {handlers[name]=callback;}},
    MutationObserver:class {observe() {}}
  });
  vm.runInContext(await fs.readFile(new URL('../public/forms.js', import.meta.url),'utf8'),context);
  return {handlers, api:window.BlogForms};
}

test('submit shortcut respects IME composition, pending requests and the link editor', async () => {
  const {handlers} = await setup();
  const button = {disabled:false}; let submissions = 0, prevented = 0, linkEditor = false;
  const form = {classList:{contains:()=>true},querySelector:()=>button,requestSubmit(value) {assert.equal(value,button);submissions++;}};
  const target = {closest:selector => selector === 'form' ? form : linkEditor ? {} : null};
  const event = {target,key:'Enter',ctrlKey:true,preventDefault(){prevented++;}};
  handlers.keydown({...event,isComposing:true});
  handlers.keydown({...event,keyCode:229});
  button.disabled=true; handlers.keydown(event); button.disabled=false;
  form._writing={busy:true}; handlers.keydown(event);
  form._writing={publishing:true}; handlers.keydown(event);
  form._writing={composing:true}; handlers.keydown(event); form._writing=null;
  linkEditor=true; handlers.keydown(event); linkEditor=false;
  assert.equal(submissions,0);
  handlers.keydown(event);
  handlers.keydown({...event,ctrlKey:false,metaKey:true});
  handlers.keydown({...event,ctrlKey:false});
  assert.equal(submissions,2);
  assert.equal(prevented,2);
});

test('growing plain textareas preserves the dialog scroll and leaves hidden rich-text backing fields alone', async () => {
  const {api} = await setup();
  const dialog = {scrollTop:317};
  const field = {tagName:'TEXTAREA',hidden:true,style:{},scrollHeight:900,getClientRects:()=>[{}],closest:()=>dialog};
  api.resize(field);
  assert.equal(field.style.height,undefined);
  field.hidden=false;
  api.resize(field);
  assert.equal(field.style.height,'420px');
  assert.equal(dialog.scrollTop,317);
  field.scrollHeight=120;
  api.resize(field);
  assert.equal(field.style.height,'122px');
  assert.equal(dialog.scrollTop,317);
});

test('rich replies flush pending edits before submission and unload, and never silently truncate long comments', async () => {
  const events = {}; let flushes = 0;
  const model = {flush(){flushes++;},collect:()=>({content:'最新内容'})};
  const forms = [{_writing:model},{_writing:model}];
  const window = {addEventListener(name, callback){events[name]=callback;}};
  const context = vm.createContext({window, document:{querySelectorAll:()=>forms}, MutationObserver:class {observe(){}}, fetch:async()=>({ok:true,json:async()=>[]})});
  vm.runInContext(await fs.readFile(new URL('../public/writer.js',import.meta.url),'utf8'),context);
  const form = {_writing:model,querySelector:()=>({maxLength:120})};
  assert.equal(window.BlogWriter.values(form).content,'最新内容');
  assert.equal(flushes,1);
  model.collect=()=>({content:'文'.repeat(121)});
  assert.throws(()=>window.BlogWriter.values(form), /最多 120/);
  events.beforeunload({});
  assert.equal(flushes,4);
});

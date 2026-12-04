import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source = (await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/\nload\(\);\s*$/, '');
function harness(reduced = false, admin = false) {
  const animations = [];
  const animate = (keyframes, options) => {
    let resolve, reject;
    const finished = new Promise((yes, no) => { resolve = yes; reject = no; });
    const animation = { keyframes, options, finished, finish: resolve, cancel: () => reject(new Error('cancelled')) };
    animations.push(animation);
    return animation;
  };
  const sheet = { animate };
  const layer = { hidden: true, animate, classList: { toggle() {} }, querySelector: selector => selector === '.turn-sheet' ? sheet : {} };
  const handlers = {};
  const node = { animate, open: false, getBoundingClientRect: () => ({top:0,right:300}), firstElementChild: { style: {} }, querySelector: () => null, addEventListener(event, callback) { (handlers[event] ??= []).push(callback); } };
  const bodyClasses = new Set();
  const body = { dataset: { page: 'life' }, classList: { add: name => bodyClasses.add(name), remove: name => bodyClasses.delete(name), contains: name => bodyClasses.has(name) } };
  const commits = [];
  const context = vm.createContext({
    document: { body, querySelector: selector => selector === '#paper-transition' ? layer : node, addEventListener() {} },
    window: { addEventListener() {}, scrollTo() {}, matchMedia: () => ({ matches: reduced }) },
    getComputedStyle: () => ({ opacity: '.6' }),
    location: { protocol: 'file:', pathname: admin ? '/admin' : '/', hash: '' }, URLSearchParams, scrollTo() {}, commits, clearTimeout() {}, cancelAnimationFrame() {}, requestAnimationFrame: () => 1
  });
  vm.runInContext(source, context);
  return { context, handlers, body, bodyClasses, node, commits, layer, animations, turn: vm.runInContext('paperTransition', context), blur: vm.runInContext('blurPageTransition', context), update: vm.runInContext('updateContent', context), change: vm.runInContext('changePage', context) };
}

test('a newer turn cancels the old destination and clears the paper overlay', async () => {
  const h = harness();
  const commits = [];
  const old = h.turn(() => commits.push('old'), 'old');
  const current = h.turn(() => commits.push('current'), 'current');
  await old;
  assert.deepEqual(commits, []);
  assert.equal(h.layer.hidden, false);
  h.animations[1].finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(commits, ['current']);
  h.animations[2].finish();
  await current;
  assert.equal(h.layer.hidden, true);
});

test('reduced motion commits immediately without creating an animation', async () => {
  const h = harness(true);
  let count = 0;
  await h.turn(() => count++, 'next');
  assert.equal(count, 1);
  assert.equal(h.animations.length, 0);
  assert.equal(h.layer.hidden, true);
});

test('an interrupted exit does not replay a destination that was already rendered', async () => {
  const h = harness();
  const commits = [];
  const first = h.turn(() => commits.push('first'), 'first');
  h.animations[0].finish();
  await new Promise(resolve => setImmediate(resolve));
  const next = h.turn(() => commits.push('next'), 'next', true, false);
  await Promise.all([first, next]);
  assert.deepEqual(commits, ['first', 'next']);
  assert.equal(h.layer.hidden, true);
});


test('content replacement interrupts at its current height and clears completed animation ownership', async () => {
  const h = harness();
  const frames = [];
  let height = 100;
  let cancelled = 0;
  const pending = [];
  const element = {
    getBoundingClientRect: () => ({ height }),
    animate(keyframes) {
      frames.push(keyframes);
      let finish, reject;
      const finished = new Promise((yes, no) => { finish = yes; reject = no; });
      pending.push(finish);
      return { finished, cancel() { cancelled++; reject(new Error('interrupted')); } };
    }
  };
  h.update(element, () => { height = 240; });
  height = 160; // The visible intermediate height of the first animation.
  h.update(element, () => { height = 80; });
  assert.equal(cancelled, 1);
  assert.equal(frames[1][0].height, '160px');
  assert.equal(frames[1][1].height, '80px');
  await new Promise(resolve => setImmediate(resolve));
  pending[1]();
  await new Promise(resolve => setImmediate(resolve));
  h.update(element, () => { height = 120; });
  assert.equal(cancelled, 1, 'completed animations must release ownership');
  pending[2]();
});

test('reduced motion updates content synchronously without measuring or animating', () => {
  const h = harness(true);
  let updated = false;
  h.update({ animate() { assert.fail('must not animate'); } }, () => { updated = true; });
  assert.equal(updated, true);
});

test('fan navigation commits after the old view blurs and completes the new view reveal', async () => {
  const h = harness();
  let commits = 0;
  const navigation = h.blur(() => commits++);
  assert.equal(commits, 0);
  h.animations[0].finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(commits, 1);
  assert.equal(h.node.firstElementChild.style.animation, 'none', 'the CSS arrival must not mask or replay the blur');
  h.animations[1].finish();
  await navigation;
  assert.equal(h.layer.hidden, true);
  assert.equal(h.bodyClasses.has('page-blur-transition'), false);
});

test('every public inner page uses the same blur for ordinary links and deep links', async () => {
  for (const target of ['#life', '#study', '#work', '#work?item=study-work', '#study?item=study-work', '#about', '#about?item=profile', '#talk']) {
    const h = harness();
    h.body.dataset.page = 'home';
    h.context.location.hash = target;
    vm.runInContext('render = () => { commits.push(route()); document.body.dataset.page = route(); }', h.context);
    const navigation = h.change();
    assert.deepEqual(h.commits, []);
    assert.equal(h.animations[0].keyframes[1].filter, 'blur(14px)');
    assert.equal(h.layer.hidden, true);
    h.animations[0].finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.commits, [target.includes('study-work') ? 'work' : target.slice(1).split('?')[0]]);
    h.animations[1].finish();
    await navigation;
    assert.equal(h.bodyClasses.has('page-blur-transition'), false);
  }
});

test('same-page anchors skip route animations and administrator links retain paper navigation', async () => {
  const same = harness();
  same.body.dataset.page = 'about';
  same.context.location.hash = '#about?item=profile';
  vm.runInContext('render = () => commits.push(route())', same.context);
  await same.change();
  assert.deepEqual(same.commits, ['about']);
  assert.equal(same.animations.length, 0);
  const admin = harness(false, true);
  admin.context.location.hash = '#about';
  vm.runInContext('render = () => commits.push(route())', admin.context);
  const navigation = admin.change();
  assert.equal(admin.layer.hidden, false);
  assert.equal(admin.animations[0].keyframes[1].filter, undefined);
  admin.animations[0].finish();
  await new Promise(resolve => setImmediate(resolve));
  admin.animations[1].finish();
  await navigation;
  assert.deepEqual(admin.commits, ['about']);
});

test('fan labels preview study on hover, focus and touch before navigation', () => {
  for (const action of ['pointerover', 'focusin', 'pointerdown']) {
    const h = harness();
    vm.runInContext("fanOpen = true; fanSelection = 1; selectFanPage = index => { fanSelection = index; commits.push(fanPages[index].id); }", h.context);
    const item = { dataset: { fanPage: 'study' } };
    const target = { closest: selector => selector === '[data-fan-page]' ? item : selector === '#fan-panel' ? { setPointerCapture() {} } : null };
    for (const callback of h.handlers[action]) callback({ target, pointerType: action === 'pointerdown' ? 'touch' : 'mouse', button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    assert.deepEqual(h.commits, ['study'], action);
    assert.equal(h.context.location.hash, '', 'preview must not navigate before confirmation');
    if (action !== 'pointerdown') {
      for (const callback of h.handlers[action]) callback({ target, pointerType: 'mouse' });
      assert.equal(h.commits.length, 1, 'moving across the same label must not restart its preview');
    }
  }
});

test('a newer paper navigation interrupts the fan transition without rendering its stale destination', async () => {
  const h = harness();
  const commits = [];
  const fan = h.blur(() => commits.push('fan'));
  await h.turn(() => commits.push('latest'), 'latest', false, false);
  await fan;
  assert.deepEqual(commits, ['latest']);
  assert.equal(h.layer.hidden, true);
});

test('fan navigation honors reduced motion and recovers from an animation failure', async () => {
  const reduced = harness(true);
  let commits = 0;
  await reduced.blur(() => commits++);
  assert.equal(commits, 1);
  assert.equal(reduced.animations.length, 0);
  const h = harness();
  const navigation = h.blur(() => commits++);
  h.animations[0].cancel();
  await navigation;
  assert.equal(commits, 2);
});

function clickChapter(h, page, modifiers = {}) {
  const link = { getAttribute: () => `#${page}` };
  const target = { closest: selector => selector === '#home-chapters .chapter-link' ? link : null };
  for (const callback of h.handlers.click) callback({ target, button: 0, ...modifiers });
}

test('all directory links including work turn a paper sheet before revealing their destination', async () => {
  for (const page of ['life', 'study', 'work', 'about', 'talk', 'friends']) {
    const h = harness();
    h.body.dataset.page = 'home';
    clickChapter(h, page);
    h.context.location.hash = `#${page}`;
    vm.runInContext('render = () => { commits.push(route()); document.body.dataset.page = route(); }', h.context);
    const navigation = h.change();
    assert.equal(h.layer.hidden, false, page);
    assert.deepEqual(h.commits, [], 'keep the directory until the sheet covers it');
    assert.equal(h.animations[0].keyframes[1].filter, undefined);
    h.animations[0].finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.commits, [page]);
    assert.match(h.animations[1].keyframes[2].transform, /rotateY\(-105deg\)/);
    h.animations[1].finish();
    await navigation;
    assert.equal(h.layer.hidden, true);
    // The directory click must not change the animation of a later ordinary link.
    h.context.location.hash = page === 'about' ? '#study' : '#about';
    const next = h.change();
    assert.equal(h.layer.hidden, true);
    assert.equal(h.animations[2].keyframes[1].filter, 'blur(14px)');
    h.animations[2].finish();
    await new Promise(resolve => setImmediate(resolve));
    h.animations[3].finish();
    await next;
  }
});

test('directory links respect reduced motion and modified clicks do not queue a paper turn', async () => {
  const reduced = harness(true);
  reduced.body.dataset.page = 'home';
  clickChapter(reduced, 'talk');
  reduced.context.location.hash = '#talk';
  vm.runInContext('render = () => commits.push(route())', reduced.context);
  await reduced.change();
  assert.deepEqual(reduced.commits, ['talk']);
  assert.equal(reduced.animations.length, 0);
  assert.equal(reduced.layer.hidden, true);
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    const h = harness();
    clickChapter(h, 'life', modifiers);
    assert.equal(vm.runInContext('chapterNavigatePending', h.context), '');
  }
});

test('rapid directory selections reveal only the newest chapter and clear the overlay', async () => {
  const h = harness();
  h.body.dataset.page = 'home';
  vm.runInContext('render = () => { commits.push(route()); document.body.dataset.page = route(); }', h.context);
  clickChapter(h, 'life');
  h.context.location.hash = '#life';
  const first = h.change();
  clickChapter(h, 'study');
  h.context.location.hash = '#study';
  const latest = h.change();
  await first;
  assert.deepEqual(h.commits, []);
  h.animations[1].finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.commits, ['study']);
  h.animations[2].finish();
  await latest;
  assert.equal(h.layer.hidden, true);
});

test('fan release commits its destination immediately and only animates the new page', async () => {
  const h = harness();
  h.context.location.hash = '#about';
  vm.runInContext('fanNavigatePending = true; render = () => { commits.push(route()); document.body.dataset.page = route(); }', h.context);
  const navigation = h.change();
  assert.deepEqual(h.commits, ['about']);
  assert.equal(h.animations.length, 1);
  h.animations[0].finish();
  await navigation;
  assert.equal(h.bodyClasses.has('page-blur-transition'), false);
});


test('fan preview is hidden before rendering the destination and only the destination animates', async () => {
  const h = harness();
  h.bodyClasses.add('fan-previewing');
  h.node.hidden = false;
  const navigation = h.blur(() => {
    assert.equal(h.node.hidden, true);
    assert.equal(h.bodyClasses.has('fan-previewing'), false);
    h.commits.push('destination');
  }, true);
  assert.deepEqual(h.commits, ['destination']);
  assert.equal(h.animations.length, 1);
  assert.equal(h.animations[0].keyframes[0].filter, undefined);
  h.animations[0].finish();
  await navigation;
  assert.equal(h.node.hidden, true);
  assert.equal(h.bodyClasses.has('fan-previewing'), false);
});

test('finishing a page arrival preserves the preview of a newly opened fan', async () => {
  const h = harness();
  const navigation = h.blur(() => {}, true);
  vm.runInContext('fanOpen = true', h.context);
  h.bodyClasses.add('fan-previewing');
  h.node.hidden = false;
  h.animations[0].finish();
  await navigation;
  assert.equal(h.node.hidden, false);
  assert.equal(h.bodyClasses.has('fan-previewing'), true);
});

test('themed module launch transitions cover overview clicks, cancel cleanly on rapid changes and skip reduced motion and deep links', async () => {
  const build = (reduced = false) => {
    const h = harness(reduced);
    const layerAnimations = [];
    const animateMock = () => (keyframes, options) => {
      let resolve, reject;
      const finished = new Promise((yes, no) => { resolve = yes; reject = no; });
      const anim = { keyframes, options, finished, finish: resolve, cancelled: false, cancel() { this.cancelled = true; reject(new Error('cancelled')); } };
      layerAnimations.push(anim);
      return anim;
    };
    const element = { animate: animateMock() };
    const stageLayer = {
      hidden: true, className: 'module-stage-transition', innerHTML: '',
      classList: { contains: name => name === 'module-stage-transition' },
      animate: animateMock(),
      querySelector: () => element,
      querySelectorAll: () => [element, element]
    };
    h.context.window.innerWidth = 1200;
    h.context.window.innerHeight = 800;
    h.node.querySelector = selector => selector === '#module-stage-transition' ? stageLayer : null;
    const prevDocQuery = h.context.document.querySelector;
    h.context.document.querySelector = selector => selector === '#module-stage-transition' ? stageLayer : prevDocQuery(selector);
    vm.runInContext('Object.assign(state, previewData); state.profile = previewData.profile; render = ({ preserveModuleTransition = false } = {}) => { if (!preserveModuleTransition) cancelModuleTransition(); commits.push(location.hash); document.body.dataset.page = route(); renderedModuleKey = `${route()}|${currentContextModule()?.module || ""}|${activeStudyPlanId()}|${readingPost()?.id || ""}`; };', h.context);
    return { h, stageLayer, layerAnimations };
  };

  for (const [page, hash, theme] of [
    ['work', '#work?module=projects', 'window'],
    ['life', '#life?module=archive', 'pond'],
    ['study', '#study?module=plans', 'plane']
  ]) {
    const { h, stageLayer, layerAnimations } = build(false);
    h.body.dataset.page = page;
    const entryLink = {
      getAttribute: () => hash,
      dataset: { moduleTheme: theme },
      getBoundingClientRect: () => ({ left: 40, top: 120, width: 220, height: 110 }),
      querySelector: () => ({ getBoundingClientRect: () => ({ left: 50, top: 130, width: 48, height: 48 }), textContent: '模块' })
    };
    for (const cb of h.handlers.click) cb({ target: { closest: selector => selector === '.section-entries [data-module-theme]' ? entryLink : null }, button: 0 });
    h.context.location.hash = hash;
    const nav = h.change();
    assert.equal(stageLayer.hidden, false, theme);
    assert.match(stageLayer.className, new RegExp(`is-${theme}`));
    assert.deepEqual(h.commits, [], 'must hold commit until overview entrance animation finishes');
    layerAnimations.splice(0).forEach(anim => anim.finish());
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.commits, [hash]);
    assert.equal(stageLayer.hidden, false, 'preserveModuleTransition must keep overlay alive through reveal/fade-out');
    layerAnimations.splice(0).forEach(anim => anim.finish());
    await nav;
    assert.equal(stageLayer.hidden, true);
    assert.equal(stageLayer.innerHTML, '');
  }

  // Direct deep link / back-forward skips overview launch animation and commits immediately.
  const deep = build(false);
  deep.h.body.dataset.page = 'work';
  vm.runInContext("renderedModuleKey = 'work|||'", deep.h.context);
  deep.h.context.location.hash = '#work?module=projects';
  const deepNav = deep.h.change();
  assert.deepEqual(deep.h.commits, ['#work?module=projects']);
  assert.equal(deep.stageLayer.hidden, true);
  assert.equal(deep.layerAnimations.length, 0);
  deep.h.animations[0].finish();
  await deepNav;

  // Rapid interruption cancels active module animation without leaving overlay stuck.
  const rapid = build(false);
  rapid.h.body.dataset.page = 'study';
  const entry = {
    getAttribute: () => '#study?module=notes', dataset: { moduleTheme: 'plane' },
    getBoundingClientRect: () => ({ left: 20, top: 80, width: 200, height: 100 }),
    querySelector: () => null
  };
  for (const cb of rapid.h.handlers.click) cb({ target: { closest: selector => selector === '.section-entries [data-module-theme]' ? entry : null }, button: 0 });
  rapid.h.context.location.hash = '#study?module=notes';
  const firstNav = rapid.h.change();
  rapid.h.context.location.hash = '#about';
  const overrideNav = rapid.h.change();
  await firstNav;
  assert.equal(rapid.layerAnimations[0].cancelled, true);
  assert.equal(rapid.stageLayer.hidden, true);
  rapid.h.animations[0].finish();
  await new Promise(resolve => setImmediate(resolve));
  rapid.h.animations[1].finish();
  await overrideNav;
  assert.deepEqual(rapid.h.commits, ['#about']);

  // Reduced motion bypasses all overview launch overlays and commits synchronously.
  const reduced = build(true);
  reduced.h.body.dataset.page = 'life';
  for (const cb of reduced.h.handlers.click) cb({ target: { closest: selector => selector === '.section-entries [data-module-theme]' ? entry : null }, button: 0 });
  reduced.h.context.location.hash = '#life?module=archive';
  await reduced.h.change();
  assert.deepEqual(reduced.h.commits, ['#life?module=archive']);
  assert.equal(reduced.layerAnimations.length, 0);
  assert.equal(reduced.stageLayer.hidden, true);
});

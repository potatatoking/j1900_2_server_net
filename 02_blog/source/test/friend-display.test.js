import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup(clipboard = true) {
  const handlers = {}, copied = [];
  let selected = false;
  const node = { querySelector() { return node; }, addEventListener() {}, classList: { add() {}, remove() {} }, focus() {} };
  const context = vm.createContext({
    document: {
      querySelector: () => node,
      addEventListener(event, callback) { handlers[event] = callback; },
      createRange: () => ({ selectNodeContents() { selected = true; } })
    },
    window: { addEventListener() {}, getSelection: () => ({ removeAllRanges() {}, addRange() {} }) },
    navigator: clipboard ? { clipboard: { writeText: async text => copied.push(text) } } : {},
    location: { protocol: 'http:', pathname: '/', hash: '#friends', origin: 'http://staging.invalid' },
    URL, setTimeout: () => 0, clearTimeout() {}
  });
  const source = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  vm.runInContext(source.replace(/const ownFriendProfile = Object\.freeze\(\{[\s\S]*?\}\);/, `const ownFriendProfile = Object.freeze({name:'个人记事簿',link:'https://blog.example.test/',avatar:'https://blog.example.test/assets/avatar.svg',descr:'记录生活与学习'});`).replace(/\nload\(\);\s*$/, '') + '\nObject.assign(state, previewData);', context);
  return { run: code => vm.runInContext(code, context), handlers, copied, selected: () => selected };
}

test('random display keeps every friend once and never mutates the stored order', async () => {
  const { run } = await setup();
  run("const input = Object.freeze([{id:'a'}, {id:'b'}, {id:'c'}, {id:'d'}]);");
  assert.equal(run("shuffleFriends(input, () => 0).map(x => x.id).join(',')"), 'b,c,d,a');
  assert.equal(run("shuffleFriends(input, () => .999).map(x => x.id).join(',')"), 'a,b,c,d');
  assert.equal(run("input.map(x => x.id).join(',')"), 'a,b,c,d');
  assert.equal(run('shuffleFriends([]).length'), 0);
  assert.equal(run("shuffleFriends([input[0]])[0] === input[0]"), true);
});

test('public friend cards shuffle while pending reviews retain their order and stay private', async () => {
  const { run } = await setup();
  run(`state.friends = ['a','b','c','d'].map(id => ({id,name:id,url:'https://example.com/'+id,description:'hello',status:'published'})).concat([
    {id:'pending-one',name:'pending one',url:'https://pending.example',description:'private',status:'pending'},
    {id:'pending-two',name:'pending two',url:'https://pending2.example',description:'private',status:'pending'}
  ]); Math.random = () => 0;`);
  const before = run('JSON.stringify(state.friends)');
  const html = run('friendsPage()');
  assert.deepEqual([...html.matchAll(/class="friend-card" id="friend-([^"]+)"/g)].map(x => x[1]), ['b','c','d','a']);
  assert.doesNotMatch(html, /pending-one|pending-two/);
  assert.match(html, /class="btn subtle friend-pr-apply" href="https:\/\/github.com\/potatatoking\/j1900_2_server_net\/blob\/main\/02_blog\/FRIEND_LINKS.md"/);
  assert.doesNotMatch(html, /data-action="sync-friend-pr"/);
  assert.equal(run('JSON.stringify(state.friends)'), before);
  const managed = run('state.admin = true; friendsPage()');
  assert.match(managed, /data-action="sync-friend-pr"/);
  assert.ok(managed.indexOf('id="friend-pending-one"') < managed.indexOf('id="friend-pending-two"'));
  assert.equal(run('JSON.stringify(state.friends)'), before);
});

test('the supplied exchange profile copies exactly and remains selectable without clipboard support', async () => {
  const expected = 'Name：个人记事簿\nLink：https://blog.example.test/\nImage：https://blog.example.test/assets/avatar.svg\nDescription：记录生活与学习\nRSS：https://blog.example.test/rss.xml';
  const enabled = await setup();
  assert.equal(enabled.run('ownFriendYaml()'), expected);
  const html = enabled.run('friendsPage()');
  assert.match(html, /class="friend-exchange-row"/);
  assert.match(html, /Name：.*Link：.*Image：.*Description：.*RSS：/);
  assert.match(html, /class="own-friend-rss" href="https:\/\/blog\.example\.test\/rss\.xml"/);
  assert.match(html, /https:\/\/blog\.example\.test\/assets\/avatar\.svg/);
  assert.doesNotMatch(html, /staging.invalid/);
  const event = { target: { closest: () => ({ dataset: { action: 'copy-friend-profile' } }) } };
  await enabled.handlers.click(event);
  assert.deepEqual(enabled.copied, [expected]);
  const unavailable = await setup(false);
  await unavailable.handlers.click(event);
  assert.equal(unavailable.selected(), true);
});


test('published friend cards expose safe RSS links and leave legacy or pending cards uncluttered', async () => {
  const { run } = await setup();
  run("const friend = {id:'rss',name:'小站',url:'https://example.com/',description:'hello',rss:'https://example.com/atom.xml?a=1&b=2'};");
  const card = run('friendCard(friend)');
  assert.match(card, /class="friend-rss" href="https:\/\/example.com\/atom.xml\?a=1&amp;b=2"/);
  assert.match(card, /订阅 小站 的 RSS \/ Atom（新窗口）/);
  assert.doesNotMatch(run('friendCard(friend, true)'), /class="friend-rss"/);
  assert.doesNotMatch(run("friendCard({...friend,rss:undefined})"), /class="friend-rss"/);
  assert.doesNotMatch(run("friendCard({...friend,rss:'javascript:alert(1)'})"), /class="friend-rss"/);
  assert.doesNotMatch(run("friendCard({...friend,rss:'https://user:secret@example.com/rss'})"), /class="friend-rss"/);
  const form = run("let formHtml; openModal = html => formHtml = html; updateFriendImage = () => {}; friendModal(friend); formHtml;");
  assert.match(form, /id="friend-rss" name="rss" type="url"/);
  assert.match(form, /value="https:\/\/example.com\/atom.xml\?a=1&amp;b=2"/);
});

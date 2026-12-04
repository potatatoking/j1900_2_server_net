import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup() {
  const node = { addEventListener() {} };
  const context = vm.createContext({ document: { querySelector: () => node, addEventListener() {} }, window: { addEventListener() {} }, MutationObserver: class { observe() {} }, URL, URLSearchParams, location: { protocol: 'file:', pathname: '/', hash: '#life', origin: 'https://blog.test' } });
  for (const name of ['images.js', 'writer.js', 'app.js']) {
    const source = await fs.readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
    vm.runInContext(source.replace(/\nload\(\);\s*$/, ''), context);
  }
  const run = value => vm.runInContext(value, context);
  run(`Object.assign(state, previewData); state.studyPlans = [{id:'plan-1',title:'网络阶段',goal:'练习',status:'active',order:1}]; state.posts = [
    {id:'life',type:'life',title:'日记',content:'摘要'.repeat(90)+'正文结尾',images:['/assets/uploads/photo.jpg'],createdAt:'2026-11-30T00:00:00Z'},
    {id:'study',type:'study',section:'learning',title:'学习',content:'学习正文',createdAt:'2026-11-30T00:00:00Z'},
    {id:'plan-update',type:'study',section:'learning',planId:'plan-1',title:'阶段更新',content:'阶段更新正文',createdAt:'2026-11-30T01:00:00Z'},
    {id:'work',type:'study',section:'work',title:'工作',content:'工作正文',createdAt:'2026-11-30T00:00:00Z'},
    {id:'update',type:'update',title:'更新',content:'更新正文',createdAt:'2026-11-30T00:00:00Z'},
    {id:'article',type:'article',title:'随笔',content:'随笔正文',createdAt:'2026-11-30T00:00:00Z'}
  ];`);
  return { run, context };
}

test('summary cards omit full bodies and images while existing links select one reading page', async () => {
  const { run, context } = await setup();
  const life = run('lifePostCard(state.posts[0])');
  assert.match(life, /#life\?item=post-life/);
  assert.doesNotMatch(life, /正文结尾|photo\.jpg|document-body/);
  assert.doesNotMatch(run('studyPostCard(state.posts[1],0)'), /post-images|document-body/);
  for (const [page, id, backHash, overviewHash] of [
    ['life', 'life', '#life?module=archive', '#life'],
    ['study', 'study', '#study?module=notes', '#study'],
    ['study', 'plan-update', '#study?module=plans&plan=plan-1', '#study'],
    ['work', 'work', '#work?module=records', '#work'],
    ['work', 'update', '#work?module=updates', '#work'],
    ['articles', 'article', '#articles', '']
  ]) {
    context.location.hash = `#${page}?item=post-${id}`;
    assert.equal(run('readingPost().id'), id);
    const html = run('postReadingPage(readingPost())');
    assert.match(html, /class="post-reading|class="container page post-reading/);
    assert.ok(html.includes(`href="${backHash}"`), `${page}/${id} back link should point to ${backHash}`);
    if (overviewHash) assert.ok(html.includes(`href="${overviewHash}"`), `${page}/${id} overview link should point to ${overviewHash}`);
    assert.match(html, /<h1>/);
    assert.doesNotMatch(html, /data-action="edit-post"/);
  }
  context.location.hash = '#life?item=post-life';
  const detail = run('postReadingPage(readingPost())');
  assert.match(detail, /正文结尾/);
  assert.match(detail, /href="\/assets\/uploads\/photo.jpg"/);
  assert.match(detail, /src="\/assets\/uploads\/photo.jpg\?preview=1"/);
  context.location.hash = '#life';
  assert.equal(run('readingPost()'), null);
});

test('reader inline images use previews while editor round trips keep original addresses', async () => {
  const { run } = await setup();
  run(`const imageDoc=[{type:'p',children:[{type:'img',src:'/assets/uploads/photo.jpg',alt:'<测试>'}]}];`);
  const reader = run('window.BlogWriter.render({document:imageDoc})');
  assert.match(reader, /src="\/assets\/uploads\/photo.jpg\?preview=1"/);
  assert.match(reader, /data-image-original="\/assets\/uploads\/photo.jpg"/);
  assert.match(reader, /tabindex="0"/);
  assert.match(reader, /&lt;测试&gt;/);
  const editor = run('window.BlogWriter.renderNodes(imageDoc)');
  assert.match(editor, /src="\/assets\/uploads\/photo.jpg\?preview=1"/);
  assert.doesNotMatch(editor, /data-image-original/);
  assert.equal(run("window.BlogImages.source('https://blog.test/assets/uploads/a.jpg')"), 'https://blog.test/assets/uploads/a.jpg?preview=1');
  assert.equal(run("window.BlogImages.source('https://other.test/a.jpg')"), 'https://other.test/a.jpg');
});

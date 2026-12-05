import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup() {
  const handlers = {};
  const node = { innerHTML: '', open: false, addEventListener() {}, setAttribute() {}, removeAttribute() {}, focus() {}, showModal() { this.open = true; }, classList: { add() {}, remove() {} } };
  const context = vm.createContext({ document: { querySelector: () => node, getElementById: () => node, addEventListener(type, callback) { (handlers[type] ??= []).push(callback); } }, location: { protocol: 'file:', pathname: '/', hash: '#work' }, window: { addEventListener() {} }, URL, URLSearchParams, setTimeout: () => 0, clearTimeout() {}, FormData: class { constructor(form) { this.values = form.values; } entries() { return Object.entries(this.values); } } });
  for (const file of ['quotes.js', 'projects.js', 'moods.js', 'app.js']) vm.runInContext((await fs.readFile(new URL(`../public/${file}`, import.meta.url), 'utf8')).replace(/\nload\(\);\s*$/, ''), context);
  const run = code => vm.runInContext(code, context);
  run(`Object.assign(state, previewData);state.posts=[
    {id:'learn',type:'study',section:'learning',title:'学习独有词',content:'学习正文',createdAt:'2025-01-01T00:00:00Z'},
    {id:'job',type:'study',section:'work',title:'工作独有词',content:'工作正文',createdAt:'2025-01-01T00:00:00Z'},
    {id:'legacy',type:'study',tag:'工作记录',title:'历史工作',content:'旧记录',createdAt:'2025-01-01T00:00:00Z'}
  ];renderActivityPanel=source=>'<div data-source="'+source+'"></div>';renderActivityPractice=()=>'<div data-source="luogu"></div>';`);
  return { context, run, node, handlers };
}
test('learning and work pages isolate activities, archives, reading and project search', async () => {
  const { run, context } = await setup();
  context.location.hash = '#study';
  const studyOverview = run('studyPage()');
  assert.match(studyOverview, /section-entries-study-planes/);
  assert.match(studyOverview, /href="#study\?module=notes"[^>]*>[\s\S]*?随手学习记录/);
  assert.match(studyOverview, /href="#study\?module=plans"[^>]*>[\s\S]*?阶段学习计划/);
  assert.match(studyOverview, /href="#study\?module=practice"[^>]*>[\s\S]*?刷题足迹/);
  assert.match(studyOverview, /href="#study\?module=reading"[^>]*>[\s\S]*?阅读与书库/);
  assert.match(studyOverview, /id="site-search"/);
  assert.doesNotMatch(studyOverview, /data-source="luogu"|data-source="github"|id="reading-plan"|id="study-learning"/);
  context.location.hash = '#study?module=notes';
  const studyNotes = run('studyPage()');
  assert.match(studyNotes, /href="#study">← 返回学习手记/);
  assert.match(studyNotes, /id="study-learning"/);
  assert.doesNotMatch(studyNotes, /section-entries-study|id="site-search"|data-source="luogu"|data-source="github"|id="reading-plan"/);
  context.location.hash = '#study?module=practice';
  const studyPractice = run('studyPage()');
  assert.match(studyPractice, /href="#study">← 返回学习手记/);
  assert.match(studyPractice, /data-source="luogu"/);
  assert.doesNotMatch(studyPractice, /section-entries-study|id="site-search"|id="study-learning"|id="reading-plan"/);
  context.location.hash = '#study?module=reading';
  const studyReading = run('studyPage()');
  assert.match(studyReading, /href="#study">← 返回学习手记/);
  assert.match(studyReading, /id="reading-plan"|id="reading-library"/);
  assert.doesNotMatch(studyReading, /section-entries-study|id="site-search"|id="study-learning"|data-source="luogu"/);
  context.location.hash = '#study';
  assert.match(run("searchResults('学习独有词')"), /找到 1 条/);
  assert.match(run("searchResults('工作独有词')"), /找到 0 条/);
  context.location.hash = '#work';
  const workOverview = run('workPage()');
  assert.match(workOverview, /class="section-entries section-entries-work section-entries-work-windows"/);
  assert.match(workOverview, /href="#work\?module=projects"[^>]*>[\s\S]*?<span class="section-entry-heading"><strong class="section-entry-title">项目记录<\/strong><span class="section-entry-arrow" aria-hidden="true">↗<\/span><\/span><span class="section-entry-detail">0 项进行中 · 0 项已完成<\/span>/);
  assert.match(workOverview, /href="#work\?module=records"[^>]*>[\s\S]*?<span class="section-entry-heading"><strong class="section-entry-title">工作记录<\/strong><span class="section-entry-arrow" aria-hidden="true">↗<\/span><\/span><span class="section-entry-detail">2 篇工作记录 · GitHub 提交<\/span>/);
  assert.match(workOverview, /href="#work\?module=updates"[^>]*>[\s\S]*?更新日志/);
  assert.match(workOverview, /id="site-search"/);
  assert.doesNotMatch(workOverview, /module=search|section-entry-meta|01 \/|class="growth-page-nav"|data-source="github"|class="work-projects"|data-source="luogu"|id="reading-plan"|id="study-learning"/);
  context.location.hash = '#work?module=projects';
  assert.match(run('workPage()'), /href="#home\?item=home-chapters">← 返回目录/);
  const workProjects = run('workPage()');
  assert.match(workProjects, /href="#work">← 返回工作记录/);
  assert.match(workProjects, /class="work-projects"/);
  assert.doesNotMatch(workProjects, /section-entries-work|id="site-search"|data-source="github"/);
  context.location.hash = '#work?module=records';
  const work = run('workPage()');
  assert.match(work, /href="#work">← 返回工作记录/);
  assert.match(work, /data-source="github"/);
  assert.doesNotMatch(work, /section-entries-work|id="site-search"|class="work-projects"|data-source="luogu"|id="reading-plan"|id="study-learning"/);
  assert.match(run("searchResults('工作独有词')"), /找到 1 条/);
  assert.match(run("searchResults('学习独有词')"), /找到 0 条/);
  run(`state.activity={luogu:{solved:[{pid:'P1914',title:'凯撒密码',date:'2026-10-19'}]},leetcode:{solved:[{pid:'two-sum',title:'两数之和',date:'2026-10-19'}]},github:{daily:[{date:'2026-10-19',total:2,public:0,private:2}]}}`);
  assert.match(run("searchResults('GitHub')"), /#work\?item=commit-2026-10-19/);
  assert.match(run("searchResults('凯撒密码')"), /找到 0 条/);
  context.location.hash = '#study';
  assert.match(run("searchResults('凯撒密码')"), /#study\?item=solved-P1914/);
  assert.match(run("searchResults('两数之和')"), /#study\?item=leetcode-two-sum/);
  assert.match(work, /data-section="work"/);
});
test('legacy work hashes, direct paths, deep links and module overview links resolve cleanly', async () => {
  const { run, context } = await setup();
  for (const hash of ['#study?item=study-work', '#study?item=post-job', '#study?item=post-legacy']) { context.location.hash = hash; assert.equal(run('route()'), 'work'); }
  context.location.hash = '#work?item=post-learn'; assert.equal(run('route()'), 'study');
  context.location.hash = ''; context.location.pathname = '/work'; assert.equal(run('route()'), 'work');
  context.location.pathname = '/study'; assert.equal(run('route()'), 'study');
  assert.equal(run("postPage(state.posts.find(p=>p.id==='job'))"), 'work');
  assert.equal(run("fanPages.find(p=>p.id==='work').title"), '工作记录');
  run("state.projects=[{id:'one',title:'旧项目链接',description:'旧简介',status:'active'}]");
  context.location.hash = '#work?item=project-one';
  assert.match(run('workPage()'), /旧项目链接[\s\S]*?旧简介/);
  assert.match(run('workPage()'), /href="#work\?module=projects">← 返回个人项目/);
  assert.doesNotMatch(run('workPage()'), /返回目录/);
  for (const hash of ['#work?item=commit-2026-10-19', '#work?item=study-work', '#study?item=study-work']) {
    context.location.hash = hash;
    assert.match(run('workPage()'), /data-source="github"/);
    assert.match(run('workPage()'), /href="#work">← 返回工作记录/);
  }
  for (const [hash, pattern] of [
    ['#study?item=study-learning', /id="study-learning"/],
    ['#study?item=solved-P1914', /data-source="luogu"/],
    ['#study?item=leetcode-two-sum', /data-source="luogu"/],
    ['#study?item=reading-plan', /id="reading-plan"/],
    ['#study?item=read-b1', /id="reading-library"/]
  ]) {
    context.location.hash = hash;
    const html = run('studyPage()');
    assert.match(html, pattern);
    assert.match(html, /href="#study">← 返回学习手记/);
  }
  context.location.hash = '#life';
  const lifeOverview = run("postsPage('life')");
  assert.match(lifeOverview, /class="life-pond-stage"/);
  assert.match(lifeOverview, /href="#life\?module=archive"[^>]*>[\s\S]*?<span class="section-entry-heading"><strong class="section-entry-title">日记归档<\/strong><span class="section-entry-arrow" aria-hidden="true">↗<\/span><\/span><span class="section-entry-detail">0 篇日记<\/span>/);
  assert.match(lifeOverview, /href="#moods"/);
  assert.match(lifeOverview, /id="site-search"/);
  assert.doesNotMatch(lifeOverview, /section-entry-meta|01 \/|id="life-archive"/);
  context.location.hash = '#life?module=archive';
  const lifeArchive = run("postsPage('life')");
  assert.match(lifeArchive, /id="life-archive"/);
  assert.match(lifeArchive, /href="#life">← 返回生活日记/);
  assert.doesNotMatch(lifeArchive, /life-pond-stage|id="site-search"/);
  context.location.hash = '#life?module=search';
  const lifeSearchFallback = run("postsPage('life')");
  assert.match(lifeSearchFallback, /class="life-pond-stage"/);
  assert.match(lifeSearchFallback, /id="site-search"/);
  context.location.hash = '#work?module=search';
  const workSearchFallback = run('workPage()');
  assert.match(workSearchFallback, /section-entries-work-windows/);
  assert.match(workSearchFallback, /id="site-search"/);
  context.location.hash = '#study?module=search';
  const studySearchFallback = run('studyPage()');
  assert.match(studySearchFallback, /section-entries-study-planes/);
  assert.match(studySearchFallback, /id="site-search"/);
  context.location.hash = '#moods';
  assert.match(run('moodsPage()'), /href="#life">← 返回生活日记/);
});
test('project lists group by status, escape titles, expose admin actions only after login and appear in work search', async () => {
  const { run, node, context } = await setup();
  run(`state.projects=[{id:'one',title:'<script>bad</script>',description:'气泡简介',status:'active',url:'https://example.com'},{id:'two',title:'已经完成',description:'完成简介',status:'completed',url:''}]`);
  const active = run("projectGroup('active')"), complete = run("projectGroup('completed')");
  assert.match(active, /&lt;script&gt;bad&lt;\/script&gt;/); assert.doesNotMatch(active, /<script>|已经完成|气泡简介/); assert.match(active, /class="project-list"/); assert.match(active, /item=project-one/);
  assert.match(complete, /已经完成/); assert.doesNotMatch(complete, /气泡简介/);
  assert.doesNotMatch(run('renderProjects()'), /data-action="new-project"/);
  assert.doesNotMatch(active, /data-action="edit-project"|data-action="toggle-project"|技术栈|学到了什么|暂未填写/);
  run("state.admin=true");
  assert.match(run("projectEntry(state.projects[0])"), /标记为已完成/);
  assert.match(run("projectEntry(state.projects[1])"), /移回进行中/);
  run("state.projects[0].sections=[{title:'自定义成果',content:'项目成果'},{field:'description'}];state.projects.push({id:'first',title:'优先展示',status:'active',displayOrder:1})");
  assert.match(run("projectGroup('active')"), /优先展示[\s\S]*?bad/);
  context.location.hash = '#work?module=projects&from=about&item=project-one';
  const detail = run('detailReaderContent(currentDetail())');
  assert.match(detail, /自定义成果[\s\S]*?项目简介[\s\S]*?气泡简介/);
  assert.match(detail, /aria-label="关闭项目"/);
  assert.equal(run('currentDetail().back'), '#work?module=projects&from=about');
  assert.doesNotMatch(detail, /完成简介|暂未填写|<script>/);
  assert.match(run("searchResults('项目成果')"), /#work\?item=project-one/);
  assert.match(run("searchResults('气泡简介')"), /#work\?item=project-one/);
  run("projectEditor({id:'one',title:'项目',description:'长简介'.repeat(1000),status:'active'})");
  assert.doesNotMatch(node.innerHTML, /name="description" maxlength=/);
  assert.ok(node.innerHTML.includes('长简介'.repeat(1000)));
  run('state.projects=[]'); assert.match(run('renderProjects()'), /还没有发布项目。/);
  assert.doesNotMatch(run('renderProjects()'), /class="project-row"/);
});
test('moving a post from work to learning saves its classification and opens the learning page', async () => {
  const { context, run, handlers } = await setup();
  context.location.hash = '#work?item=post-job';
  context.calls = [];
  run(`state.admin=true;request=async (url,options)=>{calls.push({url,body:JSON.parse(options.body)});return {...state.posts.find(p=>p.id==='job'),...JSON.parse(options.body)}};requestModalClose=async()=>{};render=()=>{};toast=()=>{}`);
  const button = { disabled: false, textContent: '保存修改' };
  const form = { id: 'post-form', dataset: { id: 'job' }, values: { type: 'study', section: 'learning', title: '转入学习的记录', content: '正文', tag: '' }, matches: () => false, querySelector: selector => selector === 'button[type="submit"]' ? button : null, querySelectorAll: () => [] };
  for (const callback of handlers.submit) await callback({ target: form, preventDefault() {} });
  assert.equal(context.calls[0].url, '/api/posts/job');
  assert.equal(context.calls[0].body.section, 'learning');
  assert.equal(context.location.hash, 'study?item=post-job');
  assert.equal(run("state.posts.find(p=>p.id==='job').section"), 'learning');
});

test('personal articles have independent list, readable detail, escaped content and scoped search', async () => {
  const { run, context } = await setup();
  run(`state.posts.push({id:'essay',type:'article',title:'想法独有词<script>',content:'第一段\\n\\n第二段 <img src=x>',tag:'随笔',createdAt:'2026-10-19T00:00:00Z'})`);
  context.location.hash = '#articles';
  const list = run('articlesPage()');
  assert.match(list, /想法独有词&lt;script&gt;/);
  assert.match(list, /阅读全文/);
  assert.doesNotMatch(list, /学习独有词|工作独有词|data-action="new-post"/);
  assert.match(run("searchResults('想法独有词')"), /#articles\?item=post-essay/);
  assert.match(run("searchResults('学习独有词')"), /找到 0 条/);
  context.location.hash = '#articles?item=post-essay';
  const detail = run('detailReaderContent(currentDetail())');
  assert.match(detail, /aria-label="关闭文章"/);
  assert.match(run('articlesPage()'), /article-list-item/);
  assert.match(detail, /class="article-body">第一段\n\n第二段 &lt;img src=x&gt;/);
  assert.doesNotMatch(detail, /<script>|<img src=x>/);
  run('state.admin=true');
  assert.match(run('detailReaderContent(currentDetail())'), /编辑文章|删除文章/);
  context.location.hash = '#articles?item=post-missing';
  assert.match(run('articlesPage()'), /暂时找不到/);
  context.location.hash = '#work';
  assert.match(run("searchResults('想法独有词')"), /找到 0 条/);
  context.location.hash = '#home';
  assert.match(run("searchResults('想法独有词')"), /个人文章/);
});

test('article direct paths, home entry, fan navigation and editor expose the correct destinations', async () => {
  const { run, context, node } = await setup();
  context.location.hash = ''; context.location.pathname = '/articles';
  assert.equal(run('route()'), 'articles');
  run("state.posts.push({id:'essay',type:'article',title:'我的想法',content:'随笔正文',createdAt:'2026-12-01T12:00:00Z'})");
  assert.match(run('home()'), /class="chapter-link chapter-articles" href="#articles"/);
  assert.equal(run("fanPages.filter(p=>p.id==='articles').length"), 1);
  const home = run('home()');
  const chapterOrder = [...home.matchAll(/class="chapter-link chapter-([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(chapterOrder, ['about', 'work', 'life', 'study', 'articles', 'talk']);
  assert.ok(home.indexOf('class="friends-invitation"') > home.lastIndexOf('class="chapter-link chapter-talk"'));
  assert.equal((home.match(/class="chapter-book"/g)||[]).length, 3);
  assert.match(home, /PERSONAL ESSAYS[\s\S]*?个人文章[\s\S]*?1 篇文章/);
  assert.doesNotMatch(home, /class="article-directory-link"/);
  assert.deepEqual(Array.from(run('fanPages.map(p=>p.id)')), ['home', 'about', 'work', 'life', 'study', 'articles', 'talk', 'friends']);
  assert.equal(run("fanPages.at(-1).id"), 'friends');
  assert.equal(run('fanPages.length'), 8);
  run("state.admin=true; window.BlogWriter={open(options){ globalThis.openedWriter=options; }};postModal('article')");
  assert.equal(run('openedWriter.type'), 'article');
  assert.doesNotMatch(node.innerHTML, /id="post-section"/);
  const adminHtml = await fs.readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
  const adminNav = adminHtml.match(/<nav class="admin-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
  assert.deepEqual([...adminNav.matchAll(/href="#([a-z]+)"/g)].map(match => match[1]), ['about', 'work', 'life', 'moods', 'study', 'articles', 'talk', 'friends']);
});

test('work updates module shows newest-first changelog without mixing updates into work records', async () => {
  const { run, node, context } = await setup();
  run(`state.posts.push({id:'old-update',type:'update',title:'历史功能',content:'原来的内容',tag:'功能',createdAt:'2026-10-18T17:05:00Z'},{id:'new-update',type:'update',title:'修复<script>',content:'正文 <img src=x>\\n保留换行',tag:'debug',createdAt:'2026-10-22T02:00:00Z'});openModal=html=>{modalContent.innerHTML=html};`);
  const overview = run('workPage()');
  assert.match(overview, /href="#work\?module=updates"[^>]*>[\s\S]*?更新日志[\s\S]*?2 条更新/);
  assert.doesNotMatch(overview, /历史功能|修复&lt;script&gt;|work-updates-footer/);
  context.location.hash = '#work?module=records';
  assert.match(run('workPage()'), /工作独有词|日期归档/);
  assert.doesNotMatch(run('workPage()'), /历史功能/);
  context.location.hash = '#work?module=updates';
  const updatesView = run('workPage()');
  assert.ok(updatesView.indexOf('post-new-update') < updatesView.indexOf('post-old-update'));
  assert.match(updatesView, /修复&lt;script&gt;|正文 &lt;img src=x&gt;/);
  assert.doesNotMatch(updatesView, /<script>|<img src=x>|data-action="edit-post"|data-action="new-post"/);
  run('state.admin=true');
  assert.match(run('workPage()'), /data-type="update"|data-action="edit-post"|data-action="delete-post"/);
  run('state.admin=false;blogUpdatesModal()');
  assert.ok(node.innerHTML.indexOf('post-new-update') < node.innerHTML.indexOf('post-old-update'));
  assert.match(node.innerHTML, /修复&lt;script&gt;|正文 &lt;img src=x&gt;/);
  assert.doesNotMatch(node.innerHTML, /<script>|<img src=x>|data-action="edit-post"|data-action="new-post"/);
  run('state.admin=true;blogUpdatesModal()');
  assert.match(node.innerHTML, /data-type="update"|data-action="edit-post"|data-action="delete-post"/);
  assert.equal(run("postPage(state.posts.find(p=>p.id==='new-update'))"), 'work');
  assert.match(run("searchResults('历史功能')"), /更新日志|#work\?item=post-old-update/);
  run("window.BlogWriter={open(options){globalThis.openedWriter=options;}};postModal('update',state.posts.find(p=>p.id==='old-update'))");
  assert.equal(run('openedWriter.type'), 'update'); assert.equal(run('openedWriter.post.id'), 'old-update');
  context.location.hash='#study?item=post-old-update';assert.equal(run('route()'),'work');
});


test('record dates drive life and study archives, search and day editing without mixing sections', async () => {
  const {run, context, node} = await setup();
  run(`state.posts=[
    {id:'old',type:'study',section:'learning',title:'补写学习',content:'日期内容',date:'2024-02-29',createdAt:'2026-11-23T00:00:00Z'},
    {id:'plan-day',type:'study',section:'learning',planId:'p-day',title:'阶段同日',content:'阶段内',date:'2024-02-29',createdAt:'2026-11-23T00:30:00Z'},
    {id:'job-day',type:'study',section:'work',title:'同日工作',content:'工作内容',date:'2024-02-29',createdAt:'2026-11-23T01:00:00Z'},
    {id:'diary',type:'life',title:'补写日记',content:'日记内容',date:'2024-02-29',createdAt:'2026-11-23T02:00:00Z'}
  ];`);
  assert.equal(run("postDay(state.posts[0])"),'2024-02-29');
  assert.match(run("studyCalendarView('learning',archivedStudyPosts('learning'))"), /data-study-day="2024-02-29"/);
  assert.doesNotMatch(run("studyCalendarView('learning',archivedStudyPosts('learning'))"), /阶段同日/);
  assert.match(run('lifeArchiveView()'), /datetime="2024-02-29"/);
  context.location.hash='#study?module=notes';
  assert.match(run("searchResults('2024年2月29日')"), /补写学习/);
  assert.match(run("searchResults('2024-02-29')"), /补写学习/);
  assert.doesNotMatch(run("writingActions('study','写一篇','learning')"), /data-date=/);
  assert.doesNotMatch(run('studyPage()'), /按日期编辑/);
  node.innerHTML='unchanged'; run("dayEditor('study','learning','2024-02-29')");
  assert.equal(node.innerHTML,'unchanged');
  run("state.admin=true; dayEditor('study','learning','2024-02-29')");
  assert.match(node.innerHTML,/补写学习/); assert.doesNotMatch(node.innerHTML,/同日工作|补写日记|阶段同日/);
  assert.match(node.innerHTML,/data-date="2024-02-29"/);
  assert.match(run('studyPage()'),/按日期编辑/);
  run("state.posts[0].date='2024-03-01'");
  assert.doesNotMatch(run("studyCalendarView('learning',archivedStudyPosts('learning'))"),/data-study-day="2024-02-29"/);
  assert.match(run("studyCalendarView('learning',archivedStudyPosts('learning'))"),/data-study-day="2024-03-01"/);
});


test('backfill actions forward their date to the writer and previews use record order', async () => {
  const {run,context,handlers}=await setup();
  run(`state.admin=true; window.BlogWriter={open(options){globalThis.openedWriter=options;}};`);
  const button={dataset:{action:'new-post',type:'study',section:'work',date:'2024-02-29'}};
  for (const handle of handlers.click) await handle({target:{closest:selector=>selector==='[data-action]'?button:null}});
  assert.equal(run('openedWriter.date'),'2024-02-29'); assert.equal(run('openedWriter.section'),'work');
  run(`state.posts=[
    {id:'recent',type:'life',title:'日期最新',content:'a',date:'2024-03-03',createdAt:'2024-01-01T00:00:00Z'},
    {id:'middle',type:'life',title:'日期其次',content:'b',date:'2024-03-02',createdAt:'2024-01-02T00:00:00Z'},
    {id:'backfill',type:'life',title:'刚刚补写旧日',content:'c',date:'2020-01-01',createdAt:'2026-01-01T00:00:00Z'}
  ];state.posts.reverse();`);
  const preview=run("fanPreviewContent(fanPages.find(p=>p.id==='life'))");
  assert.match(preview,/日期最新|日期其次/);assert.doesNotMatch(preview,/刚刚补写旧日/);
  run(`state.posts=[{id:'ancient',type:'study',section:'learning',title:'早年',content:'x',date:'0004-02-29',createdAt:'2026-01-01T00:00:00Z'}];studyCalendarState.learning={month:'',day:''}`);
  const calendar=run("studyCalendarView('learning',archivedStudyPosts('learning'))");
  assert.match(calendar,/data-study-day="0004-02-29"/);
  assert.equal((calendar.match(/study-calendar-blank/g)||[]).length,6);
});


test('the date editor navigates months without changing the selection, then selects leap days within its section', async () => {
  const {run,node}=await setup();
  const listeners={};node.addEventListener=(type,listener)=>{listeners[type]=listener;};
  run(`state.admin=true;state.posts=[
    {id:'leap',type:'study',section:'learning',title:'闰日学习',content:'学习正文',date:'2024-02-29',createdAt:'2026-11-23T00:00:00Z'},
    {id:'private-work',type:'study',section:'work',title:'同日工作',content:'工作正文',date:'2024-02-29',createdAt:'2026-11-23T00:00:00Z'}
  ];dayEditor('study','learning','2024-01-31');`);
  const monthButton={disabled:false,dataset:{dayMonth:'2024-02'},hasAttribute:name=>name==='data-day-month',getAttribute:()=> '下个月'};
  listeners.click({target:{closest:()=>monthButton}});
  assert.match(node.innerHTML,/aria-label="2024-02 月历"/);
  assert.match(node.innerHTML,/data-date="2024-01-31"/);
  assert.match(node.innerHTML,/aria-label="2024-02-29，1篇记录"/);
  const dayButton={disabled:false,dataset:{daySelect:'2024-02-29'},hasAttribute:()=>false};
  listeners.click({target:{closest:()=>dayButton}});
  assert.match(node.innerHTML,/data-date="2024-02-29"/);
  assert.match(node.innerHTML,/data-action="edit-post" data-id="leap"/);
  assert.doesNotMatch(node.innerHTML,/同日工作|data-id="private-work"/);
  run("dayEditor('study','learning','0001-01-01')");
  assert.match(node.innerHTML,/data-day-month="" aria-label="上个月" disabled/);
  run("dayEditor('study','learning','9999-12-31')");
  assert.match(node.innerHTML,/data-day-month="" aria-label="下个月" disabled/);
});

test('about page renders project entry above education even when education is empty, and study dual flows isolate updates', async () => {
  const { run, context } = await setup();
  run(`
    state.projects = [{id:'p1',title:'手帐重构',status:'active',description:'desc'},{id:'p2',title:'旧工具',status:'completed',description:''}];
    state.profile = { ...previewData.profile, education: '', educationBachelor: '某大学', birthday: '1990-01-02', email: 'demo@example.com' };
  `);
  const withEdu = run('about()');
  assert.match(withEdu, /家乡[\s\S]*?生日[\s\S]*?1990-01-02[\s\S]*?邮箱/);
  assert.match(withEdu, /class="about-project-entry contact-external-link" id="about-projects" href="#work\?module=projects&from=about">查看个人项目/);
  assert.ok(withEdu.indexOf('about-project-entry') < withEdu.indexOf('profile-education'));
  run("state.profile = { ...previewData.profile, education: '', educationBachelor: '' };");
  const withoutEdu = run('about()');
  assert.match(withoutEdu, /href="#work\?module=projects&from=about"/);
  assert.doesNotMatch(withoutEdu, /profile-education/);
  context.location.hash = '#work?module=projects&from=about';
  assert.match(run('workPage()'), /href="#about\?item=about-projects">← 返回关于我/);

  run(`
    state.studyPlans = [
      {id:'plan-b',title:'第二阶段：系统实践',goal:'构建接口',status:'planned',order:2},
      {id:'plan-a',title:'第一阶段：网络基础',goal:'读完计网',status:'active',order:1}
    ];
    state.posts = [
      {id:'casual-today',type:'study',title:'今日随手记',content:'今天学的',createdAt:new Date().toISOString()},
      {id:'casual-legacy',type:'study',title:'老随手记录',content:'没有 section 和 planId',createdAt:'2026-10-01T00:00:00Z'},
      {id:'plan-a-u1',type:'study',section:'learning',planId:'plan-a',title:'阶段一更新A',content:'TCP 状态机',createdAt:'2026-12-01T00:00:00Z'},
      {id:'plan-b-u1',type:'study',section:'learning',planId:'plan-b',title:'阶段二更新B',content:'SQL 索引',createdAt:'2026-12-02T00:00:00Z'},
      {id:'work-p',type:'study',section:'work',title:'日常工作条',content:'发布记录',createdAt:'2026-12-03T00:00:00Z'}
    ];
  `);
  context.location.hash = '#study?module=notes';
  const notesHtml = run('studyPage()');
  assert.match(notesHtml, /今日随手记/);
  assert.match(notesHtml, /LEARNING \/ 02/);
  assert.match(notesHtml, /data-study-day="2026-10-01"/);
  assert.doesNotMatch(notesHtml, /阶段一更新A|阶段二更新B|日常工作条/);

  context.location.hash = '#study?module=plans';
  const plansHtml = run('studyPage()');
  assert.ok(plansHtml.indexOf('第一阶段：网络基础') < plansHtml.indexOf('第二阶段：系统实践'));
  assert.doesNotMatch(plansHtml, /data-action="new-study-plan"/);

  context.location.hash = '#study?item=plan-plan-a';
  const detailHtml = run('detailReaderContent(currentDetail())');
  assert.match(detailHtml, /第一阶段：网络基础/);
  assert.match(detailHtml, /aria-label="关闭学习阶段"/);
  assert.match(detailHtml, /阶段一更新A/);
  assert.doesNotMatch(detailHtml, /阶段二更新B|老随手记录|日常工作条|data-action="new-post"/);

  run('state.admin = true');
  assert.match(run('detailReaderContent(currentDetail())'), /data-action="new-post"[^>]*data-plan-id="plan-a"/);
  assert.match(run('detailReaderContent(currentDetail())'), /data-action="edit-study-plan"[^>]*data-id="plan-a"/);
  assert.match(run('detailReaderContent(currentDetail())'), /data-action="delete-study-plan"[^>]*data-id="plan-a"/);

  context.location.hash = '#study';
  assert.match(run("searchResults('第一阶段')"), /href="#study\?item=plan-plan-a"[^>]*><span>阶段学习计划<\/span>/);
  assert.match(run("searchResults('TCP')"), /href="#study\?item=post-plan-a-u1"[^>]*><span>阶段更新 · 第一阶段：网络基础<\/span>/);
  assert.match(run("searchResults('今日随手')"), /href="#study\?item=post-casual-today"[^>]*><span>学习手记<\/span>/);
  assert.match(run("searchResults('日常工作')"), /找到 0 条/);
});

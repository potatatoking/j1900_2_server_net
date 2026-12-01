import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';

test('RSS publishes safe, canonical, bounded entries and supports reader caching', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'blog-rss-'));
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));
  const port=listener.address().port;await new Promise(r=>listener.close(r));
  await fs.copyFile(new URL('../server.js',import.meta.url),path.join(dir,'server.js'));
  await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}');
  await fs.mkdir(path.join(dir,'data'));
  const posts=Array.from({length:55},(_,i)=>({id:`post-${i}`,type:i===54?'study':'article',section:i===54?'work':undefined,title:`文章 ${i} & <测试>`,content:i===54?'中文 <img src=x onerror=alert(1)> ]]> \u0001':'正文',createdAt:new Date(Date.UTC(2026,0,i+1)).toISOString(),date:'2020-01-01'}));
  posts.push(...['life','update'].map(type=>({id:type,type,title:'EXCLUDED_'+type,createdAt:'2026-03-01T00:00:00Z'})));
  const projects=[{id:'qa',title:'项目 QA',status:'active',description:'中文 <img src=x onerror=alert(1)> ]]> \u0001',createdAt:'2026-02-26T00:00:00Z'},{id:'done',title:'完成项目',status:'completed',createdAt:'2026-02-25T00:00:00Z'},{id:'private',title:'PRIVATE_PROJECT',status:'draft'}];
  await fs.writeFile(path.join(dir,'data/blog.json'),JSON.stringify({projects,profile:{name:'A & B'},posts,topics:[],drafts:[{title:'DRAFT_SECRET'}],moods:[{note:'MOOD_SECRET'}]}));
  const child=spawn(process.execPath,['server.js'],{cwd:dir,env:{...process.env,PORT:String(port),BLOG_SITE_URL:'https://feed.example.test/'},stdio:'ignore'});
  t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(r=>child.once('exit',r));}await fs.rm(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<60;i++){try{await fetch(base+'/api/session');break;}catch{await new Promise(r=>setTimeout(r,50));}}
  const response=await fetch(base+'/rss.xml',{headers:{Host:'evil.example'}});
  assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/rss\+xml/);
  const xml=await response.text();
  assert.equal((xml.match(/<item>/g)||[]).length,50);
  assert.match(xml,/<title>A &amp; B/);
  assert.match(xml,/https:\/\/feed\.example\.test\/#work\?item=project-qa/);
  assert.match(xml,/<guid isPermaLink="false">urn:blog:project:qa<\/guid>/);
  assert.match(xml,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(xml,/<img|evil\.example|DRAFT_SECRET|MOOD_SECRET|EXCLUDED_|PRIVATE_PROJECT|文章 54|\u0001/);
  assert.match(xml,/<pubDate>Thu, 26 Feb 2026 00:00:00 GMT<\/pubDate>/);
  assert.match(xml, /已完成项目/);
  assert.match(xml, /进行中项目/);
  const etag=response.headers.get('etag');assert.ok(etag);
  const cached=await fetch(base+'/rss.xml',{headers:{'If-None-Match':etag}});assert.equal(cached.status,304);assert.equal(await cached.text(),'');
  const head=await fetch(base+'/rss.xml',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(head.headers.get('etag'),etag);
  for(const route of ['/rss','/feed.xml']){const alias=await fetch(base+route,{redirect:'manual'});assert.equal(alias.status,301);assert.equal(alias.headers.get('location'),'/rss.xml');}
  assert.equal((await fetch(base+'/rss.xml',{method:'POST'})).status,405);
});

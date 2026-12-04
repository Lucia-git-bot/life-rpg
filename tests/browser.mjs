import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
const { chromium }=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const html=process.env.LIFE_RPG_HTML ? resolve(process.env.LIFE_RPG_HTML) : fileURLToPath(new URL('../index.html',import.meta.url));
const prototypePath=new URL('./fixtures/prototype-original.html',import.meta.url);
const executablePath=process.env.CHROMIUM_PATH;
const key='life-rpg-freedom-v3', legacy='life-rpg-freedom-v1';
const path='/life-rpg/';
const document=await readFile(html);
const server=createServer((request,res)=>{
  if (request.url!==path) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(document);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port+path;
const launch={executablePath,args:['--disable-dev-shm-usage']};
const browser=await chromium.launch(launch);
console.log('Chromium '+browser.version()+' · '+html);
let failures=0, count=0;
const pageErrors=[];
const track=p=>p.on('pageerror',e=>pageErrors.push(e.message));
const wait=async (p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:3000});
const run=async (name,fn,options={},init)=>{
  if (process.env.QA_MATCH && !name.startsWith(process.env.QA_MATCH+' ')) return;
  count++;
  const context=await browser.newContext({timezoneId:'Asia/Shanghai',...options});
  context.setDefaultTimeout(4000);
  context.on('page',track);
  try {
    if (init) await context.addInitScript(init);
    await fn(context);
    assert.deepEqual(pageErrors,[]);
    console.log('PASS '+name);
  } catch(e) {
    failures++;
    console.error('FAIL '+name+'\n'+e.stack);
  } finally {
    pageErrors.length=0;
    await context.close();
  }
};
const open=async (context,view='',url=origin)=>{
  const p=await context.newPage();
  await p.goto(url+(view?'#'+view:''));
  return p;
};
const action=(p,a,id)=>p.locator('[data-action="'+a+'"]'+(id===undefined?'':'[data-id="'+id+'"]'));
const exact=(p,name)=>p.getByRole('button',{name,exact:true});
const dialog=p=>p.locator('dialog[open]');
const save=p=>exact(p,'保存').click();
const state=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
const revision=(p,n)=>wait(p,([key,n])=>JSON.parse(localStorage.getItem(key))?.rev===n,[key,n]);
const mode=async (p,m)=>action(p,'mode',m).click();
const settle=async (p,id,{failure=false,notes=''}={})=>{
  await action(p,'settle',id).click();
  if (failure) {
    await dialog(p).locator('[name=outcome]').selectOption('failed');
    await dialog(p).locator('[name=note]').fill(notes||'收到范围不匹配的回复');
    await dialog(p).locator('[name=next]').fill('下次先核对职责');
  }
  await exact(p,'确认结算').click();
  await dialog(p).waitFor({state:'hidden'});
};
const download=async p=>{
  const d=p.waitForEvent('download',{timeout:4000});
  await action(p,'export').click();
  const file=await d;
  return {text:await readFile(await file.path(),'utf8'),file};
};
const upload=async (p,contents)=>{
  const pending=p.waitForEvent('filechooser',{timeout:4000});
  await action(p,'import').click();
  const chooser=await pending;
  await chooser.setFiles({name:'archive.json',mimeType:'application/json',buffer:Buffer.from(contents)});
};
const fileVersion=context=>open(context,'quests',pathToFileURL(html).href);
const prototype={
  version:1,start:'2026-12-01',tasks:[{id:'old',name:'旧任务',type:'side',attr:3,xp:20}],
  logs:[{id:'oldlog',taskId:'old',name:'旧任务',type:'side',attr:3,xp:20,day:'2026-12-01',time:1796054400000}],
  results:[{id:'oldresult',text:'旧成果',day:'2026-12-01'}],
  modes:{'2026-12-01':'轻量'},reviews:{'2026-12-01':{resistance:'2',autonomy:'4',text:'旧复盘'}},
};

await run('E01 奖励、等级、七属性总和、重复与撤销',async c=>{
  const p=await open(c,'quests');
  await settle(p,'s4');
  await settle(p,'s4');
  await settle(p,'s2',{failure:true});
  await settle(p,'s12');
  assert.deepEqual((await state(p)).logs.map(x=>x.xp),[50,0,10,50]);
  await p.getByRole('link',{name:'角色大厅'}).click();
  assert.match(await p.locator('.rank').innerText(),/Lv\. 2[\s\S]*110 XP/);
  const attrs=await p.locator('.attribute .row span').allTextContents();
  assert.equal(attrs.length,7);
  assert.equal(attrs.map(x=>+x.match(/· (\d+) XP/)[1]).reduce((a,b)=>a+b),110);
  await p.getByRole('link',{name:'成长记录'}).click();
  await action(p,'remove').first().click();
  await exact(p,'确认移除').click();
  await dialog(p).waitFor({state:'hidden'});
  await p.getByRole('link',{name:'角色大厅'}).click();
  assert.match(await p.locator('.rank').innerText(),/Lv\. 1[\s\S]*60 XP/);
});
await run('E02 现实成果与章节证据，可补充和移除，XP 独立',async c=>{
  const p=await open(c,'chapters');
  const chapter=p.locator('.chapter').first();
  for (const [i,label] of [[0,'第一证据'],[0,'补充证据'],[1,'第二目标证据']]) {
    await chapter.locator('li').nth(i).locator('[data-action=result]').click();
    await dialog(p).locator('[name=text]').fill(label);
    await save(p);
    await dialog(p).waitFor({state:'hidden'});
  }
  assert.match(await chapter.innerText(),/已通关/);
  const s=await state(p);
  assert.equal(s.logs.length,0);
  assert.equal(s.results.length,3);
  await p.getByRole('link',{name:'成就收藏'}).click();
  assert.match(await p.locator('.badge').filter({hasText:'章节通关'}).innerText(),/已解锁/);
  await p.getByRole('link',{name:'成长记录'}).click();
  await action(p,'journal','results').click();
  for(const label of ['第一证据','补充证据']){
    await p.locator('.record').filter({hasText:label}).locator('[data-action=remove]').click();
    await exact(p,'确认移除').click();
    await dialog(p).waitFor({state:'hidden'});
    await p.getByRole('link',{name:'人生章节'}).click();
    assert.match(await chapter.innerText(),label==='第一证据'?/已通关/:/通关目标 1 \/ 2/);
    await p.getByRole('link',{name:'成长记录'}).click();
  }
});
await run('E03 真实下载及文件选择事件，V3 取消和确认恢复',async c=>{
  const p=await open(c,'quests');
  await mode(p,'轻量');
  await settle(p,'s0');
  await p.getByRole('link',{name:'规则与存档'}).click();
  const backup=await download(p);
  assert.match(backup.file.suggestedFilename(),/^life-rpg-save-/);
  const before=JSON.parse(backup.text);
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s4');
  await p.getByRole('link',{name:'规则与存档'}).click();
  await upload(p,backup.text);
  await exact(p,'取消').click();
  assert.equal((await state(p)).logs.length,2);
  await upload(p,backup.text);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  await p.reload();
  const restored=await state(p);
  assert.ok(restored.rev>before.rev);
  assert.deepEqual({...restored,rev:before.rev},before);
});
await run('E04 V1 文件选择迁移并保留记录，V3 重读',async c=>{
  const p=await open(c,'settings');
  await upload(p,JSON.stringify(prototype));
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  const s=await state(p);
  assert.equal(s.version,3);
  assert.equal(s.tasks[0].id,'old');
  assert.equal(s.logs[0].outcome,'done');
  assert.equal(s.logs[0].xp,20);
  assert.equal(s.results[0].chapterId,'c1');
  assert.deepEqual(s.modes,prototype.modes);
  assert.deepEqual(s.reviews,prototype.reviews);
  await p.reload();
  assert.deepEqual(JSON.parse((await download(p)).text),s);
});
await run('E05 同源 V1 旧键自动读取，首次保存不覆盖旧键',async c=>{
  const p=await open(c);
  await p.evaluate(([key,value])=>localStorage.setItem(key,value),[legacy,JSON.stringify(prototype)]);
  await p.reload();
  assert.match(await p.locator('.rank').innerText(),/20 XP/);
  await mode(p,'冲刺');
  await revision(p,1);
  assert.deepEqual(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),legacy)),prototype);
  assert.equal((await state(p)).logs[0].id,'oldlog');
});
await run('E06 损坏或未来格式拒绝，保留字节，可恢复',async c=>{
  const p=await open(c,'settings');
  const seed=(await download(p)).text;
  await upload(p,'bad{');
  await p.getByText('无法读取此文件。',{exact:false}).waitFor();
  assert.equal(await state(p),null);
  await upload(p,JSON.stringify({...JSON.parse(seed),version:99}));
  await p.waitForTimeout(120);
  assert.equal(await dialog(p).count(),0);
  const old='坏掉的原始记录{';
  await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,old]);
  await p.reload();
  await p.getByText('当前存档未能读取。',{exact:false}).waitFor();
  const recovery=await download(p);
  assert.match(recovery.file.suggestedFilename(),/^life-rpg-unreadable-/);
  assert.equal(recovery.text,old);
  await upload(p,seed);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).tasks.length,15);
});
await run('E07 Web Locks 双标签页并发结算不双发 XP 或丢流水',async c=>{
  const [a,b]=await Promise.all([open(c,'quests'),open(c,'quests')]);
  assert.equal(await a.evaluate(()=>!!navigator.locks),true);
  for (let i=0;i<4;i++){
    await Promise.all([action(a,'settle','s4').click(),action(b,'settle','s4').click()]);
    await Promise.all([exact(a,'确认结算').click(),exact(b,'确认结算').click()]);
    await Promise.all([dialog(a).waitFor({state:'hidden'}),dialog(b).waitFor({state:'hidden'})]);
  }
  const s=await state(a);
  assert.equal(s.logs.length,8);
  assert.equal(s.logs.reduce((n,l)=>n+l.xp,0),50);
  assert.deepEqual(await state(b),s);
});
await run('E08 无 Web Locks 时 IndexedDB 串行写入',async c=>{
  const [a,b]=await Promise.all([open(c,'quests'),open(c,'quests')]);
  assert.equal(await a.evaluate(()=>!!navigator.locks),false);
  for(let i=0;i<4;i++){
    await Promise.all([action(a,'settle','s4').click(),action(b,'settle','s4').click()]);
    await Promise.all([exact(a,'确认结算').click(),exact(b,'确认结算').click()]);
    await Promise.all([dialog(a).waitFor({state:'hidden'}),dialog(b).waitFor({state:'hidden'})]);
  }
  const s=await state(a);
  assert.equal(s.logs.length,8);
  assert.equal(s.logs.reduce((n,l)=>n+l.xp,0),50);
},{},()=>Object.defineProperty(navigator,'locks',{value:undefined}));
await run('E09 恢复确认期间另一页写入，拒绝覆盖',async c=>{
  const a=await open(c,'settings');
  const before=(await download(a)).text;
  const b=await open(c,'quests');
  await upload(a,before);
  await dialog(a).waitFor();
  await settle(b,'s4');
  await exact(a,'确认覆盖').click();
  await wait(a,()=>!document.querySelector('dialog').open||!!document.querySelector('.form-error')?.textContent);
  assert.equal((await state(a)).logs.length,1,'the other tab’s newest action must still exist');
  await dialog(a).getByRole('alert').getByText(/存档已发生变化/).waitFor();
  await exact(a,'取消').click();
  await upload(a,before);
  await exact(a,'确认覆盖').click();
  await dialog(a).waitFor({state:'hidden'});
  assert.equal((await state(a)).logs.length,0);
});
await run('E10 两标签页编辑同一条任务和章节，先保存结果保留',async c=>{
  const [a,b]=await Promise.all([open(c,'quests'),open(c,'quests')]);
  await Promise.all([action(a,'task','s0').click(),action(b,'task','s0').click()]);
  await dialog(a).locator('[name=name]').fill('第一版');
  await dialog(b).locator('[name=name]').fill('失效表单');
  await save(a);
  await dialog(a).waitFor({state:'hidden'});
  await save(b);
  await dialog(b).getByRole('alert').getByText(/内容已发生变化/).waitFor();
  assert.equal((await state(a)).tasks[0].name,'第一版');
  await exact(b,'取消').click();
  await Promise.all([a.getByRole('link',{name:'人生章节'}).click(),b.getByRole('link',{name:'人生章节'}).click()]);
  await Promise.all([action(a,'chapter','c1').click(),action(b,'chapter','c1').click()]);
  await dialog(a).locator('[name=title]').fill('第一版章节');
  await dialog(b).locator('[name=title]').fill('失效章节');
  await save(a);
  await dialog(a).waitFor({state:'hidden'});
  await save(b);
  await dialog(b).getByRole('alert').getByText(/内容已发生变化/).waitFor();
  assert.equal((await state(a)).chapters[0].title,'第一版章节');
});
await run('E11 外部写入保留规则草稿并拒绝冲突规则',async c=>{
  const [a,b]=await Promise.all([open(c,'settings'),open(c,'settings')]);
  await a.locator('[name=notes]').fill('A 未提交的草稿');
  await b.locator('[name=notes]').fill('B 已提交的规则');
  await exact(b,'保存规则').click();
  await revision(b,1);
  await a.waitForTimeout(180);
  assert.equal(await a.locator('[name=notes]').inputValue(),'A 未提交的草稿');
  await exact(a,'保存规则').click();
  await a.locator('#toast').getByText(/内容已发生变化/).waitFor();
  assert.equal((await state(a)).notes,'B 已提交的规则');
});
await run('E12 前台跨午夜，结算、模式和未提交行动预览更新',async c=>{
  const p=await c.newPage();
  await p.clock.install({time:new Date('2026-12-02T15:59:40.000Z')});
  await p.goto(origin+'#quests');
  await mode(p,'轻量');
  await revision(p,1);
  await settle(p,'s0');
  await action(p,'settle','s0').click();
  assert.match(await p.locator('#estimate').innerText(),/0 XP/);
  await p.clock.fastForward(22000);
  await p.getByText(/12月3日/).waitFor();
  assert.match(await p.locator('#estimate').innerText(),/10 XP/);
  assert.equal(await action(p,'mode','标准').getAttribute('aria-pressed'),'true');
  await exact(p,'确认结算').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.deepEqual((await state(p)).logs.map(l=>[l.day,l.xp]),[['2026-12-02',10],['2026-12-03',10]]);
});
await run('E13 配额拒绝，存档原样保留并可重试，错误在对话框内',async c=>{
  const p=await open(c,'quests');
  await settle(p,'s0');
  await p.evaluate(()=>{window.simulateQuota=true;});
  await action(p,'settle','s4').click();
  await exact(p,'确认结算').click();
  await dialog(p).getByRole('alert').getByText(/空间不足/).waitFor();
  assert.equal((await state(p)).logs.length,1);
  await p.evaluate(()=>{window.simulateQuota=false;});
  await exact(p,'确认结算').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).logs.length,2);
},{},()=>{
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(...args){
    if(window.simulateQuota) throw new DOMException('quota','QuotaExceededError');
    return set.apply(this,args);
  };
});
await run('E14 无并发保护技术时拒绝写入且备份仍可导出',async c=>{
  const p=await open(c,'quests');
  await action(p,'settle','s4').click();
  await exact(p,'确认结算').click();
  await dialog(p).getByRole('alert').getByText(/无法安全写入/).waitFor();
  assert.equal(await state(p),null);
  await exact(p,'取消').click();
  await p.getByRole('link',{name:'规则与存档'}).click();
  assert.equal(JSON.parse((await download(p)).text).logs.length,0);
},{},()=>{
  Object.defineProperty(navigator,'locks',{value:undefined});
  Object.defineProperty(window,'indexedDB',{value:undefined});
});
await run('E15 file:// 离线、刷新、关标签后重开及 V2 恢复',async c=>{
  await c.setOffline(true);
  const outside=[];
  c.on('request',r=>{if(/^https?:/.test(r.url())) outside.push(r.url());});
  let p=await fileVersion(c);
  await settle(p,'s0');
  await p.reload();
  assert.equal((await state(p)).logs.length,1);
  await p.close();
  p=await fileVersion(c);
  assert.equal((await state(p)).logs.length,1);
  await p.getByRole('link',{name:'规则与存档'}).click();
  const backup=(await download(p)).text;
  await upload(p,backup);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).logs.length,1);
  assert.deepEqual(outside,[]);
});
await run('E16 完整退出 Chromium，同一配置再次启动',async ()=>{
  const dir=await mkdtemp(join(tmpdir(),'life-rpg-profile-'));
  let persistent;
  try {
    persistent=await chromium.launchPersistentContext(dir,{...launch,timezoneId:'Asia/Shanghai'});
    const p=await open(persistent,'quests',pathToFileURL(html).href);
    await settle(p,'s4');
    await persistent.close();
    persistent=await chromium.launchPersistentContext(dir,{...launch,timezoneId:'Asia/Shanghai'});
    const reopened=await open(persistent,'quests',pathToFileURL(html).href);
    assert.equal((await state(reopened)).logs[0].xp,50);
  } finally {
    await persistent?.close().catch(()=>{});
    await rm(dir,{force:true,recursive:true});
  }
});
await run('E17 键盘跳转、对话框 Escape、结算后焦点归还',async c=>{
  const p=await open(c,'quests');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'跳到主要内容');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'content');
  assert.equal(new URL(p.url()).hash,'#quests');
  await action(p,'settle','s0').focus();
  await p.keyboard.press('Enter');
  await dialog(p).waitFor();
  assert.equal(await p.evaluate(()=>document.activeElement.closest('dialog')!==null),true);
  await p.keyboard.press('Escape');
  await dialog(p).waitFor({state:'hidden'});
  await wait(p,()=>document.activeElement.dataset.action==='settle');
  await p.keyboard.press('Enter');
  await exact(p,'确认结算').focus();
  await p.keyboard.press('Enter');
  await dialog(p).waitFor({state:'hidden'});
  await wait(p,()=>document.activeElement.dataset.action==='settle');
  assert.match(await action(p,'settle','s0').getAttribute('aria-label'),/定向投递/);
});
await run('E18 移动触屏 390px 导航、失败记录、复盘和恢复',async c=>{
  const p=await open(c,'quests');
  await action(p,'settle','s0').tap();
  await dialog(p).locator('[name=outcome]').selectOption('failed');
  assert.equal(await dialog(p).locator('[name=note]').getAttribute('required'),'');
  await dialog(p).locator('[name=note]').fill('暂未投递，发现行业不合适');
  await dialog(p).locator('[name=next]').fill('筛选下一家');
  await exact(p,'确认结算').tap();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).logs[0].xp,5);
  await p.getByRole('link',{name:'成长记录'}).tap();
  await action(p,'journal','reviews').tap();
  await exact(p,'填写今日复盘').tap();
  await dialog(p).locator('[name=text]').fill('今天选择了一条合适的行动');
  await exact(p,'保存').tap();
  await dialog(p).waitFor({state:'hidden'});
  await p.getByRole('link',{name:'规则与存档'}).tap();
  const backup=(await download(p)).text;
  await upload(p,backup);
  await exact(p,'确认覆盖').tap();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal(Object.keys((await state(p)).reviews).length,1);
},{viewport:{width:390,height:780},isMobile:true,hasTouch:true});
await run('E19 六页重排 320–1440px 及合法长目标表单',async c=>{
  const p=await open(c,'chapters');
  await action(p,'chapter','c1').click();
  await action(p,'add-goal').click();
  const input=dialog(p).locator('[name=goal2]');
  assert.equal(await input.getAttribute('maxlength'),'300');
  await input.fill('abcdefghijklmnopqrstuvwxyz'.repeat(11));
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  for (const width of [320,360,390,640,641,768,860,861,1024,1440]){
    await p.setViewportSize({width,height:700});
    for(const view of ['home','quests','chapters','growth','achievements','settings']){
      await p.goto(origin+'#'+view);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),view+' overflows at '+width);
    }
  }
});
await run('E20 外部清空存档后，旧标签页写入不会复活旧记录',async c=>{
  const a=await open(c,'quests');
  await settle(a,'s4');
  const b=await open(c,'growth');
  await a.evaluate(()=>localStorage.clear());
  await b.getByRole('link',{name:'任务大厅'}).click();
  await settle(b,'s0');
  assert.deepEqual((await state(b)).logs.map(x=>x.taskId),['s0']);
});
await run('E21 读取有效修订上界后仍能继续写入',async c=>{
  const p=await open(c,'settings');
  const raw=JSON.parse((await download(p)).text);
  raw.rev=Number.MAX_SAFE_INTEGER-1;
  await p.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,raw]);
  await p.reload();
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s0');
  assert.equal((await state(p)).rev,0);
  assert.equal((await state(p)).logs[0].xp,10);
});

await run('E22 保存锁等待时重复提交与 Escape 不产生第二条流水',async c=>{
  const p=await open(c,'quests');
  await p.evaluate(k=>{
    window.holdWriter=navigator.locks.request(k,()=>new Promise(resolve=>{window.releaseWriter=resolve;}));
  },key);
  await wait(p,()=>typeof window.releaseWriter==='function');
  await action(p,'settle','s4').click();
  await exact(p,'确认结算').click();
  await p.keyboard.press('Escape');
  assert.equal(await dialog(p).count(),1);
  assert.equal(await exact(p,'取消').isDisabled(),true);
  await dialog(p).locator('form').evaluate(form=>form.requestSubmit());
  await p.evaluate(()=>window.releaseWriter());
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).logs.length,1);
});
await run('E23 已发布原型真实生成的 V1 JSON，迁移重复历史及自定义数据',async c=>{
  const old=await open(c,'',prototypePath.href);
  await old.locator('#modes').getByRole('button',{name:'轻量'}).click();
  await old.locator('#tasks .complete').first().click();
  old.once('dialog',d=>d.accept());
  await old.locator('#tasks .complete').first().click();
  await old.getByText('添加自定义任务').click();
  await old.locator('#taskname').fill('从原型自定义的任务');
  await old.locator('#taskform button').click();
  await old.locator('#resulttext').fill('从原型记录的现实成果');
  await old.locator('#addresult').click();
  await old.locator('#autonomy').selectOption('4');
  await old.locator('#reflection').fill('从原型记录的复盘');
  await old.locator('#saveReview').click();
  const pending=old.waitForEvent('download',{timeout:4000});
  await old.locator('#export').click();
  const archive=await readFile(await (await pending).path(),'utf8');
  const input=JSON.parse(archive);
  assert.equal(input.version,1);
  assert.equal(input.logs.length,2);
  const p=await open(c,'settings');
  await upload(p,archive);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  const output=await state(p);
  assert.deepEqual(output.logs.map(({outcome,note,next,...snapshot})=>snapshot),input.logs);
  assert.deepEqual(output.modes,input.modes);
  assert.deepEqual(output.reviews,input.reviews);
  assert.equal(output.results[0].text,input.results[0].text);
  assert.equal(output.results[0].goalId,'');
  assert.ok(output.tasks.some(t=>t.name==='从原型自定义的任务'));
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s0');
  assert.deepEqual((await state(p)).logs.map(l=>l.xp),[10,10,0]);
});
await run('E24 任务历史属性、规则调级、0 XP 失败与有效失败快照',async c=>{
  const p=await open(c,'quests');
  await settle(p,'s4');
  await action(p,'task','s4').click();
  await dialog(p).locator('[name=attr]').selectOption('2');
  await dialog(p).locator('[name=xp]').fill('99');
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  await p.getByRole('link',{name:'规则与存档'}).click();
  await p.locator('[name=level]').fill('25');
  await p.locator('[name=attribute]').fill('25');
  await p.locator('[name=failure]').fill('0');
  await exact(p,'保存规则').click();
  await revision(p,3);
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s2',{failure:true});
  await settle(p,'s2');
  await p.getByRole('link',{name:'角色大厅'}).click();
  assert.match(await p.locator('.rank').innerText(),/Lv\. 3[\s\S]*70 XP/);
  const s=await state(p);
  assert.deepEqual(s.logs.map(l=>[l.attr,l.xp]),[[1,50],[1,0],[1,20]]);
});
await run('E25 拒绝本地存储访问，阻止静默假保存',async c=>{
  const p=await open(c,'quests');
  await p.getByText('当前存档未能读取。',{exact:false}).waitFor();
  await action(p,'settle','s0').click();
  await exact(p,'确认结算').click();
  await dialog(p).getByRole('alert').getByText(/浏览器拒绝访问本地存档/).waitFor();
  assert.equal(await p.locator('#savestatus').innerText(),'保存未完成');
},{},()=>{
  Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked-for-test','SecurityError');}});
});
await run('E26 实际 1.0.0 V2 备份可升级，保留证据和 XP',async c=>{
  const contents=await readFile(new URL('./fixtures/mvp-1.0.0-save.json',import.meta.url),'utf8');
  const previous=JSON.parse(contents);
  const p=await open(c,'settings');
  await upload(p,contents);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.deepEqual({...await state(p),rev:previous.rev,version:previous.version},previous);
  await p.getByRole('link',{name:'人生章节'}).click();
  assert.match(await p.locator('.chapter').first().innerText(),/通关目标 1 \/ 2/);
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s2');
  const current=await state(p);
  assert.deepEqual(current.logs.map(l=>l.xp),[50,20]);
  assert.deepEqual(current.results,previous.results);
});
await run('E27 file:// 双标签无 Web Locks 时并发保存',async c=>{
  await c.setOffline(true);
  const [a,b]=await Promise.all([fileVersion(c),fileVersion(c)]);
  await Promise.all([action(a,'settle','s4').click(),action(b,'settle','s4').click()]);
  await Promise.all([exact(a,'确认结算').click(),exact(b,'确认结算').click()]);
  await Promise.all([dialog(a).waitFor({state:'hidden'}),dialog(b).waitFor({state:'hidden'})]);
  const [first,second]=await Promise.all([state(a),state(b)]);
  assert.deepEqual(first,second);
  assert.equal(first.logs.length,2);
  assert.equal(first.logs.reduce((n,l)=>n+l.xp,0),50);
},{},()=>Object.defineProperty(navigator,'locks',{value:undefined}));

await run('E28 结算反馈按需展开，切换有效失败保留草稿',async c=>{
  const p=await open(c,'quests');
  await action(p,'settle','s0').click();
  const form=dialog(p);
  const outcome=form.locator('[name=outcome]');
  const details=form.locator('details');
  assert.equal(await details.getAttribute('open'),null);
  await details.locator('summary').click();
  await form.locator('[name=note]').fill('原先准备的反馈');
  await outcome.selectOption('failed');
  await details.locator('summary').click();
  assert.notEqual(await details.getAttribute('open'),null);
  assert.equal(await form.locator('[name=note]').inputValue(),'原先准备的反馈');
  assert.equal(await form.locator('[name=next]').getAttribute('required'),'');
  await exact(p,'确认结算').click();
  assert.equal((await state(p)),null);
  await outcome.selectOption('done');
  await exact(p,'确认结算').click();
  await form.waitFor({state:'hidden'});
  assert.equal((await state(p)).logs[0].note,'原先准备的反馈');
  assert.equal((await state(p)).logs[0].xp,10);
});
await run('E29 320px 底栏六页可达，手机优先展示节奏与存档',async c=>{
  const p=await open(c);
  const nav=p.getByRole('navigation',{name:'游戏导航'});
  assert.equal(await nav.evaluate(el=>getComputedStyle(el).position),'fixed');
  const links=nav.getByRole('link');
  assert.equal(await links.count(),6);
  for(let i=0;i<6;i++){
    const link=links.nth(i);
    await link.tap();
    await wait(p,index=>document.querySelectorAll('#nav a')[index]?.hasAttribute('aria-current'),i);
    assert.equal(await link.getAttribute('aria-current'),'page');
    const rect=await link.boundingBox();
    assert.ok(rect.width>=44&&rect.height>=44);
  }
  assert.equal(await p.evaluate(()=>document.querySelector('.backup-panel').getBoundingClientRect().top<document.querySelector('.rules-panel').getBoundingClientRect().top),true);
  await nav.getByRole('link',{name:'任务大厅'}).tap();
  await p.locator('.quest-list').waitFor();
  assert.equal(await p.evaluate(()=>document.querySelector('.mode-panel').getBoundingClientRect().top<document.querySelector('.quest-list').getBoundingClientRect().top),true);
},{viewport:{width:320,height:740},isMobile:true,hasTouch:true});
await run('E30 上一版 1.0.1 实际 JSON 完整恢复并继续记录',async c=>{
  const contents=await readFile(new URL('./fixtures/mvp-1.0.1-save.json',import.meta.url),'utf8');
  const previous=JSON.parse(contents);
  const p=await open(c,'settings');
  await upload(p,contents);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.deepEqual({...await state(p),rev:previous.rev,version:previous.version},previous);
  await p.getByRole('link',{name:'任务大厅'}).click();
  await settle(p,'s0');
  assert.equal((await state(p)).logs.length,previous.logs.length+1);
});

await run('E31 文本批量预览、历史补录和每日 XP 上限',async c=>{
  const p=await open(c,'quests');
  const yesterday=await p.evaluate(()=>shiftDate(day(),-1));
  await action(p,'quick').click();
  await dialog(p).locator('[name=quickText]').fill(yesterday+' 投递 3 次\n'+yesterday+' 投递 | 2 | 已核对职责');
  await exact(p,'生成待确认清单').click();
  await p.locator('#quick-summary').getByText(/合计 10 XP/).waitFor();
  assert.equal(await state(p),null);
  await exact(p,'确认结算').click();
  await dialog(p).waitFor({state:'hidden'});
  const s=await state(p);
  assert.deepEqual(s.logs.map(l=>[l.day,l.meta.quantity,l.xp]),[[yesterday,3,10],[yesterday,2,0]]);
  await p.getByRole('link',{name:'成长记录'}).click();
  await action(p,'journal','report').click();
  assert.match(await p.locator('.report-panel').innerText(),/5 次行动/);
});
await run('E32 JSON 导入、未知行动必须人工确认、稳定编号拒绝重放',async c=>{
  const p=await open(c,'quests');
  const json=JSON.stringify({schema:'life-rpg/actions@1',rows:[{name:'整理沟通样本',quantity:2,importId:'demo-key'}]});
  const start=async()=>{
    await action(p,'quick').click();
    await dialog(p).locator('[name=quickFile]').setInputFiles({name:'actions.json',mimeType:'application/json',buffer:Buffer.from(json)});
    await exact(p,'生成待确认清单').click();
  };
  await start();
  await exact(p,'预览 XP').click();
  await dialog(p).getByRole('alert').getByText(/明确选择自定义行动/).waitFor();
  await dialog(p).locator('[name=taskId]').selectOption('custom-action');
  await exact(p,'确认结算').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.equal((await state(p)).logs[0].name,'整理沟通样本');
  const t=(await state(p)).tasks.find(t=>t.name==='整理沟通样本');
  await start();
  await dialog(p).locator('[name=taskId]').selectOption(t.id);
  await exact(p,'预览 XP').click();
  await dialog(p).getByRole('alert').getByText(/已结算/).waitFor();
  assert.equal((await state(p)).logs.length,1);
});
await run('E33 时间规则前台到点、刷新及比较旧周期',async c=>{
  const p=await c.newPage();
  await p.clock.install({time:new Date('2026-12-02T00:58:40Z')});
  await p.goto(origin+'#settings');
  await action(p,'automation-rule','').click();
  await dialog(p).locator('[name=name]').fill('九点整理思路');
  await dialog(p).locator('[name=clock]').fill('09:00');
  await dialog(p).locator('[name=message]').fill('选一项今天愿意做的事。');
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  await p.getByRole('link',{name:'任务大厅'}).click();
  await p.locator('.recommendation-panel').waitFor();
  assert.equal(await p.locator('.recommendation').filter({hasText:'九点整理思路'}).count(),0);
  await p.clock.fastForward(100000);
  const visible=p.locator('.recommendation').filter({hasText:'九点整理思路'});
  await visible.waitFor();
  await p.reload();
  await visible.waitFor();
  assert.equal(await visible.count(),1);
  assert.equal((await state(p)).logs.length,0);
});
await run('E34 模板自定义周期、完成阈值和批量递减',async c=>{
  const p=await open(c,'quests');
  await action(p,'task','s0').click();
  const f=dialog(p);
  await f.locator('details summary').click();
  await f.locator('[name=cycle]').selectOption('custom');
  await f.locator('[name=every]').fill('3');
  await f.locator('[name=quantity]').fill('2');
  await f.locator('[name=cap]').fill('3');
  await f.locator('[name=decay]').fill('50');
  await f.locator('[name=condition]').fill('核对 JD 范围');
  await save(p);
  await f.waitFor({state:'hidden'});
  const recommendation=p.locator('.recommendation').filter({hasText:'自定义间隔任务'}).first();
  await recommendation.locator('[data-action=suggest-record]').click();
  assert.match(await f.locator('#estimate').innerText(),/15 XP/);
  await exact(p,'确认结算').click();
  await f.getByRole('alert').getByText(/确认.*完成条件/).waitFor();
  await f.locator('[name=confirmed]').check();
  await exact(p,'确认结算').click();
  await f.waitFor({state:'hidden'});
  const s=await state(p);
  assert.equal(s.logs[0].xp,15);
  assert.equal(s.logs[0].meta.rewarded,2);
  assert.equal(await recommendation.count(),0);
});
await run('E35 真实面试邀请触发单条建议，可修改和跳过',async c=>{
  const p=await open(c,'growth');
  await action(p,'result','').click();
  await dialog(p).locator('[name=kind]').selectOption('interview_invite');
  await dialog(p).locator('[name=text]').fill('业务面试邀请');
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  await p.getByRole('link',{name:'任务大厅'}).click();
  const row=p.locator('.recommendation').filter({hasText:'收到面试邀请后准备面试'});
  await row.waitFor();
  assert.equal(await row.count(),1);
  await row.locator('[data-action=suggest-replace]').click();
  await dialog(p).locator('[name=taskId]').selectOption('s6');
  await dialog(p).locator('[name=message]').fill('先核对项目案例。');
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  assert.match(await row.innerText(),/先核对项目案例/);
  await row.locator('[data-action=suggest-skip]').click();
  await row.waitFor({state:'hidden'});
  await p.reload();
  assert.equal(await row.count(),0);
  assert.equal((await state(p)).logs.length,0);
});
await run('E36 两标签同时确认同一建议仅有一个成功',async c=>{
  const [a,b]=await Promise.all([open(c,'quests'),open(c,'quests')]);
  const target=p=>p.locator('.recommendation').filter({hasText:'定向投递一个高匹配岗位'}).locator('[data-action=suggest-record]');
  await Promise.all([target(a).click(),target(b).click()]);
  await Promise.all([exact(a,'确认结算').click(),exact(b,'确认结算').click()]);
  await wait(a,key=>JSON.parse(localStorage.getItem(key))?.logs.length===1,key);
  await Promise.all([wait(a,()=>!document.querySelector('dialog').open||!!document.querySelector('.form-error')?.textContent),wait(b,()=>!document.querySelector('dialog').open||!!document.querySelector('.form-error')?.textContent)]);
  assert.equal((await state(a)).logs.length,1);
  assert.equal((await dialog(a).count())+(await dialog(b).count()),1);
});
await run('E37 人生目标、章节归属与 V3 自动化数据恢复',async c=>{
  const p=await open(c,'settings');
  await action(p,'life-goal','').click();
  await dialog(p).locator('[name=name]').fill('扩大职业选择权');
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  const id=(await state(p)).workflow.goals[0].id;
  await p.getByRole('link',{name:'人生章节'}).click();
  await action(p,'chapter','c1').click();
  await dialog(p).locator('[name=parentId]').selectOption(id);
  await save(p);
  await dialog(p).waitFor({state:'hidden'});
  assert.match(await p.locator('.chapter').first().innerText(),/扩大职业选择权/);
  await p.getByRole('link',{name:'规则与存档'}).click();
  const backup=(await download(p)).text, original=JSON.parse(backup);
  await upload(p,backup);
  await exact(p,'确认覆盖').click();
  await dialog(p).waitFor({state:'hidden'});
  assert.deepEqual({...await state(p),rev:original.rev},original);
});
await run('E38 同源 V1.1 存档自动迁移并保留原键',async c=>{
  const previous=JSON.parse(await readFile(new URL('./fixtures/mvp-1.1-save.json',import.meta.url),'utf8'));
  const p=await open(c,'quests');
  await p.evaluate(s=>localStorage.setItem('life-rpg-freedom-v2',JSON.stringify(s)),previous);
  await p.reload();
  await settle(p,'s0');
  const upgraded=await state(p);
  assert.equal(upgraded.version,3);
  assert.deepEqual(upgraded.logs.slice(0,-1),previous.logs);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('life-rpg-freedom-v2'))),previous);
});

await run('E39 批量预览后另一标签抢占 XP，拒绝沿用过期总额',async c=>{
  const [a,b]=await Promise.all([open(c,'quests'),open(c,'quests')]);
  await action(a,'quick').click();
  await dialog(a).locator('[name=quickText]').fill('投递 3 次');
  await exact(a,'生成待确认清单').click();
  await a.locator('#quick-summary').getByText(/合计 10 XP/).waitFor();
  await settle(b,'s0');
  await exact(a,'确认结算').click();
  await a.locator('#quick-summary').getByText(/合计 0 XP/).waitFor();
  assert.equal((await state(a)).logs.length,1);
  await exact(a,'确认结算').click();
  await dialog(a).waitFor({state:'hidden'});
  assert.deepEqual((await state(a)).logs.map(l=>l.xp),[10,0]);
});

await run('E40 关闭数天后重开，只刷新当前周期，无待补流水',async c=>{
  const first=await c.newPage();
  await first.clock.install({time:new Date('2026-12-02T02:11:00Z')});
  await first.goto(origin+'#quests');
  await action(first,'task','s0').click();
  await dialog(first).locator('details summary').click();
  await dialog(first).locator('[name=cycle]').selectOption('daily');
  await save(first);
  await dialog(first).waitFor({state:'hidden'});
  const periodic=p=>p.locator('.recommendation').filter({hasText:'每日任务'});
  await periodic(first).locator('[data-action=suggest-skip]').click();
  await periodic(first).waitFor({state:'hidden'});
  await first.close();
  const next=await c.newPage();
  await next.clock.install({time:new Date('2026-12-06T02:11:00Z')});
  await next.goto(origin+'#quests');
  await periodic(next).waitFor();
  assert.equal(await periodic(next).count(),1);
  assert.match(await periodic(next).innerText(),/12-06/);
  assert.equal((await state(next)).logs.length,0);
});

await browser.close();
server.close();
console.log('Result: '+(count-failures)+' passed / '+failures+' failed / '+count+' executed');
process.exitCode=failures?1:0;

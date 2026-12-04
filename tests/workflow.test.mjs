import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './load-engine.mjs';

class TestDate extends Date {
  constructor(...args) { super(...(args.length?args:[2026,11,10,12])); }
}
const {fresh,validate,template,period,editWork,activeSuggestions,decideSuggestion,buildAction,parseRuleDraft,settleBatch,actionReport,chapterProgress}=loadEngine(
  ['fresh','validate','template','period','editWork','activeSuggestions','decideSuggestion','buildAction',
    'parseRuleDraft','settleBatch','actionReport','chapterProgress'], {Date:TestDate}
);
const d='2026-12-02', start='2026-11-25';
const make=()=>({...fresh(),start});
const done={outcome:'done',note:'',next:''};

test('daily, Monday-based weekly and custom intervals use civil dates',()=>{
  assert.equal(period(d,start,'daily'),d);
  assert.equal(period(d,start,'weekly'),'2026-11-30');
  assert.equal(period(d,start,'custom',3),'2026-12-01');
  assert.equal(period('2026-11-24',start,'custom',3),null);
});
test('mode budgets, custom links and chapter changes preserve stored XP',()=>{
  const s=make();
  const sizes=['轻量','标准','冲刺'].map(mode=>{s.modes[d]=mode; return activeSuggestions(s,d).length;});
  assert.equal(sizes.join(','),'1,3,5');
  buildAction(s,'s0',done,d);
  s.activeChapter='c2';
  assert.ok(activeSuggestions(s,d).some(c=>c.taskId==='s14'));
  assert.ok(activeSuggestions(s,d).every(c=>c.taskId!=='s0'));
  assert.equal(s.logs[0].xp,10);
});
test('period suggestions are idempotent and a completed weekly instance does not make debt',()=>{
  const s=make(), t=s.tasks[0];
  t.config={...template(s,t),cycle:'weekly',start};
  const candidate=activeSuggestions(s,d).find(c=>c.taskId==='s0');
  assert.equal(activeSuggestions(s,d).filter(c=>c.taskId==='s0').length,1);
  assert.equal(activeSuggestions(s,'2026-12-04').find(c=>c.taskId==='s0').key,candidate.key);
  buildAction(s,'s0',{...done,instance:candidate.key},d);
  assert.ok(!activeSuggestions(s,'2026-12-04').some(c=>c.taskId==='s0'));
  assert.ok(activeSuggestions(s,'2026-12-07').some(c=>c.taskId==='s0'));
  assert.equal(s.logs.length,1);
});
test('pause, skip, replace and archived templates have real consequences without XP',()=>{
  const s=make(), t=s.tasks[0];
  t.config={...template(s,t),cycle:'weekly',start};
  const key=activeSuggestions(s,d).find(c=>c.taskId==='s0').key;
  decideSuggestion(s,key,'snooze','',d);
  assert.ok(!activeSuggestions(s,d).some(c=>c.taskId==='s0'));
  decideSuggestion(s,key,'accepted','s9','2026-12-03','自定义说明');
  assert.equal(activeSuggestions(s,'2026-12-03').find(c=>c.key===key).description,'自定义说明');
  assert.equal(activeSuggestions(s,'2026-12-03').find(c=>c.key===key).taskId,'s9');
  decideSuggestion(s,key,'skip','','2026-12-03');
  assert.ok(!activeSuggestions(s,'2026-12-04').some(c=>c.key===key));
  t.archived=true;
  assert.ok(!activeSuggestions(s,'2026-12-07').some(c=>c.taskId==='s0'));
  assert.equal(s.logs.length,0);
});
test('local time rule uses date and clock without accumulating old cycles',()=>{
  const s=make(), w=editWork(s);
  w.rules=[{...w.rules[0],trigger:'time',cycle:'daily',start:d,clock:'09:30'}];
  assert.equal(activeSuggestions(s,d,'09:29').filter(x=>x.key.includes('"time"')).length,0);
  assert.equal(activeSuggestions(s,d,'09:30').filter(x=>x.key.includes('"time"')).length,1);
  const rows=activeSuggestions(s,'2026-12-10','10:00').filter(x=>x.key.includes('"time"'));
  assert.equal(rows.length,1);
  assert.equal(rows[0].sourceDate,'2026-12-10');
});
test('typed interview result and action create proposals with stable provenance',()=>{
  const s=make();
  s.results.push({id:'r1',day:d,text:'收到面试邀请',kind:'interview_invite',chapterId:'c1',goalId:''});
  const first=activeSuggestions(s,d).find(x=>x.key.includes('r1'));
  assert.equal(first.taskId,'s2');
  assert.equal(activeSuggestions(s,d).find(x=>x.key.includes('r1')).key,first.key);
  const interview=buildAction(s,'s4',done,d);
  s.results.push({id:'r2',day:d,text:'完成面试',kind:'interview_done',chapterId:'c1',goalId:'',actionId:interview.id});
  assert.equal(activeSuggestions(s,d).filter(x=>x.description.includes('复盘')&&x.key.includes('"rule"')).length,1);
  assert.equal(chapterProgress(s,s.chapters[0]),0);
});
test('explicit no-feedback threshold uses quantity and excludes linked responses',()=>{
  const s=make();
  const log=buildAction(s,'s0',{...done,quantity:3,feedback:'pending'},d);
  const report=actionReport(s,d,7);
  assert.equal(report.pending,3);
  assert.equal(report.repeated[0].n,3);
  assert.ok(activeSuggestions(s,d).some(x=>x.key.includes('"strategy"')));
  s.results.push({id:'r',text:'有回复了',day:d,kind:'feedback',chapterId:'c1',goalId:'',actionId:log.id});
  assert.ok(!activeSuggestions(s,d).some(x=>x.key.includes('"strategy"')));
  assert.equal(actionReport(s,d,7).attributed,1);
  assert.equal(actionReport(s,d,7).pending,0);
});
test('condition, daily cap and decay use snapshots and distinguish completion from response',()=>{
  const s=make(), t=s.tasks[0];
  t.config={...template(s,t),cap:3,quantity:2,decay:50,condition:'核对 JD'};
  assert.throws(()=>buildAction(s,'s0',{...done,quantity:2},d),/确认/);
  assert.throws(()=>buildAction(s,'s0',{...done,confirmed:true,quantity:1},d),/数量/);
  const row=buildAction(s,'s0',{...done,confirmed:true,quantity:2,feedback:'received',note:'对方拒绝'},d);
  assert.equal(row.xp,15);
  assert.equal(row.meta.rewarded,2);
  assert.equal(buildAction(s,'s0',{...done,confirmed:true,quantity:2},d).xp,2);
  assert.equal(buildAction(s,'s0',{...done,confirmed:true,quantity:2},d).xp,0);
  t.config.decay=0;
  assert.equal(row.meta.rule.decay,50);
  assert.equal(row.xp,15);
  assert.doesNotThrow(()=>validate(s));
});
test('recognition is conservative and drafts retain explicit historical dates',()=>{
  const s=make();
  const rows=parseRuleDraft(s,'2026-11-30 投递 3 次\n做了一些别的事',d);
  assert.equal(rows[0].taskId,'s0');
  assert.equal(rows[0].quantity,3);
  assert.equal(rows[0].date,'2026-11-30');
  assert.equal(rows[1].taskId,'');
  assert.equal(rows[1].name,'做了一些别的事');
  assert.equal(s.logs.length,0);
  assert.throws(()=>parseRuleDraft(s,'2026-12-03 投递 2 次',d),/日期/);
  assert.throws(()=>parseRuleDraft(s,'{"schema":"life-rpg/actions@1","rows":[{"secret":"x"}]}',d),/字段/);
});
test('batch commits all rows or none, and keyed imports cannot replay',()=>{
  const s=make();
  const rows=parseRuleDraft(s,'投递 3 次\n无法可靠判断',d);
  assert.throws(()=>settleBatch(s,rows),/第 2 行/);
  assert.equal(s.logs.length,0);
  const items=settleBatch(s,[{...rows[0],importId:'import-1'},{...rows[0],quantity:1,importId:'import-2'}]);
  assert.equal(items.map(x=>x.xp).join(','),'10,0');
  assert.throws(()=>settleBatch(s,[{...rows[0],importId:'import-1'}]),/已结算/);
  assert.equal(s.logs.length,2);
});
test('life goal associations do not grant chapter completion; real evidence does',()=>{
  const s=make();
  editWork(s).goals.push({id:'lg',name:'职业选择'});
  s.chapters[0].parentId='lg';
  const entry=buildAction(s,'s0',done,d);
  assert.equal(entry.meta.goalId,'g2');
  assert.equal(chapterProgress(s,s.chapters[0]),0);
  s.results.push({id:'proof',day:d,text:'匹配目标的录用',chapterId:'c1',goalId:'g2',actionId:entry.id});
  assert.equal(chapterProgress(s,s.chapters[0]),1);
  assert.doesNotThrow(()=>validate(s));
});
test('invalid imported automation is rejected before deriving suggestions',()=>{
  const s=make();
  editWork(s).rules[0].clock='25:12';
  assert.throws(()=>validate(s),/自动化/);
  const t=make();
  const row=buildAction(t,'s0',done,d);
  row.meta.rewarded=99;
  assert.throws(()=>validate(t),/结算/);
});

test('confirmed event chains cannot run the same rule recursively',()=>{
  const s=make(), w=editWork(s);
  w.rules=[
    {...w.rules[0],id:'AB',trigger:'event',event:'action',sourceTask:'s0',taskId:'s1'},
    {...w.rules[0],id:'BA',trigger:'event',event:'action',sourceTask:'s1',taskId:'s0'},
  ];
  buildAction(s,'s0',done,d);
  const ab=activeSuggestions(s,d).find(c=>c.key.includes('"AB"'));
  buildAction(s,'s1',{...done,instance:ab.key},d);
  const ba=activeSuggestions(s,d).find(c=>c.key.includes('"BA"'));
  buildAction(s,'s0',{...done,instance:ba.key},d);
  assert.ok(!activeSuggestions(s,d).some(c=>c.key.includes('"AB"')));
});

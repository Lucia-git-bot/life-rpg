import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './load-engine.mjs';

const {fresh,validate,addAction,progress,reward,total,chapterProgress,ACHIEVEMENTS}=loadEngine(
  ['fresh','validate','addAction','progress','reward','total','chapterProgress','ACHIEVEMENTS']
);

const date='2026-12-02';
const done={outcome:'done',note:'',next:''};
const failure={outcome:'failed',note:'对方未回复，但发现岗位方向不一致',next:'筛选更贴合案例的岗位'};

test('new game has seven attributes, one active chapter and the original XP table',()=>{
  const s=validate(fresh());
  assert.equal(s.tasks.length,15);
  assert.equal(new Set(s.tasks.map(t=>t.attr)).size,7);
  assert.equal(s.activeChapter,'c1');
  assert.equal(s.chapters[0].title,'重建现金流与职业选择权');
  assert.equal(s.rules.targets.join(','),'10,30,80');
});

test('repeated actions still record without XP and reward resets by day and task',()=>{
  const s=fresh();
  assert.equal(addAction(s,'s0',done,date).xp,10);
  assert.equal(addAction(s,'s0',done,date).xp,0);
  assert.equal(addAction(s,'s1',done,date).xp,10);
  assert.equal(addAction(s,'s0',done,'2026-12-03').xp,10);
  assert.equal(s.logs.length,4);
});

test('effective failure requires a feedback note and adjustment, then uses the same cap',()=>{
  const s=fresh();
  assert.throws(()=>addAction(s,'s2',{...failure,next:' '},date),/调整/);
  assert.equal(s.logs.length,0);
  assert.equal(addAction(s,'s2',failure,date).xp,10);
  assert.equal(addAction(s,'s2',done,date).xp,0);
  assert.equal(ACHIEVEMENTS[2][3](s),true);
});

test('zero XP failures do not consume the daily allowance',()=>{
  const s=fresh();
  s.rules.failure=0;
  assert.equal(addAction(s,'s0',failure,date).xp,0);
  assert.equal(addAction(s,'s0',done,date).xp,10);
});

test('editing tasks and rules preserves historical XP; undo recomputes independently',()=>{
  const s=fresh();
  const log=addAction(s,'s4',done,date);
  s.tasks[4].xp=100;
  s.tasks[4].attr=2;
  s.rules.level=25;
  assert.equal(log.attr,1);
  assert.equal(total(s.logs),50);
  assert.equal(progress(total(s.logs),s.rules.level).level,3);
  s.logs=s.logs.filter(l=>l.id!==log.id);
  assert.equal(progress(total(s.logs),s.rules.level).level,1);
});

test('an archived task refuses additional actions',()=>{
  const s=fresh();
  s.tasks[0].archived=true;
  assert.throws(()=>addAction(s,'s0',done,date),/移出/);
});

test('only linked results complete chapter goals and removing evidence reverses progress',()=>{
  const s=fresh();
  const c=s.chapters[0];
  addAction(s,'s4',done,date);
  s.results.push({id:'ind',day:date,text:'普通成果',chapterId:c.id,goalId:''});
  assert.equal(chapterProgress(s,c),0);
  for(const g of c.goals) s.results.push({id:g.id,day:date,text:'已验证',chapterId:c.id,goalId:g.id});
  assert.equal(chapterProgress(s,c),2);
  assert.equal(ACHIEVEMENTS[6][3](s),true);
  s.results.pop();
  assert.equal(chapterProgress(s,c),1);
  assert.equal(total(s.logs),50);
});

test('JSON backup round-trips and rejects malformed contents before state changes',()=>{
  const s=fresh();
  addAction(s,'s0',done,date);
  const saved=JSON.stringify(s);
  assert.equal(JSON.stringify(validate(JSON.parse(saved))),saved);
  assert.throws(()=>validate({...s,version:999}),/版本/);
  assert.throws(()=>validate({...s,logs:[s.logs[0],s.logs[0]]}),/格式/);
  assert.throws(()=>validate({...s,logs:[{...s.logs[0],day:'2026-02-30'}]}),/格式/);
  assert.equal(total(s.logs),10);
});

test('v1 backups preserve old tasks, XP, modes, reviews, and real-world results',()=>{
  const task={id:'old',name:'旧任务',type:'side',attr:3,xp:20};
  const v1={
    version:1,start:date,tasks:[task],modes:{[date]:'冲刺'},
    logs:[{...task,id:'event',taskId:'old',day:date,time:1796227200000}],
    results:[{id:'r',day:date,text:'旧成果'}],reviews:{[date]:{autonomy:'4',resistance:'2',text:'复盘'}},
  };
  const s=validate(v1);
  assert.equal(s.version,3);
  assert.equal(s.tasks[0].name,'旧任务');
  assert.equal(s.modes[date],'冲刺');
  assert.equal(s.reviews[date].text,'复盘');
  assert.equal(s.results[0].text,'旧成果');
  assert.equal(total(s.logs),20);
  assert.equal(reward(s,s.tasks[0],'done',date),0);
});

test('malformed rule ranges and invalid chapter evidence are rejected',()=>{
  const s=fresh();
  assert.throws(()=>validate({...s,rules:{...s.rules,standardMax:15}}));
  assert.throws(()=>validate({...s,results:[{id:'r',day:date,text:'成果',chapterId:'c1',goalId:'missing'}]}));
});

test('cap applies only to positive awards, uses integer failure XP, and frees a slot on undo',()=>{
  const s=fresh();
  s.rules.cap=2;
  s.rules.failure=33;
  s.tasks[0].xp=99;
  const first=addAction(s,'s0',failure,date);
  assert.equal(first.xp,32);
  assert.equal(addAction(s,'s0',done,date).xp,99);
  const unscored=addAction(s,'s0',done,date);
  assert.equal(unscored.xp,0);
  s.logs=s.logs.filter(log=>log.id!==first.id);
  assert.equal(addAction(s,'s0',done,date).xp,99);
  assert.equal(unscored.xp,0);
  assert.doesNotThrow(()=>validate(s));
});

test('level and progress are consistent below, at and above a threshold',()=>{
  for (const [xp,step,level,current,remaining] of [
    [0,100,1,0,100], [99,100,1,99,1], [100,100,2,0,100],
    [101,100,2,1,99], [100,10,11,0,10], [4999,5000,1,4999,1],
  ]) {
    const value=progress(xp,step);
    assert.equal(value.level,level);
    assert.equal(value.current,current);
    assert.equal(value.remaining,remaining);
    assert.equal(value.percent,100*current/step);
  }
});

test('lowering the daily cap preserves historical rewards and only affects later settlement',()=>{
  const s=fresh();
  s.rules.cap=10;
  for (let i=0;i<10;i++) assert.equal(addAction(s,'s0',done,date).xp,10);
  s.rules.cap=1;
  assert.equal(total(s.logs),100);
  assert.doesNotThrow(()=>validate(JSON.parse(JSON.stringify(s))));
  assert.equal(addAction(s,'s0',done,date).xp,0);
});

test('malformed stored values are rejected across nested entities and old versions',()=>{
  const s=fresh();
  const log=addAction(s,'s0',done,date);
  const mutations=[
    null, [], {}, {version:1}, {...s,rev:Number.MAX_SAFE_INTEGER},
    {...s,chaps:[],chapters:[]}, {...s,activeChapter:'missing'},
    {...s,logs:[{...log,time:-1}]}, {...s,logs:[{...log,xp:100.1}]},
    {...s,logs:[{...log,attr:7}]}, {...s,logs:[{...log,outcome:'failed'}]},
    {...s,modes:{[date]:'unknown'}}, {...s,reviews:{[date]:{text:'',autonomy:'0',resistance:'1'}}},
  ];
  for (const mutation of mutations) assert.throws(()=>validate(mutation));
  assert.equal(s.logs.length,1);
});

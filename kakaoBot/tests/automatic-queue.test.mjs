import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import os from 'node:os';import path from 'node:path';
import {AutomaticQueue,quietHours,automaticDue} from '../src/automatic-queue.mjs';
import {Inbox,deliverOne} from '../src/mac-bridge.mjs';
const room='18497328562223036';
const at=s=>Date.parse(`2026-10-22T${s}+09:00`);
const enqueue=(q,id,text=id)=>q.enqueue({id,roomId:room,kind:'welcome',text});
test('quiet window is exactly Korean midnight to 08:00, independent of host timezone',()=>{
 assert.equal(quietHours(at('00:00:00')),true);assert.equal(quietHours(at('07:59:59')),true);
 assert.equal(quietHours(at('08:00:00')),false);assert.equal(quietHours(at('23:59:59')),false);
 assert.equal(automaticDue(at('02:00:00')),at('08:00:00'));assert.equal(automaticDue(at('08:01:00')),at('08:01:00'));
});
test('night messages survive restart, dedupe and aggregate at 08:00 with no replay',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'automatic-'));const file=path.join(dir,'queue.sqlite');let time=at('01:00:00'),q=new AutomaticQueue(file,{now:()=>time});
 try{
  enqueue(q,'join1','첫 번째 환영');enqueue(q,'join1');enqueue(q,'join2','두 번째 환영');
  assert.equal(await q.flush({rooms:[room],send:async()=>assert.fail('night send')}),false);
  assert.equal(statSync(file).mode&0o777,0o600);q.close();q=new AutomaticQueue(file,{now:()=>time});
  time=at('08:00:00');let sends=0;
  assert.equal(await q.flush({rooms:[room],send:async(e,text)=>{sends++;assert.equal(e.kind,'automatic');assert.match(text,/밤사이 새로 오신 이웃님들/);assert.match(text,/첫 번째/);assert.doesNotMatch(text,/두 번째/);}}),true);
  assert.equal(sends,1);assert.equal(await q.flush({rooms:[room],send:async()=>assert.fail('duplicate')}),false);
  assert.equal(q.db.prepare("SELECT COUNT(*) AS n FROM automatic_outbox WHERE body<>''").get().n,0);
 }finally{q.close();rmSync(dir,{recursive:true,force:true});}
});
test('ambiguous send stays uncertain and room removal blocks queued content',async()=>{
 let time=at('01:00:00');const q=new AutomaticQueue(':memory:',{now:()=>time});
 try{
  enqueue(q,'a');time=at('08:00:00');await assert.rejects(q.flush({rooms:[room],send:async()=>{throw Error('send-uncertain');}}),/send-uncertain/);
  assert.equal(await q.flush({rooms:[room],send:async()=>assert.fail('retry')}),false);
  assert.equal(q.counts()[0].status,'uncertain');enqueue(q,'b');
  await q.flush({rooms:[],send:async()=>assert.fail('off-room')});assert.equal(q.db.prepare("SELECT status FROM automatic_outbox WHERE status='blocked'").get().status,'blocked');
 }finally{q.close();}
});
test('a rate-limit wait crossing midnight defers the message without claiming it',async()=>{
 let time=at('23:59:59');const q=new AutomaticQueue(':memory:',{now:()=>time});
 try{enqueue(q,'a');assert.equal(await q.flush({rooms:[room],beforeSend:async()=>{time+=1000;},send:async()=>assert.fail('crossed midnight')}),false);assert.equal(q.counts()[0].status,'pending');}finally{q.close();}
});
test('manual replies still send at night while welcomes enter the durable queue',async()=>{
 const inbox=new Inbox(':memory:');const q=new AutomaticQueue(':memory:',{now:()=>at('01:00:00')});let sends=0;
 const source={rooms:[room],selfId:'1'};
 try{
  const join={id:'100',roomId:room,senderId:'0',messageType:0,text:'join'};
  inbox.accept(room,[join]);await deliverOne({inbox,source,automaticQueue:q,welcome:{process:async()=>({reply:'새 이웃 환영해요',batchIds:[`${room}:100`]})},send:async()=>assert.fail('night welcome')});
  assert.equal(q.counts()[0].count,1);
  inbox.accept(room,[{id:'101',roomId:room,senderId:'2',messageType:1,text:'@뽀롱봇 오늘일정'}]);
  await deliverOne({inbox,source,automaticQueue:q,processEvent:async()=>({reply:'요청하신 일정입니다.'}),send:async()=>{sends++;}});
  assert.equal(sends,1);assert.equal(q.counts()[0].status,'pending');
 }finally{inbox.close();q.close();}
});


test('ten separate night join batches become one morning AI greeting with deduplicated members',async()=>{
 let time=at('01:00:00');const q=new AutomaticQueue(':memory:',{now:()=>time});
 try{
  for(let i=1;i<=10;i++)q.enqueue({id:`join-${i}`,roomId:room,kind:'welcome',text:`개별환영-${i}`,members:[{id:String(i),name:`이웃${i}`}]});
  q.enqueue({id:'reentry',roomId:room,kind:'welcome',text:'중복입장',members:[{id:'1',name:'이웃1'}]});
  assert.equal(await q.flush({rooms:[room],renderWelcome:async()=>assert.fail('night inference'),send:async()=>assert.fail('night send')}),false);
  time=at('08:00:00');let renders=0,sends=0;
  await q.flush({rooms:[room],renderWelcome:async members=>{renders++;assert.equal(members.length,10);return '새로 오신 열 분 모두 환영해요!';},send:async(_e,text)=>{sends++;assert.match(text,/열 분/);assert.doesNotMatch(text,/개별환영/);}});
  assert.equal(renders,1);assert.equal(sends,1);assert.equal(q.counts()[0].count,11);assert.equal(q.counts()[0].status,'done');
 }finally{q.close();}
});

test('restart keeps only welcome backlog and never sends old schedule/automatic messages',async()=>{
 let time=at('01:00:00');const q=new AutomaticQueue(':memory:',{now:()=>time});
 try{
  enqueue(q,'welcome');for(const kind of ['schedule','automatic'])q.enqueue({id:kind,roomId:room,kind,text:'과거 자동 소식'});
  assert.equal(q.discardOnRestart(),2);time=at('08:00:00');let sends=0;
  await q.flush({rooms:[room],send:async(_e,text)=>{sends++;assert.doesNotMatch(text,/과거 자동 소식/);}});
  assert.equal(sends,1);assert.equal(q.db.prepare("SELECT COUNT(*) n FROM automatic_outbox WHERE status='skipped-restart'").get().n,2);
 }finally{q.close();}
});

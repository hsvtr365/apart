import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';import os from 'node:os';
import {parseJoin,createWelcome,cleanNickname} from '../src/welcome.mjs';
import {Inbox,deliverOne} from '../src/mac-bridge.mjs';
import {openStore} from '../src/store.mjs';
import {KakaoSource} from '../src/mac-source.mjs';
import {createAI} from '../src/ai.mjs';
const room='18497328562223036',self='162909104',member='6101118734436341752';
const initial=1_800_000_000_000;
const raw=(id='101',names=[{userId:member,nickName:'새 이웃'}],extra={})=>({id,roomId:room,senderId:'0',messageType:0,
 text:JSON.stringify({feedType:4,members:names}),receivedAt:initial-6000,occurredAt:initial-6000,...extra});
function setup(overrides={}){
 const dir=mkdtempSync(path.join(os.tmpdir(),'welcome-test-'));let store=openStore(dir),now=initial;
 const calls=[],sent=[];const env={ALLOWED_ROOM_IDS:room,WELCOME_ROOM_IDS:room,BOT_SENDER_ID:self,BOT_NAME:'뽀롱봇',WELCOME_ENABLED:'true',...overrides};
 const ai={welcome:async data=>{calls.push(data);return `${data.names.join(', ')}님, 반가워요! 함께 생활 소식을 나눠요. 인사 ${calls.length}`;}};
 let welcome=createWelcome({env,ai,store,startupCursors:new Map([[room,'100']]),now:()=>now});
 const inbox=new Inbox(':memory:');const source={rooms:[room],selfId:self};
 const deliver=()=>deliverOne({inbox,source,welcome,processEvent:async()=>({ignored:true}),send:async(e,reply)=>sent.push({e,reply})});
 return {dir,env,ai,calls,sent,inbox,deliver,source,get welcome(){return welcome},get now(){return now},advance:ms=>{now+=ms},
 restart:()=>{welcome.close();store.close();store=openStore(dir);welcome=createWelcome({env,ai,store,startupCursors:new Map([[room,'102']]),now:()=>now});},
 close:()=>{welcome.close();inbox.close();store.close();rmSync(dir,{recursive:true,force:true})}};
}
test('join parser preserves Int64 member IDs and rejects ordinary text, other rooms, leave feeds and invalid names',()=>{
 const e=raw('101',[],{text:`{"feedType":4,"members":[{"userId":${member},"nickName":"새 이웃"}]}`});
 assert.equal(parseJoin(e,{rooms:[room],selfId:self}).members[0].id,member);
 for(const change of [{messageType:1},{roomId:'123'},{text:'새 이웃님이 들어왔습니다.'},
  {text:JSON.stringify({feedType:2,member:{userId:member,nickName:'이웃'}})},
  {text:JSON.stringify({feedType:1,members:[{userId:member,nickName:'이웃'}]})},
  {text:JSON.stringify({feedType:4,members:[{userId:member,nickName:''}]})},
  {text:JSON.stringify({feedType:4,members:[{userId:self,nickName:'내 계정'}]})}])assert.equal(parseJoin({...e,...change},{rooms:[room],selfId:self}),null);
 assert.equal(cleanNickname('이웃\n\u202E https://evil.invalid @뽀롱봇'),'이웃');
});
test('system poll accepts zero actor and supplies real sent timestamp without weakening normal IDs',async()=>{
 const s=new KakaoSource('/unused',[room],self);let sql;
 s.query=async value=>{sql=value;return [['101',room,'0',0,raw().text,String(initial/1000)]]};
 const [e]=await s.poll(room,'100');assert.equal(e.senderId,'0');assert.equal(e.occurredAt,initial);assert.match(sql,/chatId=18497328562223036/);
});
test('multiple joins in one poll are welcomed once, bypass command tags and never duplicate',async()=>{
 const t=setup();try{
  t.inbox.accept(room,[raw(),raw('102',[{userId:'123',nickName:'두번째 이웃'}])]);
  await t.deliver();assert.equal(t.calls.length,1);assert.deepEqual(t.calls[0].names,['새 이웃','두번째 이웃']);assert.equal(t.sent.length,1);
  assert.deepEqual(t.inbox.counts().map(x=>({...x})),[{status:'done',count:2}]);
  t.inbox.accept(room,[raw()]);assert.equal(await t.deliver(),false);assert.equal(t.sent.length,1);
 }finally{t.close()}
});
test('startup history, stale joins, disabled mode and unsupported room never call welcome AI',async()=>{
 for(const [env,e] of [[{},raw('99')],[{},raw('101',undefined,{occurredAt:initial-300000})],
  [{WELCOME_ENABLED:'false'},raw()],[{},raw('101',undefined,{roomId:'123'})]]){
  const t=setup(env);try{t.inbox.accept(e.roomId,[e]);await t.deliver();assert.equal(t.calls.length,0);assert.equal(t.sent.length,0);}finally{t.close()}
 }
});
test('five-second batching waits without sending then handles the new event',async()=>{
 const t=setup();try{
  t.inbox.accept(room,[raw('101',undefined,{receivedAt:initial,occurredAt:initial})]);
  assert.equal(await t.deliver(),false);assert.equal(t.calls.length,0);t.advance(5000);await t.deliver();assert.equal(t.sent.length,1);
 }finally{t.close()}
});
test('member re-entry cooldown and start watermark survive restart',async()=>{
 const t=setup();try{
  t.inbox.accept(room,[raw()]);await t.deliver();t.restart();t.advance(40000);
  t.inbox.accept(room,[raw('103',undefined,{receivedAt:t.now-6000,occurredAt:t.now-6000})]);await t.deliver();assert.equal(t.calls.length,1);
  t.advance(86400000);
  t.inbox.accept(room,[raw('104',undefined,{receivedAt:t.now-6000,occurredAt:t.now-6000})]);await t.deliver();assert.equal(t.calls.length,2);
 }finally{t.close()}
});
test('AI failure sends nothing; uncertain UI send is never automatically retried',async()=>{
 const t=setup();try{
  t.ai.welcome=async()=>{throw new Error('unavailable')};t.inbox.accept(room,[raw()]);await assert.rejects(t.deliver());assert.equal(t.sent.length,0);
  t.ai.welcome=async()=> '이웃님 반갑습니다!';let attempts=0;
  await assert.rejects(deliverOne({inbox:t.inbox,source:t.source,welcome:t.welcome,processEvent:()=>assert.fail(),send:async()=>{attempts++;throw new Error('send-uncertain')}}));
  assert.equal(await t.deliver(),false);assert.equal(attempts,1);
  assert.equal(t.inbox.db.prepare('SELECT payload FROM inbox').get().payload,'{}');
 }finally{t.close()}
});
test('room atmosphere uses only coarse themes and excludes private conversations and prior nicknames',async()=>{
 const t=setup();try{
  t.welcome.observe({id:'101',roomId:room,senderId:'123',messageType:1,text:'단수 공고 확인. 비공개개인내용'});
  t.welcome.observe({id:'102',roomId:'123',senderId:'123',messageType:1,text:'먹거리'});
  t.inbox.accept(room,[raw('103')]);await t.deliver();assert.deepEqual(t.calls[0].topics,['공고와 생활 안내']);assert.doesNotMatch(JSON.stringify(t.calls),/비공개개인내용/);
  t.advance(40000);t.inbox.accept(room,[raw('104',[{userId:'124',nickName:'새 친구'}],{receivedAt:t.now-6000,occurredAt:t.now-6000})]);await t.deliver();
  assert.doesNotMatch(JSON.stringify(t.calls[1].recentGreetings),/새 이웃/);
 }finally{t.close()}
});
test('welcome uses Gemma with varied sampling and passes nicknames as data',async()=>{
 let payload;const ai=createAI({}, {request:async(url,init)=>{payload=JSON.parse(init.body);return {message:{content:'반갑습니다!'}}}});
 await ai.welcome({names:['새 이웃'],topics:[],recentGreetings:[]});assert.equal(payload.options.temperature,0.8);assert.match(payload.messages[1].content,/새 이웃/);
});

test('night join batches retain all members without room cooldown dropping them or generating individual AI greetings',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'welcome-night-')),store=openStore(dir);
 let time=Date.parse('2026-10-22T01:00:00+09:00');let calls=0;
 const welcome=createWelcome({env:{ALLOWED_ROOM_IDS:room,BOT_SENDER_ID:self,WELCOME_ENABLED:'true'},ai:{welcome:async()=>{calls++;return '개별 인사';}},store,startupCursors:new Map([[room,'100']]),now:()=>time});
 try{
  const members=[];
  for(let i=0;i<10;i++){
   const row=raw(String(101+i),[{userId:String(1000+i),nickName:`이웃${i}`}],{receivedAt:time-6000,occurredAt:time-6000});
   const result=await welcome.process(row,[row]);assert.ok(result.reply);members.push(...result.members);time+=10000;
  }
  assert.equal(calls,0);assert.equal(new Set(members.map(m=>m.id)).size,10);
 }finally{welcome.close();store.close();rmSync(dir,{recursive:true,force:true});}
});

import test from 'node:test';import assert from 'node:assert/strict';
import {createDailyNews} from '../src/daily-news.mjs';import {AutomaticQueue} from '../src/automatic-queue.mjs';
import {directSearch} from '../src/direct-search.mjs';
const room='18497328562223036';const at=s=>Date.parse(s+'+09:00');
test('today news commands are whole matches mapped to today schedule',()=>{
 for(const s of ['오늘 소식','오늘 소식 알려줘','오늘의 소식 알려주세요','오늘소식알려줘!'])assert.deepEqual(directSearch(s,'2026-10-22'),{query:'',category:null,date:'2026-10-22',noticeScope:'SHORT'});
 for(const s of ['오늘 소식 등록해줘','오늘 소식 알려줘라는 말','오늘 소식 말고 내일'])assert.equal(directSearch(s,'2026-10-22'),null);
});
test('09:00 daily news is queued once per room/day, persists, and next day runs again',async()=>{
 let time=at('2026-10-22T08:59:59');const q=new AutomaticQueue(':memory:',{now:()=>time});let builds=0,sends=0;
 const env={DAILY_NEWS_ENABLED:'true',ALLOWED_ROOM_IDS:room};
 const create=()=>createDailyNews({env,queue:q,now:()=>time,build:async()=>{builds++;return{reply:'1. 요일장\n목요장'};}});
 try{
  let daily=create();assert.deepEqual(await daily.tick(),[]);time+=1000;
  await daily.tick();assert.equal(builds,1);await create().tick();assert.equal(builds,1);
  await q.flush({rooms:[room],send:async(_e,text)=>{sends++;assert.match(text,/2026-10-22 오늘의 소식/);assert.doesNotMatch(text,/밤사이/);}});
  await daily.tick();assert.equal(sends,1);assert.equal(builds,1);
  time=at('2026-10-23T09:00:00');await daily.tick();assert.equal(builds,2);
 }finally{q.close();}
});
test('outage retries after a minute, unallowed rooms never run, stale daily queues expire',async()=>{
 let time=at('2026-10-22T08:59:59'),calls=0;const q=new AutomaticQueue(':memory:',{now:()=>time});
 const env={DAILY_NEWS_ENABLED:'true',ALLOWED_ROOM_IDS:room,DAILY_NEWS_ROOM_IDS:`${room},123`};
 const daily=createDailyNews({env,queue:q,now:()=>time,build:async({roomId})=>{assert.equal(roomId,room);calls++;return calls===1?{code:'ai-unavailable'}:{reply:'공개 소식'};}});
 try{
  time=at('2026-10-22T09:00:00');await daily.tick();await daily.tick();assert.equal(calls,1);time+=60000;await daily.tick();assert.equal(calls,2);
  time=at('2026-10-23T08:00:00');await q.flush({rooms:[room],send:async()=>assert.fail('stale news')});assert.equal(q.counts()[0].status,'expired');
  assert.equal(q.db.prepare("SELECT body FROM automatic_outbox").get().body,'');
 }finally{q.close();}
});

test('starting after 09:00 does not broadcast missed news but next day still schedules normally',async()=>{
 let time=at('2026-10-22T14:00:00'),calls=0;const q=new AutomaticQueue(':memory:',{now:()=>time});
 const daily=createDailyNews({env:{DAILY_NEWS_ENABLED:'true',ALLOWED_ROOM_IDS:room},queue:q,now:()=>time,build:async()=>{calls++;return{reply:'소식'};}});
 try{await daily.tick();assert.equal(calls,0);time=at('2026-10-23T09:00:00');await daily.tick();assert.equal(calls,1);}finally{q.close();}
});

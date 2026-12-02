import { quietHours } from './automatic-queue.mjs';
import { claimsCurrentWeather } from './knowledge.mjs';
import { createHash } from 'node:crypto';
import { numericId } from './mac-source.mjs';
import { BotError } from './errors.mjs';
const key = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const MAX_AGE = 120_000, BATCH_WAIT = 5_000, MEMBER_COOLDOWN = 86_400_000, ROOM_COOLDOWN = 30_000;
export function cleanNickname(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/https?:\/\/\S+|@\S+/g, '').trim().slice(0, 40);
}
// Verified against historical type=0 rows in the allowlisted Mac test room.
// Ordinary text, leave/kick/invite feeds and unknown shapes are never joins.
export function parseJoin(raw, { rooms, selfId }) {
  if (!rooms.includes(raw?.roomId) || raw.messageType !== 0 || typeof raw.text !== 'string' || raw.text.length > 16_000) return null;
  try {
    numericId(raw.id); numericId(raw.roomId);
    const feed = JSON.parse(raw.text, (k,v,ctx) => k === 'userId' && typeof v === 'number' ? ctx.source : v);
    if (feed?.feedType !== 4 || feed.hidden === true || !Array.isArray(feed.members) || !feed.members.length || feed.members.length > 20) return null;
    const members = [], seen = new Set();
    for (const m of feed.members) {
      const id = numericId(m?.userId), name = cleanNickname(m?.nickName);
      if (!name || seen.has(id)) return null;
      seen.add(id);
      if (id !== selfId) members.push({ id, name });
    }
    return members.length ? { id: raw.id, roomId: raw.roomId, members, receivedAt: raw.receivedAt, occurredAt: raw.occurredAt } : null;
  } catch { return null; }
}
export function createWelcome({ env, ai, store, startupCursors = new Map(), now = Date.now }) {
  const rooms = (env.WELCOME_ROOM_IDS || env.ALLOWED_ROOM_IDS || '').split(',').filter(Boolean)
    .filter(id => (env.ALLOWED_ROOM_IDS || '').split(',').includes(id));
  const enabled = env.WELCOME_ENABLED === 'true';
  const context = new Map();
  let tail = Promise.resolve();
  function observe(e) {
    if (!enabled || !rooms.includes(e.roomId) || e.messageType !== 1 || e.senderId === env.BOT_SENDER_ID || typeof e.text !== 'string') return;
    const baseline = startupCursors.get(e.roomId);
    if (baseline === undefined || typeof e.id !== 'string' || !/^[1-9][0-9]*$/.test(e.id) || BigInt(e.id) <= BigInt(baseline)) return;
    // Keep coarse topic labels only; never send original room conversations to AI.
    const topic = /공고|단수|점검|회의|난방|공사/.test(e.text) ? '공고와 생활 안내'
      : /먹거리|붕어빵|트럭|장터|요일장/.test(e.text) ? '먹거리와 장터'
      : /안녕|반갑|환영/.test(e.text) ? '인사' : /[ㅋㅎ]{2,}|웃|재미/.test(e.text) ? '가벼운 일상 이야기' : null;
    if (topic) context.set(e.roomId, [...(context.get(e.roomId) || []).filter(x => now()-x.at < 600_000), {topic,at:now()}].slice(-20));
  }
  async function handle(raw, pending) {
    if (!enabled) return { ignored: true };
    const event = parseJoin(raw, { rooms, selfId: env.BOT_SENDER_ID });
    const baseline = startupCursors.get(raw.roomId);
    if (!event || baseline === undefined || BigInt(event.id) <= BigInt(baseline)) return { ignored: true };
    const at = now();
    if (!Number.isFinite(event.occurredAt) || at-event.occurredAt > MAX_AGE || event.occurredAt > at+30_000) return {ignored:true};
    if (!Number.isFinite(event.receivedAt) || at-event.receivedAt > MAX_AGE || event.receivedAt > at) return { ignored:true };
    if (at-event.receivedAt < BATCH_WAIT) return { waiting:true };
    const batch = pending.map(p => ({row:p, event:parseJoin(p, {rooms,selfId:env.BOT_SENDER_ID})}))
      .filter(p => p.event?.roomId === event.roomId && BigInt(p.event.id) > BigInt(baseline)
        && Number.isFinite(p.event.occurredAt) && at-p.event.occurredAt <= MAX_AGE && p.event.occurredAt <= at+30_000
        && Number.isFinite(p.event.receivedAt) && at-p.event.receivedAt <= MAX_AGE
        && p.event.receivedAt >= event.receivedAt && p.event.receivedAt <= at).slice(0,20);
    if (!batch.some(p=>p.event.id===event.id)) return {ignored:true};
    const ids = batch.map(p=>`${p.event.roomId}:${p.event.id}`);
    const batchKey=key('welcome-batch-v1',event.roomId,ids);
    const prior=store.get(batchKey);
    if(prior) return {...prior,batchIds:ids};
    const roomKey=key('welcome-room',event.roomId), previous=store.get(roomKey)||{};
    if (!quietHours(at) && previous.at !== undefined && at-previous.at < ROOM_COOLDOWN) return {ignored:true,batchIds:ids};
    const members=[...new Map(batch.flatMap(p=>p.event.members).map(m=>[m.id,m])).values()].filter(m=>{
      const record=store.get(key('welcome-member',event.roomId,m.id));
      return !record || at-record.at >= MEMBER_COOLDOWN;
    });
    if(!members.length) return {ignored:true,batchIds:ids};
    if (quietHours(at)) {
      // Keep structured member data, not one generated greeting per night batch.
      const result = { reply: '밤사이 새로 오신 이웃을 함께 환영합니다.', members };
      store.putMany([[batchKey,result], ...members.map(m=>[key('welcome-member',event.roomId,m.id),{at}]),
        [roomKey,{at,recent:Array.isArray(previous.recent)?previous.recent.slice(-3):[]}]]);
      return {...result,batchIds:ids};
    }
    const names=members.slice(0,5).map(m=>m.name);
    const topics=[...new Set((context.get(event.roomId)||[]).filter(x=>at-x.at<600_000).map(x=>x.topic))];
    const recent=Array.isArray(previous.recent)?previous.recent.slice(-3):[];
    const input={botName:env.BOT_NAME||'뽀롱봇',names,additionalMembers:Math.max(0,members.length-names.length),
      roomDescription:'아파트 주민들이 공고·일정·생활 소식을 나누는 방',topics,recentGreetings:recent};
    const clean = value => typeof value==='string' ? value.replace(/https?:\/\/\S+/g,'').replace(/[*_`#]/g,'').trim().slice(0,280) : '';
    const mask = value => names.reduce((s,name)=>s.replaceAll(name,'[새 참여자]'),value);
    let reply=clean(await ai.welcome(input));
    if(!reply || claimsCurrentWeather(reply)) throw new BotError('ai-response-invalid');
    if(recent.includes(mask(reply))) reply=clean(await ai.welcome({...input,avoidRepetition:true}));
    if(!reply || claimsCurrentWeather(reply)) throw new BotError('ai-response-invalid');
    if(recent.includes(mask(reply))) return {ignored:true,batchIds:ids};
    // Record before UI sending. An uncertain send must never produce another welcome.
    store.putMany([[batchKey,{reply,members}], ...members.map(m=>[key('welcome-member',event.roomId,m.id),{at}]),
      [roomKey,{at,recent:[...recent,mask(reply)].slice(-3)}]]);
    return {reply,members,batchIds:ids};
  }
  return {enabled,observe,process(raw,pending){const result=tail.then(()=>handle(raw,pending));tail=result.catch(()=>{});return result;},close(){context.clear();}};
}

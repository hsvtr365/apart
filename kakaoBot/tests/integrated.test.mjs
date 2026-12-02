import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEngine, normalizePost, registrationIntent, validateEvent } from '../src/engine.mjs';
import { openStore } from '../src/store.mjs';
import { createAI } from '../src/ai.mjs';
import { createApp, publicResults } from '../src/app.mjs';
import { BotError } from '../src/errors.mjs';
import { Inbox, deliverOne } from '../src/mac-bridge.mjs';
import { acquireLock } from '../src/process-lock.mjs';

const photo = { mime: 'image/png', base64: Buffer.from('test').toString('base64') };
const post = { title: '점검 공고', body: '시설 점검 안내', category: 'NOTICE', scheduleType: 'WEEKLY',
  noticeStartDate: '2026-10-21', noticeEndDate: '2026-10-30' };
const env = { ALLOWED_ROOM_IDS: 'room,room2', BOT_SENDER_ID: 'bot', BOT_NAME: '뽀롱봇', APP_PUBLIC_URL: 'https://apart.jujeop.com' };
const event = (id, text, extra = {}) => ({ id, roomId: 'room', senderId: 'alice', text, ...extra });
function setup(overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mac-bot-'));
  const store = openStore(dir), calls = { describe: 0, publish: 0, search: 0 };
  let time = Date.parse('2026-10-21T00:00:00Z');
  const ai = { describe: async () => { calls.describe++; return { text: '점검 공고', bodyReadable: true, bodyComplex: false }; }, draft: async () => ({ post }),
    search: async () => ({ query: '', category: 'FOOD', date: '2026-10-21' }), answer: async () => '예정된 방문 정보입니다.', ...overrides.ai };
  const app = { publish: async () => { calls.publish++; return { id: 'created1' }; },
    search: async () => { calls.search++; return { today: '2026-10-21', posts: [], truncated: false }; }, ...overrides.app };
  let engine = createEngine({ env, ai, app, store, now: () => time });
  return { dir, store, ai, app, calls, get engine() { return engine; }, advance: n => { time += n; },
    restart: () => { engine.close(); engine = createEngine({ env, ai, app, store, now: () => time }); },
    close: () => { engine.close(); store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('Gemma is the only AI endpoint; image bytes are sent in Ollama images', async () => {
  const requests = [];
  const ai = createAI({ GEMMA_BASE_URL: 'https://gitlab.swempire.co.kr/ollama/', GEMMA_MODEL: 'gemma4:26b', QWEN_BASE_URL: 'https://must-not-call.invalid' }, {
    request: async (url, init) => { requests.push({ url: url.href, body: JSON.parse(init.body) }); return { message: { content: JSON.stringify({ text: '이미지 설명', bodyReadable: true, bodyComplex: false }) } }; },
  });
  assert.deepEqual(await ai.describe(photo), { text: '이미지 설명', bodyReadable: true, bodyComplex: false });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://gitlab.swempire.co.kr/ollama/api/chat');
  assert.equal(requests[0].body.model, 'gemma4:26b');
  assert.deepEqual(requests[0].body.messages[1].images, [photo.base64]);
  assert.ok(!requests[0].body.messages[1].content.includes(photo.base64));
  const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  try { process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; assert.throws(() => createAI({}), /ai-tls-required/); }
  finally { if (previous === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED; else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous; }
});

test('photos alone, negated registration, and other rooms/users do not publish or call vision', async () => {
  const t = setup();
  try {
    await t.engine.process(event('1', '', { images: [photo] }));
    assert.equal(t.calls.describe, 0); assert.equal(t.calls.publish, 0);
    assert.match((await t.engine.process(event('2', '@뽀롱봇 등록', { senderId: 'bob' }))).reply, /사진/);
    assert.match((await t.engine.process(event('3', '@뽀롱봇 등록', { roomId: 'room2' }))).reply, /사진/);
    await t.engine.process(event('4', '@뽀롱봇 등록하지 마'));
    assert.equal(t.calls.publish, 0);
    assert.equal(registrationIntent('등록된 공고 있어?'), false);
    assert.equal(registrationIntent('이 공고 등록해줘'), true);
  } finally { t.close(); }
});

test('missing and conflicting dates require clarification before any publication', async () => {
  for (const raw of [{ ...post, noticeEndDate: null }, { ...post, noticeEndDate: '2026-10-20' }, { ...post, noticeEndDate: '2026-02-30' }]) {
    const t = setup({ ai: { draft: async () => ({ post: raw }) } });
    try {
      assert.ok(normalizePost(raw).question);
      assert.match((await t.engine.process(event('1', '@뽀롱봇 이 공고 등록해줘', { images: [photo] }))).reply, /날짜|기간|종료일|시작일/);
      assert.equal(t.calls.publish, 0);
    } finally { t.close(); }
  }
});

test('expiry, cancellation and restart discard ordinary in-memory photos', async () => {
  for (const action of ['expire', 'cancel', 'restart']) {
    const t = setup();
    try {
      await t.engine.process(event('1', '', { images: [photo] }));
      if (action === 'expire') t.advance(601000);
      if (action === 'cancel') await t.engine.process(event('2', '@뽀롱봇 취소'));
      if (action === 'restart') t.restart();
      assert.match((await t.engine.process(event('3', '@뽀롱봇 등록'))).reply, /사진/);
      assert.equal(t.calls.publish, 0);
    } finally { t.close(); }
  }
});

test('AI outage returns a safe reply without publishing; duplicate and simultaneous requests are cached', async () => {
  const t = setup({ ai: { describe: async () => { throw new BotError('ai-unavailable'); } } });
  try {
    const e = event('1', '@뽀롱봇 등록', { images: [photo] });
    const [a, b] = await Promise.all([t.engine.process(e), t.engine.process(e)]);
    assert.deepEqual(a, b); assert.equal(a.code, 'ai-unavailable'); assert.equal(t.calls.publish, 0);
    assert.deepEqual(await t.engine.process(e), a);
  } finally { t.close(); }
});

test('a lost site response and full restart reuse exactly the same durable publication intent', async () => {
  const remote = new Map(), keys = [];
  let creates = 0, first = true;
  const t = setup({ app: { publish: async (key, draft, images) => {
    keys.push(key);
    if (!remote.has(key)) { creates++; remote.set(key, { id: 'durablePost' }); }
    if (first) { first = false; throw new BotError('app-unavailable'); }
    return remote.get(key);
  } } });
  let replacement;
  try {
    const response = await t.engine.process(event('1', '@뽀롱봇 등록', { images: [photo] }));
    assert.match(response.reply, /아직 확인|재시도/);
    t.engine.close(); t.store.close();
    replacement = openStore(t.dir);
    const restarted = createEngine({ env, ai: t.ai, app: t.app, store: replacement });
    assert.match((await restarted.process(event('2', '@뽀롱봇 재시도'))).reply, /durablePost/);
    assert.equal(creates, 1); assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
    assert.deepEqual(replacement.operation(keys[0])?.payload ?? {}, {});
    assert.equal(statSync(path.join(t.dir, 'events.sqlite')).mode & 0o777, 0o600);
    restarted.close();
  } finally {
    replacement?.close(); rmSync(t.dir, { recursive: true, force: true });
  }
});

test('successful registration followed by uncertain Kakao send never republishes', async () => {
  const t = setup(), inbox = new Inbox(':memory:');
  const raw = { id: '1', roomId: 'room', senderId: 'alice', messageType: 1, text: '@뽀롱봇 등록' };
  try {
    await t.engine.process(event('photo', '', { images: [photo] }));
    inbox.accept('room', [raw]);
    await assert.rejects(deliverOne({ inbox, source: { rooms: ['room'], selfId: 'bot' }, processEvent: e => t.engine.process(e),
      send: async () => { throw new Error('send-uncertain'); } }), /send-uncertain/);
    inbox.accept('room', [raw]);
    assert.equal(await deliverOne({ inbox, source: { rooms: ['room'], selfId: 'bot' }, processEvent: () => assert.fail('reprocessed') }), false);
    assert.match((await t.engine.process(event('1', '@뽀롱봇 등록'))).reply, /created1/);
    assert.equal(t.calls.publish, 1);
  } finally { inbox.close(); t.close(); }
});

test('duplicate photos require the same sender explicit confirmation and a distinct idempotency key', async () => {
  const keys = [], forced = [];
  const t = setup({ app: { publish: async (key, post, images, force) => {
    keys.push(key); forced.push(force); return force ? { id: 'newPost' } : { id: 'existing', candidate: true };
  } } });
  try {
    assert.match((await t.engine.process(event('1', '@뽀롱봇 등록', { images: [photo] }))).reply, /existing/);
    assert.match((await t.engine.process(event('2', '@뽀롱봇 중복이어도 등록', { senderId: 'bob' }))).reply, /요청이 없습니다/);
    assert.match((await t.engine.process(event('3', '@뽀롱봇 중복이어도 등록'))).reply, /newPost/);
    assert.deepEqual(forced, [false, true]); assert.notEqual(keys[0], keys[1]);
  } finally { t.close(); }
});

test('hidden/deleted posts and private fields never reach the AI answer or Kakao links', async () => {
  let evidence;
  const t = setup({ app: { search: async () => ({ today: '2026-10-21', truncated: true, posts: [
    { id: 'hidden', title: '숨김', body: 'secret', hidden: true },
    { id: 'deleted', title: '삭제', body: 'secret', userDeleted: true },
    { id: 'public', title: '공고', body: '공개 공고 내용', category: 'NOTICE', scheduleType: 'ONCE', startDate: '2026-10-21', authorId: 'private', email: 'private@example.com' },
  ] }) }, ai: { answer: async data => { evidence = data; return {items:[{id:'public',summary:'공개 공고 내용',addsInformation:true}]}; } } });
  try {
    const result = await t.engine.process(event('1', '@뽀롱봇 오늘 먹거리 있어?'));
    assert.deepEqual(evidence.posts.map(p => p.id), ['public']);
    assert.equal(evidence.posts[0].email, undefined); assert.equal(evidence.posts[0].authorId, undefined);
    assert.match(result.reply, /공개 공고 내용/); assert.doesNotMatch(result.reply, /현장 제보/);
    assert.match(result.reply, /post\/public/); assert.doesNotMatch(result.reply, /post\/hidden|post\/deleted/);
  } finally { t.close(); }
});

test('site API uses only loopback 28006 and the exact JSON/multipart contracts', async () => {
  const calls = [];
  const app = createApp({ APP_BOT_SECRET: 's'.repeat(40) }, { request: async (url, init) => {
    calls.push({ url: url.href, init });
    return new Response(JSON.stringify(init.headers['Content-Type'] ? { today: '2026-10-21', posts: [], truncated: false } : { id: 'created' }));
  } });
  await app.search({ query: '', category: 'FOOD', date: '2026-10-21', sql: 'not forwarded' });
  await app.publish('a'.repeat(64), post, [photo], true);
  assert.equal(calls[0].url, 'http://127.0.0.1:28006/api/internal/bot');
  assert.deepEqual(JSON.parse(calls[0].init.body), { query: '', category: 'FOOD', date: '2026-10-21' });
  assert.equal(calls[1].init.body.get('requestKey'), 'a'.repeat(64));
  assert.equal(calls[1].init.body.get('forceDuplicate'), 'true');
  assert.equal(calls[1].init.body.getAll('files').length, 1);
  assert.throws(() => createApp({ APP_INTERNAL_URL: 'https://apart.jujeop.com/api/internal/bot' }), /app-url-invalid/);
  await assert.rejects(createApp({}).search({ query: '', category: null, date: null }), /app-not-configured/);
  await assert.rejects(createApp({ APP_BOT_SECRET: 's'.repeat(40) }, { request: async () => { throw new Error('private secret error'); } }).search({ query: '', category: null, date: null }), /app-unavailable/);
});

test('process lock prevents two programs sharing a state directory', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bot-lock-'));
  try { const filename = path.join(dir, 'bot.lock'), release = acquireLock(filename);
    assert.throws(() => acquireLock(filename), /bot-already-running/); release(); acquireLock(filename)();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('natural short registration commands are recognized without turning questions into writes', () => {
  for (const value of ['이공고 등록해', '이 공고 등록해!', '사진 등록해요', '등록해줄래?', '이 공고 게시해', '등록해줘']) assert.equal(registrationIntent(value), true, value);
  for (const value of ['등록된 공고 있어?', '등록해야 하나?', '등록해도 돼?', '등록하지 마', '등록 취소']) assert.equal(registrationIntent(value), false, value);
});

test('registration synonyms accept spacing and punctuation but reject queries and cancellation', () => {
  for (const value of ['공고 등록.', '공고 등록해', '공고올려줘', '공고올려', '공고 업로드', '공고등록',
    '공고등록!', '이 공고를 업로드해줘', '사진 등록', '이공고 등록해', '공고 올려 주세요']) {
    assert.equal(registrationIntent(value), true, value);
  }
  for (const value of ['공고 등록하지 마', '공고 올리지 마', '공고 업로드 하지 마', '공고 등록 취소',
    '등록된 공고 있어?', '공고 등록 방법', '공고 업로드 방법', '공고 올려도 돼?', '공고 등록해도 돼?']) {
    assert.equal(registrationIntent(value), false, value);
  }
});

test('general chat uses AI without site access and keeps short per-user expiring context', async () => {
  const seen = [];
  const t = setup({ ai: { route: async () => ({ kind: 'chat' }), chat: async data => { seen.push(data); return '**짧은 이야기**\n토끼가 웃었습니다.'; } },
    app: { search: async () => assert.fail('chat queried site'), publish: async () => assert.fail('chat published') } });
  try {
    const first = event('chat1', '@뽀롱봇 재미있는 이야기 해줘');
    const answer = await t.engine.process(first);
    assert.equal(answer.reply, '짧은 이야기\n토끼가 웃었습니다.');
    assert.deepEqual(await t.engine.process(first), answer);
    assert.equal(seen.length, 1);
    await t.engine.process(event('chat2', '@뽀롱봇 다른 이야기'));
    assert.equal(seen[1].history.length, 1);
    await t.engine.process(event('chat3', '@뽀롱봇 안녕', { senderId: 'bob' }));
    assert.deepEqual(seen[2].history, []);
    await t.engine.process(event('chat4', '@뽀롱봇 안녕', { roomId: 'room2' }));
    assert.deepEqual(seen[3].history, []);
    t.advance(600001);
    await t.engine.process(event('chat5', '@뽀롱봇 안녕'));
    assert.deepEqual(seen[4].history, []);
    assert.equal(t.calls.publish, 0);
  } finally { t.close(); }
});

test('site intent and active registration retain their guarded paths; chat AI failures fail safely', async () => {
  const t = setup({ ai: { route: async () => ({ kind: 'site' }), chat: async () => assert.fail('site used chat') } });
  try {
    await t.engine.process(event('site', '@뽀롱봇 오늘 먹거리 있어?'));
    assert.equal(t.calls.search, 1);
    t.ai.route = async () => assert.fail('registration classified as chat');
    await t.engine.process(event('register', '@뽀롱봇 공고 등록', { images: [photo] }));
    assert.equal(t.calls.publish, 1);
  } finally { t.close(); }
  const fail = setup({ ai: { route: async () => ({ kind: 'chat' }), chat: async () => { throw new BotError('ai-unavailable'); } } });
  try {
    assert.match((await fail.engine.process(event('failedchat', '@뽀롱봇 이야기 해줘'))).reply, /답변을 만들지 못했어요/);
    assert.equal(fail.calls.search, 0); assert.equal(fail.calls.publish, 0);
  } finally { fail.close(); }
});

test('unreadable or complex image bodies use the exact photo reference even if draft invents details', async () => {
  for (const description of [
    { text: '일부 안건 불명확', bodyReadable: false, bodyComplex: false },
    { text: '복잡한 표와 안건', bodyReadable: true, bodyComplex: true },
    { text: '이전 형식의 불확실한 판독' },
  ]) {
    let saved;
    const t=setup({ai:{describe:async()=>description,draft:async()=>({post:{...post,body:'확실하지 않은 안건과 잘못된 숫자'}})},
      app:{publish:async(key,p)=>{saved=p;return {id:'photo-reference'}}}});
    try {
      assert.match((await t.engine.process(event('unclear','@뽀롱봇 공고 등록',{images:[photo]}))).reply,/등록했습니다/);
      assert.equal(saved.body,'자세한 사항은 사진을 참조하세요.');
    }finally{t.close()}
  }
});
test('readable simple images keep concise summaries; fallback never bypasses required dates',async()=>{
 let saved;
 const t=setup({app:{publish:async(key,p)=>{saved=p;return {id:'clear'}}}});
 try {await t.engine.process(event('clear','@뽀롱봇 공고 등록',{images:[photo]}));assert.equal(saved.body,post.body);}finally{t.close()}
 const missing=setup({ai:{describe:async()=>({text:'흐림',bodyReadable:false,bodyComplex:true}),draft:async()=>({post:{...post,noticeEndDate:null}})}});
 try {assert.match((await missing.engine.process(event('dates','@뽀롱봇 공고 등록',{images:[photo]}))).reply,/종료일/);assert.equal(missing.calls.publish,0);}finally{missing.close()}
});

test('all schedule searches order market, notices, food and never show market links or food/market bodies', async () => {
  const posts = [
    {id:'food',title:'붕어빵',body:'먹거리 본문 비노출',category:'FOOD'},
    {id:'notice',title:'단수 안내',body:'공고 본문',category:'NOTICE',noticeKind:'SHORT'},
    {id:'market',title:'수요일 장터',body:'요일장 본문 비노출',category:'MARKET'},
  ];
  const t=setup({ai:{answer:async data=>{assert.deepEqual(data.posts.map(p=>p.id),['notice']);return {items:[{id:'notice',summary:'오후 1시부터 단수'}]}}},
    app:{search:async()=>({today:'2026-10-21',posts,truncated:false})}});
  try {
    const result=await t.engine.process(event('schedule','@뽀롱봇 오늘일정'));
    assert(result.reply.indexOf('1. 요일장') < result.reply.indexOf('2. 공고'));
    assert(result.reply.indexOf('2. 공고') < result.reply.indexOf('3. 먹거리'));
    assert.match(result.reply,/수요일 장터/);assert.match(result.reply,/붕어빵/);assert.match(result.reply,/오후 1시부터 단수/);
    assert.doesNotMatch(result.reply,/본문 비노출|post\/market|현장 제보/);
    assert.match(result.reply,/post\/food/);assert.match(result.reply,/post\/notice/);
    t.app.search=async()=>({today:'2026-10-21',posts:[posts[2]],truncated:false});
    t.ai.answer=async()=>assert.fail('market does not need body summarization');
    const market=await t.engine.process(event('market-only','@뽀롱봇 요일장 알려줘'));
    assert.equal(market.reply,'1. 요일장\n수요일 장터');
  }finally{t.close()}
});
test('market publication confirmations also omit links',async()=>{
  const t=setup({ai:{draft:async()=>({post:{...post,category:'MARKET',scheduleType:'ONCE',startDate:'2026-10-21',finishDate:null}})}});
  try {const result=await t.engine.process(event('register-market','@뽀롱봇 등록',{images:[photo]}));assert.equal(result.reply,'게시물을 등록했습니다.');assert.equal(t.calls.publish,1);}finally{t.close()}
});

test('notice summaries omit title rephrasing and missing AI summaries but retain useful meeting details',async()=>{
 const posts=[
  {id:'contract',title:'미화관리 도급 계약서 공개',body:'미화관리 도급 계약서 내용 공개',category:'NOTICE'},
  {id:'meeting',title:'제10차 정기 입주자대표회의',body:'10월 21일 18시 입주자대표회의실 제10차 정기 회의 개최',category:'NOTICE'},
  {id:'missing',title:'계약 안내',body:'AI 요약이 없을 때 원문 노출 금지',category:'NOTICE'},
 ];
 const t=setup({ai:{answer:async()=>({items:[
  {id:'contract',summary:posts[0].body,addsInformation:true},
  {id:'meeting',summary:posts[1].body,addsInformation:true},
 ]})},app:{search:async()=>({today:'2026-10-21',posts,truncated:false})}});
 try{
  const result=await t.engine.process(event('summaries','@뽀롱봇 공고 알려줘'));
  assert.match(result.reply,/미화관리 도급 계약서 공개\nhttps:/);
  assert.doesNotMatch(result.reply,/계약서 내용 공개|원문 노출 금지/);
  assert.match(result.reply,/10월 21일 18시 입주자대표회의실/);
 }finally{t.close()}
});

test('all Gemma calls share the village bird identity without changing data output contracts',async()=>{
 const prompts=[];
 const ai=createAI({BOT_NAME:'뽀롱봇'},{request:async(url,init)=>{const body=JSON.parse(init.body);prompts.push(body);return {message:{content:body.format==='json'?JSON.stringify({kind:'chat'}):'햇빛마을의 소식을 물어다주는 깜찍한 새 뽀롱봇이에요!'}}}});
 await ai.chat({question:'너 누구야?',history:[{question:'누구야',answer:'친근한 한국어 도우미'}]});
 await ai.welcome({names:['새 이웃'],topics:[],recentGreetings:[]});
 await ai.route({question:'햇빛마을 뽀롱봇은 누구야?',history:[]});
 for(const p of prompts){assert.match(p.messages[0].content,/햇빛마을의 소식을 물어다주는 깜찍한 새/);assert.match(p.messages[0].content,/연두빛 몸/);assert.match(p.messages[0].content,/형식과 사실만 출력/);}
 assert.match(prompts[2].messages[0].content,/자기소개 질문은 마을 이름이 포함돼도 chat/);
});

test('unconnected live weather is refused before AI or site calls, including spaced-free questions',async()=>{
 const t=setup({ai:{route:async()=>assert.fail('weather must not reach model'),chat:async()=>assert.fail('weather invented')},app:{search:async()=>assert.fail('weather queried site')}});
 try{
  for(const [i,q] of ['오늘 날씨 어때?', '햇빛마을 하늘 맑아?', '지금 비 와?', '내일 우산 챙길까?', '오늘 미세먼지 어때?'].entries()){
   const r=await t.engine.process(event(`weather${i}`,'@뽀롱봇 '+q));assert.match(r.reply,/연결되어 있지 않아/);
  }
 }finally{t.close()}
});
test('unsupported external facts and spontaneous weather assertions cannot become factual chat replies',async()=>{
 const t=setup({ai:{route:async()=>({kind:'unavailable'})}});
 try{assert.match((await t.engine.process(event('live','@뽀롱봇 근처 도로 상황 알려줘'))).reply,/정확히 알 수 없어요/);}finally{t.close()}
 const bad=setup({ai:{route:async()=>({kind:'chat'}),chat:async()=> '오늘 햇빛마을은 하늘이 아주 맑고 화창해요.'}});
 try{const r=await bad.engine.process(event('madeup','@뽀롱봇 오늘 기분 어때?'));assert.match(r.reply,/현재 날씨는 알 수 없어요/);assert.doesNotMatch(r.reply,/화창/);}finally{bad.close()}
 const story=setup({ai:{route:async()=>({kind:'chat'}),chat:async()=> '상상 속 마을의 하늘은 맑았어요.'}});
 try{assert.match((await story.engine.process(event('fiction','@뽀롱봇 맑은 날의 동화를 써줘'))).reply,/상상 속/);}finally{story.close()}
});

test('market scope asks first, isolates users, and forces all/today dates despite search model defaults', async () => {
  const inputs = [];
  const t = setup({ ai: { decision: async ({question}) => ({ kind:'site',market:'yes',range:question.includes('전체')?'all':question.includes('오늘')?'today':'unspecified' }) },
    app: { search: async input => { inputs.push(input); return {today:'2026-10-21',posts:[],truncated:false}; } } });
  try {
    assert.match((await t.engine.process(event('scope1','@뽀롱봇 햇빛마을 장터 알려줘'))).reply,/전체.*오늘/);
    assert.equal(inputs.length,0);
    await t.engine.process(event('scope2','@뽀롱봇 장터 알려줘',{senderId:'bob'}));
    await t.engine.process(event('scope3','@뽀롱봇 전체'));
    assert.equal(inputs[0].date,null); assert.equal(inputs[0].category,'MARKET');
    await t.engine.process(event('scope4','@뽀롱봇 오늘',{senderId:'bob'}));
    assert.match(inputs[1].date,/^\d{4}-\d{2}-\d{2}$/);
    await t.engine.process(event('scope3','@뽀롱봇 전체')); assert.equal(inputs.length,2);
    t.advance(600001);
    assert.match((await t.engine.process(event('scope5','@뽀롱봇 장터 알려줘'))).reply,/전체.*오늘/);
  } finally { t.close(); }
});

test('exact lookup commands bypass both Gemma routing and search extraction', async () => {
  const forbidden = async () => { assert.fail('exact command must not call an intent/search model'); };
  const inputs = [];
  const t = setup({ ai: { decision:forbidden, route:forbidden, search:forbidden }, app: {
    search: async input => { inputs.push(input); return {today:'2026-10-21',posts:[],truncated:false}; },
  } });
  try {
    const cases = [
      ['오늘 일정',null,'today','SHORT'],['오늘 먹거리','FOOD','today','SHORT'],
      ['오늘장터','MARKET','today','SHORT'],['오늘 요일장','MARKET','today','SHORT'],
      ['전체장터','MARKET',null,'SHORT'],['전체 요일장','MARKET',null,'SHORT'],
      ['단기공고','NOTICE',null,'SHORT'],['일상 공고','NOTICE',null,'ROUTINE'],
      ['상시공고','NOTICE',null,'ROUTINE'],['전체공고','NOTICE',null,'ALL'],
    ];
    for (const [i,[command,category,date,noticeScope]] of cases.entries()) {
      t.advance(61000);
      await t.engine.process(event(`direct-${i}`,`@뽀롱봇 ${command}!`));
      const input=inputs.at(-1);
      assert.equal(inputs.length,i+1); assert.equal(input.category,category);
      assert.equal(input.noticeScope,noticeScope); assert.equal(input.query,'');
      assert.equal(input.date,date==='today'?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date(Date.parse('2026-10-21T00:00:00Z')+61000*(i+1))):null);
    }
  } finally { t.close(); }
});

test('category mentions in natural language still use Gemma intent and search extraction', async () => {
  let decisions=0, searches=0;
  const t=setup({ai:{ decision:async()=>{decisions++;return {kind:'site',market:'no',range:'unspecified'};},search:async()=>{searches++;return {query:'공사',category:'NOTICE',date:null};} }});
  try {
    await t.engine.process(event('natural-lookup','@뽀롱봇 공사 관련 단기공고 알려줘'));
    assert.equal(decisions,1); assert.equal(searches,1);
  } finally {t.close();}
});


test('notice registration aliases accept all requested spacing variants and reject inquiries or cancellation', () => {
  const commands = ['공고 등록', '공고 올려줘', '공고 등록해줘', '공고등록해', '이공고 등록해', '이 공고 등록', '공지 등록해', '공지 등록',
    '이 공지 등록', '해당 공지를 등록', '공지 올려줘', '공지 업로드'];
  for (const text of commands) {
    assert.equal(registrationIntent(text), true, text);
    assert.equal(registrationIntent(text.replaceAll(' ', '')), true, text);
    assert.equal(registrationIntent(`${text}！`), true, text);
  }
  for (const text of ['공지 등록 방법 알려줘', '공지 등록은 어떻게 해?', '공지 등록해도 돼?', '이 공고 등록하지 마', '공지 등록 취소', '공지 올리지 마', '등록된 공지 보여줘']) {
    assert.equal(registrationIntent(text), false, text);
  }
});

test('reply-selected photo replaces requester cached pictures and keeps follow-up with requester',async()=>{
  const seen=[];
  const otherPhoto={mime:'image/png',base64:Buffer.from('reply-original').toString('base64')};
  const t=setup({ai:{describe:async image=>{seen.push(image.base64);return{text:'원본',bodyReadable:true,bodyComplex:false};},draft:async()=>({question:'게시 기간은 언제인가요?'})}});
  try{
    await t.engine.process(event('own-photo','',{images:[photo]}));
    const result=await t.engine.process(event('reply-request','@뽀롱봇 공고등록',{images:[otherPhoto],replyPhotoId:'3956165960946077697'}));
    assert.match(result.reply,/게시 기간/);assert.deepEqual(seen,[otherPhoto.base64]);
    await t.engine.process(event('bob-query','@뽀롱봇 오늘일정',{senderId:'bob'}));
    assert.equal(seen.length,1);
    await t.engine.process(event('alice-followup','@뽀롱봇 2026년 10월 21일부터 30일까지'));
    assert.deepEqual(seen,[otherPhoto.base64]);assert.equal(t.calls.publish,0);
  }finally{t.close();}
});

test('existing public notice is linked before upload and only requester explicit confirmation can publish',async()=>{
  const inputs=[],forces=[];
  const t=setup({app:{search:async input=>{inputs.push(input);return {today:'2026-10-21',posts:[{...post,id:'existing-notice'},{...post,id:'hidden-notice',hidden:true}],truncated:false};},
    publish:async(_key,_post,_images,force)=>{forces.push(force);return{id:'new-confirmed'};}}});
  try{
    const request=event('check-duplicate','@뽀롱봇 공고등록',{images:[photo]});
    const result=await t.engine.process(request);
    assert.match(result.reply,/이미 등록/);assert.match(result.reply,/https:\/\/apart.jujeop.com\/post\/existing-notice/);
    assert.doesNotMatch(result.reply,/hidden-notice/);assert.equal(forces.length,0);
    assert.equal(inputs[0].date,null);assert.equal(inputs[0].noticeScope,'ALL');
    assert.deepEqual(await t.engine.process(request),result);assert.equal(inputs.length,1);
    assert.match((await t.engine.process(event('other-confirm','@뽀롱봇 중복이어도 등록',{senderId:'bob'}))).reply,/요청이 없습니다/);
    assert.equal(forces.length,0);
    assert.match((await t.engine.process(event('own-confirm','@뽀롱봇 그래도 등록해줘'))).reply,/new-confirmed/);
    assert.deepEqual(forces,[true]);
  }finally{t.close();}
});

test('duplicate check outage blocks registration and cancellation clears a duplicate confirmation',async()=>{
  const t=setup({app:{search:async()=>{throw new BotError('app-unavailable');}}});
  try{
    const result=await t.engine.process(event('check-outage','@뽀롱봇 등록',{images:[photo]}));
    assert.equal(result.code,'app-unavailable');assert.equal(t.calls.publish,0);
  }finally{t.close();}
  const u=setup({app:{search:async()=>({today:'2026-10-21',posts:[{...post,id:'existing'}],truncated:false})}});
  try{
    await u.engine.process(event('before-cancel','@뽀롱봇 등록',{images:[photo]}));
    await u.engine.process(event('cancel-confirm','@뽀롱봇 취소'));
    assert.match((await u.engine.process(event('after-cancel','@뽀롱봇 중복이어도 등록'))).reply,/요청이 없습니다/);
    assert.equal(u.calls.publish,0);
  }finally{u.close();}
});

test('confirmed notice period breaks repeated AI period questions and does not re-read the image',async()=>{
 let reads=0;const drafts=[],published=[];
 const t=setup({ai:{describe:async()=>{reads++;return{text:'2026년 주차 차단기 설치 찬반 투표',bodyReadable:true,bodyComplex:false};},
 draft:async input=>{drafts.push(input);return {question:'투표를 진행하는 게시기간은 언제부터 언제까지인가요?',post:{...post,noticeStartDate:null,noticeEndDate:null}};}},
 app:{publish:async(_key,p)=>{published.push(p);return{id:'period-fixed'};}}});
 try{
  assert.match((await t.engine.process(event('period-start','@뽀롱봇 공고등록',{images:[photo]}))).reply,/언제/);
  assert.equal(published.length,0);
  const r=await t.engine.process(event('period-answer','@뽀롱봇 시작일은 10월 13일. 끝은 10월29일'));
  assert.match(r.reply,/period-fixed/);assert.equal(published[0].noticeStartDate,'2026-10-13');assert.equal(published[0].noticeEndDate,'2026-10-29');
  assert.equal(reads,1);assert.equal(drafts.length,2);assert.ok(drafts[1].previousPost);assert.ok(drafts[1].previousQuestion);
  assert.deepEqual(drafts[1].confirmedPeriod,{start:'2026-10-13',end:'2026-10-29'});
 }finally{t.close();}
});

test('missing year defaults to current Korean year without asking a year question',async()=>{
 const published=[];
 const t=setup({ai:{describe:async()=>({text:'주차 투표 10월 13일~29일',bodyReadable:true,bodyComplex:false}),draft:async()=>({question:'게시기간은 언제부터 언제까지인가요?',post:{...post,noticeStartDate:null,noticeEndDate:null}})},
 app:{publish:async(_k,p)=>{published.push(p);return{id:'year-confirmed'};}}});
 try{
  await t.engine.process(event('missing-year-start','@뽀롱봇 등록',{images:[photo]}));
  assert.match((await t.engine.process(event('month-day','@뽀롱봇 시작일은 10월 13일. 끝은 10월29일'))).reply,/year-confirmed/);
  const year=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date()).slice(0,4);
  assert.equal(published[0].noticeStartDate,`${year}-10-13`);assert.equal(published[0].noticeEndDate,`${year}-10-29`);
 }finally{t.close();}
});

test('untagged replies bind only to a confirmed sent question for the original room and requester',async()=>{
 const t=setup();
 const root=event('reply-question','@뽀롱봇 공고등록',{images:[photo]});
 t.ai.draft=async data=>data.requests.length===1?{question:'게시기간을 알려주세요.',post:{...post,noticeStartDate:null,noticeEndDate:null}}:{post};
 try{
  const question=await t.engine.process(root);assert.equal(question.awaitingReply,true);
  const reply=event('reply-answer','10월14~29일까지',{replyToId:'9001'});
  assert.equal(t.engine.acceptsReply(reply),false);
  t.engine.recordSent(root,question,'9001');
  assert.equal(t.engine.acceptsReply(reply),true);
  for(const extra of [{senderId:'bob'},{roomId:'room2'},{replyToId:'9002'}]) {
   const other={...reply,id:JSON.stringify(extra),...extra};
   assert.equal(t.engine.acceptsReply(other),false);assert.equal((await t.engine.process(other)).reply,null);
  }
  const result=await t.engine.process(reply);assert.match(result.reply,/created1/);
  assert.equal(t.calls.publish,1);assert.equal(t.engine.acceptsReply(reply),false);
  assert.deepEqual(await t.engine.process(reply),result);assert.equal(t.calls.publish,1);
 }finally{t.close();}
});

test('question replies expire, can cancel without tag, and cannot survive restart or uncertain send',async()=>{
 for(const action of ['expire','cancel','restart','uncertain']) {
  const t=setup({ai:{draft:async()=>({question:'기간은 언제인가요?',post})}});
  try{
   const root=event('lifecycle-root','@뽀롱봇 등록',{images:[photo]});const q=await t.engine.process(root);
   if(action!=='uncertain')t.engine.recordSent(root,q,'9001');
   if(action==='expire')t.advance(600001);
   if(action==='restart')t.restart();
   if(action==='cancel')assert.match((await t.engine.process(event('reply-cancel','취소',{replyToId:'9001'}))).reply,/취소/);
   const reply=event('stale-answer','10월14~29일까지',{replyToId:'9001'});
   assert.equal(t.engine.acceptsReply(reply),false);assert.equal((await t.engine.process(reply)).reply,null);assert.equal(t.calls.publish,0);
  }finally{t.close();}
 }
});

test('bridge records confirmed bot question ID and accepts own-account reply without opening general own chat',async()=>{
 const t=setup({ai:{draft:async data=>data.requests.length===1?{question:'기간을 알려주세요.',post}: {post}}});
 const source={rooms:['room'],selfId:'bot',botName:'뽀롱봇',allowSelfCommands:true};
 const inbox=new Inbox(':memory:');
 try{
  // Own-account mode is exercised by a separate engine using the same store.
  const engine=createEngine({env:{...env,ALLOW_SELF_COMMANDS:'true'},ai:t.ai,app:t.app,store:t.store});
  const raw={id:'own-root',roomId:'room',senderId:'bot',messageType:1,text:'@뽀롱봇 등록'};
  await engine.process({...raw,id:'own-photo',text:'',images:[photo]});
  const run=()=>deliverOne({inbox,source,processEvent:e=>engine.process(e),acceptsReply:engine.acceptsReply,recordSent:engine.recordSent,send:async()=> '9001'});
  inbox.accept('room',[raw]);await run();
  const reply={...raw,id:'own-answer',text:'10월14~29일까지',replyToId:'9001'};
  assert.equal(engine.acceptsReply(reply),true);inbox.accept('room',[reply]);await run();
  assert.equal(t.calls.publish,1);
  inbox.accept('room',[{...raw,id:'ordinary-own',text:'아무 대화'}]);await run();
  assert.equal(t.calls.publish,1);engine.close();
 }finally{inbox.close();t.close();}
});

test('general reply without mention passes target/context to AI and keeps other users history separate',async()=>{
 const seen=[];
 const t=setup({ai:{decision:async input=>{seen.push(input);return{kind:'chat',market:'no',range:'unspecified'};},chat:async input=>{seen.push(input);return '자연스럽게 이어가는 답변';}}});
 try{
  const context={replyToId:'9001',botReply:{id:'9001',text:'이전 봇 이야기'},roomContext:[{speaker:'participant1',text:'참고용 대화'},{speaker:'bot',text:'이전 봇 이야기'}]};
  assert.match((await t.engine.process(event('general-answer','이어서 들려줘',context))).reply,/이어가는/);
  assert.equal(seen[0].replyTo,'이전 봇 이야기');assert.deepEqual(seen[1].roomContext,context.roomContext);
  await t.engine.process(event('other-answer','나도 들려줘',{...context,senderId:'bob'}));assert.deepEqual(seen[3].history,[]);
  assert.equal(t.calls.publish,0);assert.equal(t.calls.search,0);
  assert.throws(()=>validateEvent(event('too-many','답장',{...context,roomContext:Array(31).fill({speaker:'bot',text:'x'})})),/invalid-event/);
 }finally{t.close();}
});

test('specific notice search includes routine notices without changing ordinary short notice defaults',async()=>{
 const inputs=[];const routine={...post,id:'heating',title:'난방 간혈적 공급',noticeStartDate:'2026-10-01',noticeEndDate:'2026-12-31',noticeKind:'ROUTINE'};
 const t=setup({ai:{search:async()=>({query:'난방',category:'NOTICE',date:null}),answer:async()=>({items:[]})},app:{search:async input=>{inputs.push(input);return{today:'2026-10-22',posts:[routine],truncated:false};}}});
 try{
  const r=await t.engine.process(event('heating-search','@뽀롱봇 난방 간혈적 공급 공지 보여줘'));
  assert.match(r.reply,/난방/);assert.match(r.reply,/post\/heating/);assert.equal(inputs[0].noticeScope,'ALL');
  t.ai.search=async()=>({query:'',category:'NOTICE',date:null});await t.engine.process(event('generic-notice','@뽀롱봇 공지 알려줘'));assert.equal(inputs[1].noticeScope,'SHORT');
  t.ai.search=async()=>({query:'난방',category:'NOTICE',date:null});await t.engine.process(event('explicit-short','@뽀롱봇 단기공고 중 난방 보여줘'));assert.equal(inputs[2].noticeScope,'SHORT');
 }finally{t.close();}
});
test('unmatched typo search falls back to public notice candidates and validates chosen IDs',async()=>{
 const inputs=[];const p={...post,id:'heating',title:'난방 간혈적 공급',noticeKind:'ROUTINE'};
 const t=setup({ai:{search:async()=>({query:'난방 간헐적',category:'NOTICE',date:null}),selectNotices:async({posts})=>{assert.deepEqual(posts.map(p=>p.id),['heating']);return{ids:['heating']};},answer:async()=>({items:[]})},app:{search:async input=>{inputs.push(input);return {today:'2026-10-22',posts:input.query?[]:[p,{...p,id:'hidden',hidden:true}],truncated:false};}}});
 try{
  assert.match((await t.engine.process(event('fuzzy-notice','@뽀롱봇 난방 간헐적 공급 공지 보여줘'))).reply,/post\/heating/);assert.equal(inputs[1].query,'');assert.equal(inputs[1].noticeScope,'ALL');
  t.ai.selectNotices=async()=>({ids:['invented']});const r=await t.engine.process(event('invalid-selection','@뽀롱봇 난방 공고'));assert.equal(r.code,'ai-selectNotices-response-invalid');assert.doesNotMatch(r.reply,/invented/);
 }finally{t.close();}
});

test('large original Base64 validates without regex stack overflow and rejects noncanonical input', () => {
  const image = {mime:'image/jpeg',base64:Buffer.alloc(4354825,255).toString('base64')};
  assert.doesNotThrow(()=>validateEvent(event('large','',{images:[image]})));
  for(const base64 of ['YQ','YQ==\n','YR==','!!!!']) {
    assert.throws(()=>validateEvent(event('bad','',{images:[{mime:'image/jpeg',base64}]})),/invalid-image/);
  }
});

test('explicit photo posting period survives complex body and suppresses repeated period question',async()=>{
 const published=[];
 const t=setup({ai:{describe:async()=>({text:'회의일 2026.10.21',bodyReadable:true,bodyComplex:true,noticePeriod:{start:'2026-10-22',end:'2026-10-28'}}),draft:async()=>({question:'공고를 언제부터 언제까지 게시할까요?',post:{...post,noticeStartDate:null,noticeEndDate:null}})},app:{publish:async(_k,p)=>{published.push(p);return{id:'photo-period'};}}});
 try{
  const r=await t.engine.process(event('photo-period','@뽀롱봇 공고등록',{images:[photo]}));
  assert.match(r.reply,/photo-period/);
  assert.equal(published[0].noticeStartDate,'2026-10-22');
  assert.equal(published[0].noticeEndDate,'2026-10-28');
  assert.equal(published[0].body,'자세한 사항은 사진을 참조하세요.');
 }finally{t.close();}
});

test('pporonga prefix accepts conversation and own registration without altering embedded mentions',async()=>{
 const {calledText,allowOwnEvent}=await import('../src/self-commands.mjs');
 assert.equal(calledText('뽀롱아 오늘소식'),'오늘소식');
 assert.equal(calledText('뽀롱아~ 안녕'),'안녕');
 assert.equal(calledText('뽀롱아, 공고등록'),'공고등록');
 assert.equal(calledText('뽀롱아오늘소식'),'오늘소식');
 assert.equal(calledText('나는 뽀롱아 라고 불러'),null);
 assert.equal(allowOwnEvent({text:'뽀롱아 공고등록',messageType:1},true,'뽀롱봇'),true);
 const t=setup();try{
  const r=await t.engine.process(event('alias-register','뽀롱아 공고등록',{images:[photo]}));
  assert.match(r.reply,/created1/);assert.equal(t.calls.publish,1);
 }finally{t.close();}
});

test('header-only period replaces incorrect voting dates from full-page analysis',async()=>{
 let n=0;
 const ai=createAI({}, {request:async()=>({message:{content:JSON.stringify(++n===1?{text:'투표 2029-10-14~15',bodyReadable:true,bodyComplex:true,noticePeriod:{start:'2029-10-14',end:'2029-10-15'}}:{label:'게시기간',start:'2026-10-29',end:'2026-11-04'})}})});
 const image={mime:'image/jpeg',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='};
 const r=await ai.describe(image);
 assert.equal(n,2);assert.deepEqual(r.noticePeriod,{start:'2026-10-29',end:'2026-11-04'});
});

test('all notice searches omit expired notices before AI and retain end date today',async()=>{
 const {filterNotices}=await import('../src/notices.mjs');
 const posts=[{id:'expired',category:'NOTICE',noticeEndDate:'2026-10-28'},{id:'today',category:'NOTICE',noticeEndDate:'2026-10-29'},{id:'later',category:'NOTICE',noticeEndDate:'2026-11-04'},{id:'food',category:'FOOD'}];
 for(const scope of ['all','short'])assert.deepEqual((await filterNotices(posts,scope,'2026-10-29')).map(p=>p.id),['today','later','food']);
});

test('readable header title survives generic draft title when body is complex',async()=>{
 const published=[];const t=setup({ai:{describe:async()=>({text:'복잡한 표',title:'주차차단기 설치를 위한 주민투표 결과 공고',shortTitle:'주차차단기 주민투표 결과',bodyReadable:false,bodyComplex:true,noticePeriod:{start:'2026-10-29',end:'2026-11-04'}}),draft:async()=>({post:{...post,title:'공고 안내'}})},app:{publish:async(_k,p)=>{published.push(p);return{id:'title-fixed'};}}});
 try{await t.engine.process(event('header-title','뽀롱아 공고등록',{images:[photo]}));assert.equal(published[0].title,'주차차단기 주민투표 결과');assert.equal(published[0].body,'자세한 사항은 사진을 참조하세요.');}finally{t.close();}
});

test('photo summary verification rejects swapped table rows and fails closed on outage',async()=>{
 for(const verified of [true,false,'outage']) {
  let saved;const t=setup({ai:{verifyBody:async({post: p,images})=>{assert.equal(p.body,post.body);assert.equal(images.length,1);if(verified==='outage')throw new Error('offline');return verified;}},app:{publish:async(_key,p)=>{saved=p;return{id:'verified'};}}});
  try{await t.engine.process(event('verify','@뽀롱봇 공고 등록',{images:[photo]}));assert.equal(saved.body,verified===true?post.body:'자세한 사항은 사진을 참조하세요.');}finally{t.close();}
 }
});

test('model cannot classify a short notice as routine without user request',async()=>{
 for(const [text,expected] of [['@뽀롱봇 공고 등록','SHORT']]){
  let saved;const t=setup({ai:{draft:async()=>({post:{...post,noticeKind:'ROUTINE'}})},app:{publish:async(_k,p)=>{saved=p;return{id:'classified'};}}});
  try{await t.engine.process(event('notice-classification',text,{images:[photo]}));assert.equal(saved?.noticeKind,expected);}finally{t.close();}
 }
});

test('food registration connects photo and asks weekday, then saves user weekday and location',async()=>{
 let saved;
 const t=setup({ai:{draft:async({requests})=>({post:{title:'달빛 생등심탕수',body:requests.some(x=>x.includes('어울림'))?'어울림 앞':'포장마차',category:'FOOD',scheduleType:'WEEKLY',weekdays:[0]}})},app:{publish:async(_k,p,images)=>{saved={p,images};return{id:'food-created'}}}});
 try{
  assert.equal(registrationIntent('먹거리 등록 되니?'),true);
  const first=await t.engine.process(event('food-start','뽀롱아 먹거리 등록 되니?',{images:[photo]}));
  assert.match(first.reply,/요일/); assert.equal(saved,undefined);
  const second=await t.engine.process(event('food-finish','@뽀롱봇 어울림 앞이고 매주 수요일이야'));
  assert.match(second.reply,/food-created/);assert.deepEqual(saved.p.weekdays,[2]);assert.match(saved.p.body,/어울림/);assert.equal(saved.images.length,1);
 }finally{t.close();}
});

test('long notice title uses photo short title or AI shortening and asks if shortening fails',async()=>{
 for(const mode of ['header','model','failure']){
  let saved;const t=setup({ai:{describe:async()=>({text:'공고',bodyReadable:true,bodyComplex:false,...(mode==='header'?{shortTitle:'주차차단기 설치 안내'}:{})}),draft:async()=>({post:{...post,title:'주차차단기 설치를 위한 주민 안내 공고'}}),shortenTitle:async()=>{if(mode==='failure')throw Error('unavailable');return '주차차단기 설치 안내';}},app:{publish:async(_k,p)=>{saved=p;return{id:'ok'};}}});
  try{const r=await t.engine.process(event('long-title','@뽀롱봇 공고 등록',{images:[photo]}));if(mode==='failure'){assert.match(r.reply,/15자/);assert.equal(saved,undefined);}else assert.equal(saved.title,'주차차단기 설치 안내');}finally{t.close();}
 }
});

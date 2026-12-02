import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, rm, mkdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Inbox, deliverOne, parseMessage } from '../src/mac-bridge.mjs';
import { KakaoSource, numericId } from '../src/mac-source.mjs';
import { originalURL, isPublicAddress, readLocalOriginal, resolvePhotos, inspectImage, MAX_IMAGE, MAX_TOTAL } from '../src/mac-media.mjs';

const room = '18497328562223036', sender = '6101118734436341752', id = '3956165960946077697';
const event = { id, roomId: room, senderId: sender, messageType: 1, text: '@뽀롱봇 중계 수신 테스트' };
const source = { rooms: [room], selfId: '162909104' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
const url = 'https://talk.kakaocdn.net/dna/one/two/signed/photo.png?credential=c&expires=123&signature=s';
const photo = (overrides = {}) => ({ messageType: 2, localFilePath: '', attachment: JSON.stringify({
  mt: 'image/png', s: png.length, w: 1, h: 1, k: 'one/two/resource/photo.png', url, ...overrides,
}) });

test('Int64 IDs stay exact and quoted user text is unchanged', () => {
  const text = 'literal "chat_id":18497328562223036';
  const raw = `{"log_id":${id},"chat_id":${room},"sender_id":${sender},"text":${JSON.stringify(text)}}`;
  assert.deepEqual(parseMessage(raw), { log_id: id, chat_id: room, sender_id: sender, text });
  for (const bad of ['1 OR 1=1', '-1', '1e3', '9223372036854775808', '0']) assert.throws(() => numericId(bad));
});

test('DB queries are room-scoped, self-excluding and return string IDs', async () => {
  const s = new KakaoSource('/unused', [room], source.selfId);
  let sql;
  s.query = async q => { sql = q; return [[id, room, sender, 1, event.text]]; };
  assert.deepEqual(await s.poll(room, '0'), [event]);
  assert.ok(sql.includes(`chatId=${room}`) && sql.includes(`authorId<>${source.selfId}`));
  assert.ok(sql.includes('CAST(logId AS TEXT)'));
  await assert.rejects(s.poll('123', '0'), /room-denied/);
  await assert.rejects(s.poll(room, '0 OR 1=1'), /invalid-numeric-id/);
});

test('deduplication, durable uncertainty, and payload scrubbing prevent repeat sends', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mac-inbox-test-'));
  const filename = path.join(dir, 'inbox.sqlite');
  let inbox = new Inbox(filename), sent = 0, posts = 0;
  try {
    inbox.accept(room, [event, event]);
    await assert.rejects(deliverOne({ inbox, source, processEvent: async () => { posts++; return { reply: 'test reply' }; },
      send: async () => { sent++; throw new Error('send-uncertain'); } }), /send-uncertain/);
    assert.deepEqual(inbox.counts().map(r => ({ ...r })), [{ status: 'uncertain', count: 1 }]);
    assert.equal(inbox.db.prepare('SELECT payload FROM inbox').get().payload, '{}');
    inbox.close(); inbox = new Inbox(filename);
    inbox.accept(room, [event]);
    assert.equal(await deliverOne({ inbox, source, processEvent: async () => { posts++; return { reply: 'duplicate' }; } }), false);
    assert.equal(sent, 1); assert.equal(posts, 1);
    assert.equal(inbox.cursor(room), id);
  } finally { inbox.close(); await rm(dir, { recursive: true, force: true }); }
});

test('processor failure stays pending; ignored/null and own/off-room events never send', async () => {
  for (const raw of [event, { ...event, senderId: source.selfId }, { ...event, roomId: '123' }]) {
    const inbox = new Inbox(':memory:');
    try {
      inbox.accept(raw.roomId, [raw]);
      let posts = 0, sends = 0;
      const post = async () => { posts++; throw new Error('processing-unavailable'); };
      const send = async () => sends++;
      if (raw === event) {
        await assert.rejects(deliverOne({ inbox, source, processEvent: post, send }), /processing-unavailable/);
        assert.ok(inbox.pending());
        await deliverOne({ inbox, source, processEvent: async () => ({ ignored: true, reply: 'must not send' }), send });
      } else await deliverOne({ inbox, source, processEvent: post, send });
      assert.equal(sends, 0); assert.equal(posts, raw === event ? 1 : 0);
    } finally { inbox.close(); }
  }
  for (const result of [{ reply: null }, { ignored: true }, { reply: '' }]) {
    const inbox = new Inbox(':memory:');
    try { inbox.accept(room, [event]); await deliverOne({ inbox, source, processEvent: async () => result, send: async () => assert.fail('unexpected send') }); }
    finally { inbox.close(); }
  }
});

test('concurrent delivery workers cannot send the same event twice', async () => {
  const inbox = new Inbox(':memory:');
  inbox.accept(room, [event]);
  let sends = 0;
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  let posts = 0;
  const post = async () => { if (++posts === 2) release(); await barrier; return { reply: 'once' }; };
  try {
    await Promise.all([1, 2].map(() => deliverOne({ inbox, source, processEvent: post, send: async () => { sends++; } })));
    assert.equal(sends, 1);
  } finally { inbox.close(); }
});

test('direct engine callback receives string IDs and original Base64 without an HTTP hop', async () => {
  const inbox = new Inbox(':memory:');
  inbox.accept(room, [{ ...event, messageType: 2 }]);
  let received, sends = 0;
  try {
    await deliverOne({ inbox, source: { ...source, photo: async () => [photo()] },
      media: rows => resolvePhotos(rows, { download: async () => png }),
      processEvent: async payload => { received = payload; return { reply: 'test reply' }; },
      send: async (e, reply) => { sends++; assert.equal(e.roomId, room); assert.equal(reply, 'test reply'); } });
    assert.deepEqual(received, { id, roomId: room, senderId: sender, text: event.text,
      images: [{ mime: 'image/png', base64: png.toString('base64') }] });
    assert.equal(sends, 1); assert.equal(inbox.pending(), undefined);
  } finally { inbox.close(); }
});

test('only validated original Kakao CDN URLs and public DNS answers are eligible', () => {
  assert.equal(originalURL(url).hostname, 'talk.kakaocdn.net');
  for (const bad of ['file:///etc/passwd', url.replace('https:', 'http:'), url.replace('talk.kakaocdn.net', 'evil.test'),
    url.replace('/dna/', '/anything/'), url + '&convert=resize', url + '&signature=again', url.replace('https://', 'https://user:pass@')]) assert.throws(() => originalURL(bad));
  for (const addr of ['127.0.0.1', '10.0.0.1', '100.92.167.33', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fc00::1', '2001:db8::1']) assert.equal(isPublicAddress(addr), false);
  assert.equal(isPublicAddress('8.8.8.8'), true);
});

test('original bytes match metadata and limits; invalid photos never reach the engine', async () => {
  const jpeg = Buffer.from('ffd8ffc0000b080001000101011100ffd9', 'hex');
  const alias = await resolvePhotos([photo({ mt:'image/jpg', s:jpeg.length })], { download:async()=>jpeg });
  assert.equal(alias.images[0].mime,'image/jpeg');
  await assert.rejects(resolvePhotos([photo({ mt:'image/jpg' })], { download:async()=>png }), /media-original-mismatch/);
  assert.deepEqual(inspectImage(png), { mime: 'image/png', width: 1, height: 1, bytes: png.length });
  const options = { download: async () => png };
  const result = await resolvePhotos([photo()], options);
  assert.equal(result.images[0].base64, png.toString('base64'));
  await assert.rejects(resolvePhotos([photo({ w: 2 })], options), /media-original-mismatch/);
  await assert.rejects(resolvePhotos([photo({ s: MAX_IMAGE + 1 })], options), /media-metadata-invalid/);
  await assert.rejects(resolvePhotos(Array(7).fill(photo()), options), /media-count-invalid/);
  await assert.rejects(resolvePhotos([photo({ url: 'https://evil.test/x' })], options), /media-url-denied/);
  await assert.rejects(resolvePhotos([photo({ k: 'other/room/resource/photo.png' })], options), /media-resource-mismatch/);
  assert.throws(() => inspectImage(Buffer.from('not an image')), /media-format-invalid/);
  const largeMeta = Array(3).fill(photo({ s: MAX_TOTAL / 2 }));
  await assert.rejects(resolvePhotos(largeMeta, { download: async () => assert.fail('oversized set fetched') }), /media-total-too-large/);
  const inbox = new Inbox(':memory:');
  try {
    inbox.accept(room, [{ ...event, messageType: 2 }]);
    await assert.rejects(deliverOne({ inbox, source: { ...source, photo: async () => [photo({ w: 2 })] },
      media: rows => resolvePhotos(rows, options), processEvent: async () => assert.fail('invalid media posted') }), /media-original-mismatch/);
    assert.equal(inbox.pending(), undefined);
  } finally { inbox.close(); }
});

test('local image paths cannot escape approved roots or follow symlinks', async () => {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mac-media-test-')));
  try {
    const root = path.join(dir, 'allowed'); await mkdir(root);
    const file = path.join(root, 'photo.png'); await writeFile(file, png);
    assert.deepEqual(await readLocalOriginal(file, [root], png.length), png);
    const outside = path.join(dir, 'outside.png'); await writeFile(outside, png);
    const link = path.join(root, 'link.png'); await symlink(outside, link);
    await assert.rejects(readLocalOriginal(outside, [root], png.length), /media-path-denied/);
    await assert.rejects(readLocalOriginal(link, [root], png.length), /media-path-denied/);
    await assert.rejects(readLocalOriginal(file, [root], png.length - 1), /media-local-size-invalid/);
    await assert.rejects(readLocalOriginal('file://' + file, [root], png.length), /media-path-denied/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('own-account receive mode admits tagged commands and photos but excludes reply echoes', async () => {
  const ownSource = new KakaoSource('/unused', [room], source.selfId, { allowSelfCommands: true });
  let sql;
  ownSource.query = async q => { sql = q; return [[id, room, source.selfId, 1, '@뽀롱봇 질문']]; };
  await ownSource.poll(room, '0');
  assert.ok(!sql.includes('authorId<>'));
  for (const [messageType, text, expected] of [[1, '@뽀롱봇 질문', 1], [1, '일반 대화', 0],
    [1, '[뽀롱봇]\n@뽀롱봇 질문을 보내세요', 0], [1, '@뽀롱봇아 질문', 0], [2, '', 1]]) {
    const inbox = new Inbox(':memory:');
    let processed = 0;
    try {
      inbox.accept(room, [{ ...event, senderId: source.selfId, messageType, text }]);
      await deliverOne({ inbox, source: { ...ownSource, photo: async () => [] }, media: async () => ({ images: [] }),
        processEvent: async () => { processed++; return { ignored: true }; }, send: async () => assert.fail('unexpected send') });
      assert.equal(processed, expected);
    } finally { inbox.close(); }
  }
});

test('photo reply references preserve full Int64 IDs and only query the same allowed room', async () => {
  const { replyReference } = await import('../src/mac-source.mjs');
  assert.deepEqual(replyReference(`{"scope":3,"threadId":${id}}`), {replyToId:id});
  assert.deepEqual(replyReference('{"scope":3,"threadId":"1 OR 1=1"}'), {replyInvalid:true});
  assert.deepEqual(replyReference('{"scope":3}'), {replyInvalid:true});
  assert.deepEqual(replyReference('{"scope":1,"threadId":"123"}'), {});
  const s=new KakaoSource('/unused',[room],source.selfId);
  let sql;
  s.query=async q=>{sql=q;return [[2,photo().attachment,'','','']];};
  const raw={...event,id:'3956329527394820097',replyToId:id};
  assert.equal((await s.replyPhoto(raw)).length,1);
  assert.ok(sql.includes(`chatId=${room}`) && sql.includes(`logId=${id}`) && sql.includes('type=2'));
  assert.ok(!sql.includes('authorId<>')); // Explicit reply may select another sender.
  await assert.rejects(s.replyPhoto({...raw,roomId:'123'}),/room-denied/);
  await assert.rejects(s.replyPhoto({...raw,replyToId:'1 OR 1=1'}),/invalid-numeric-id/);
  assert.deepEqual(await s.replyPhoto({...raw,replyToId:raw.id}),[]);
});

test('explicit registration reply uses original validated media and missing photos never fall back to cached images',async()=>{
  for(const mode of ['ok','missing','invalid','denied','food']) {
    const inbox=new Inbox(':memory:');
    const raw={...event,id:'3956329527394820097',text:mode==='food'?'뽀롱아 먹거리 등록해줘':'@뽀롱봇 공고등록',replyToId:id};
    if(mode==='invalid'){delete raw.replyToId;raw.replyInvalid=true;}
    inbox.accept(room,[raw]);
    let processed=0, sent=0;
    try {
      await deliverOne({inbox,source:{...source,botName:'뽀롱봇',replyPhoto:async()=>mode==='missing'?[]:[photo(mode==='denied'?{url:'https://evil.test/photo.jpg'}:{})]},
        media:rows=>resolvePhotos(rows,{download:async()=>png}),
        processEvent:async payload=>{processed++;assert.equal(payload.replyPhotoId,id);assert.equal(payload.senderId,sender);assert.equal(payload.images.length,1);return {reply:'등록 보완 질문'};},
        send:async(_e,reply)=>{sent++;if(!['ok','food'].includes(mode))assert.match(reply,/원본 사진.*다시/);}});
      assert.equal(processed,['ok','food'].includes(mode)?1:0);assert.equal(sent,1);
    } finally{inbox.close();}
  }
});

test('reply references in ordinary chat do not read original photos',async()=>{
  const inbox=new Inbox(':memory:');
  try{
    inbox.accept(room,[{...event,text:'@뽀롱봇 장터가 뭐야?',replyToId:id}]);
    await deliverOne({inbox,source:{...source,replyPhoto:async()=>assert.fail('not a registration command')},processEvent:async()=>({reply:null})});
  }finally{inbox.close();}
});

test('send confirmation returns the exact persisted message ID and ambiguous matches are never retried',async()=>{
 const s=new KakaoSource('/usr/bin/true',[room],source.selfId,{allowSelfCommands:true});
 s.assertPolicy=async()=>{};s.latest=async()=> '1';
 const reply='게시 기간을 알려주세요.';
 s.query=async sql=>{assert.ok(sql.includes('CAST(logId AS TEXT), message'));return [[id,reply]];};
 assert.equal(await s.send(event,reply),id);
 let queries=0;
 s.query=async()=>{queries++;return [[id,reply],['3956165960946077698',reply]];};
 await assert.rejects(s.send(event,reply),/send-uncertain/);assert.equal(queries,1);
});

test('enabling own-account commands never replays old own requests behind a stale cursor',async()=>{
 const s=new KakaoSource('/unused',[room],source.selfId,{allowSelfCommands:true});s.ownCommandFloor.set(room,'200');let sql;
 s.query=async q=>{sql=q;return [];};await s.poll(room,'10');
 assert.ok(sql.includes(`AND (authorId<>${source.selfId} OR logId>200)`));
 const inbox=new Inbox(':memory:');let processed=0,sent=0;
 try{
  inbox.accept(room,[{...event,id:'100',senderId:source.selfId,text:'@뽀롱봇 오늘소식'},
    {...event,id:'201',senderId:source.selfId,text:'@뽀롱봇 오늘소식'},
    {...event,id:'202',senderId:source.selfId,text:'[뽀롱봇]\n@뽀롱봇 오늘소식'}]);
  const run=()=>deliverOne({inbox,source:s,processEvent:async()=>{processed++;return{reply:'조회 결과'};},send:async()=>{sent++;return '300';}});
  await run();assert.equal(processed,0);await run();assert.equal(processed,1);await run();assert.equal(processed,1);assert.equal(sent,1);
 }finally{inbox.close();}
});

test('restart discards every old ordinary request regardless of account and retains welcome/uncertain records',()=>{
 const inbox=new Inbox(':memory:');
 try{
  inbox.accept(room,[{...event,id:'100',senderId:source.selfId},{...event,id:'101',senderId:sender},
   {...event,id:'102',messageType:0,senderId:'0'},{...event,id:'103',senderId:sender}]);
  inbox.claimSend(`${room}:103`);
  assert.equal(inbox.discardRequestsOnRestart(),2);
  const records=inbox.db.prepare('SELECT id,status,payload FROM inbox ORDER BY id').all();
  assert.deepEqual(records.map(r=>r.status),['skipped-restart','skipped-restart','pending','uncertain']);
  assert.equal(records[0].payload,'{}');assert.equal(records[1].payload,'{}');
  inbox.setCursor(room,'200');assert.equal(inbox.cursor(room),'200');
 }finally{inbox.close();}
});

test('prefix-free bot output cannot become a new command, even when it begins with a mention',async()=>{
 const inbox=new Inbox(':memory:');const ownSource={...source,allowSelfCommands:true,botName:'뽀롱봇'};
 let calls=0,sends=0;
 const output='@뽀롱봇 오늘일정';
 try{
  inbox.accept(room,[{...event,id:'500',senderId:source.selfId,text:'@뽀롱봇 안녕'}]);
  await deliverOne({inbox,source:ownSource,processEvent:async()=>{calls++;return{reply:output};},send:async()=>{sends++;return '501';}});
  inbox.accept(room,[{...event,id:'501',senderId:source.selfId,text:output}]);
  await deliverOne({inbox,source:ownSource,processEvent:async()=>assert.fail('bot output was treated as input')});
  assert.equal(calls,1);assert.equal(sends,1);
  // If UI send acknowledgement was lost, its reserved fingerprint still blocks feedback.
  inbox.prepareOutgoing(room,output+' 다시');
  assert.equal(inbox.isOutgoing({...event,id:'502',senderId:source.selfId,text:output+' 다시'},source.selfId),true);
  assert.equal(inbox.isOutgoing({...event,id:'503',senderId:sender,text:output},source.selfId),false);
 }finally{inbox.close();}
});

test('general bot reply attaches the original and at most 30 same-room messages before the answer',async()=>{
 const s=new KakaoSource('/unused',[room],source.selfId);let reads=0;
 s.query=async sql=>{reads++;assert.ok(sql.includes(`chatId=${room}`));if(reads===1){assert.ok(sql.includes(`authorId=${source.selfId}`));return [['앞서 보낸 봇 답변']];}
 assert.ok(sql.includes('logId<4000000000000000000')&&sql.includes('LIMIT 30')&&sql.includes('SUBSTR(message,1,500)'));
 return Array.from({length:30},(_,i)=>[i===29?source.selfId:sender,i===0?2:1,`대화-${i}`]);};
 const context=await s.botReplyContext({...event,id:'4000000000000000000',replyToId:id});
 assert.equal(context.botReply.text,'앞서 보낸 봇 답변');assert.equal(context.roomContext.length,30);
 assert.equal(context.roomContext[0].speaker,'bot');assert.equal(context.roomContext[29].text,'[사진]');
 assert.ok(context.roomContext.every(m=>!Object.values(m).includes(sender)));
 await assert.rejects(s.botReplyContext({...event,roomId:'123',replyToId:id}),/room-denied/);
});

test('reply to a confirmed general bot message works without a tag and is not mistaken for a photo',async()=>{
 const inbox=new Inbox(':memory:');let processed=0;
 const ownSource={...source,allowSelfCommands:true,botName:'뽀롱봇',botReplyContext:async raw=>({botReply:{id:raw.replyToId,text:'이전 답변'},roomContext:[{speaker:'bot',text:'이전 답변'}]}),replyPhoto:async()=>assert.fail('not a photo reply')};
 try{
  const token=inbox.prepareOutgoing(room,'이전 답변');inbox.confirmOutgoing(token,'200');
  inbox.accept(room,[{...event,id:'201',senderId:source.selfId,text:'나도 반가워!',replyToId:'200'}]);
  await deliverOne({inbox,source:ownSource,processEvent:async e=>{processed++;assert.equal(e.botReply.id,'200');assert.equal(e.roomContext.length,1);return{reply:'대화 계속'};},send:async()=> '202'});
  assert.equal(processed,1);
  const reg=inbox.prepareOutgoing(room,'게시기간은?','registration-question');inbox.confirmOutgoing(reg,'203');
  assert.equal(inbox.sentReplyKind(room,'203'),'registration-question');
  inbox.accept(room,[{...event,id:'204',senderId:source.selfId,text:'취소',replyToId:'203'}]);
  await deliverOne({inbox,source:ownSource,processEvent:async()=>assert.fail('expired registration not a general reply')});
 }finally{inbox.close();}
});

test('send failure diagnostics expose only fixed reason codes and never raw stderr',async()=>{
 const {sendFailureCode}=await import('../src/mac-source.mjs');
 assert.equal(sendFailureCode({stderr:'Chat private name not found in the chat list'}),'send-uncertain-window');
 assert.equal(sendFailureCode({stderr:'Accessibility not trusted secret details'}),'send-uncertain-permission');
 assert.equal(sendFailureCode({killed:true}),'send-uncertain-timeout');
 assert.equal(sendFailureCode({stderr:'unknown private message text'}),'send-uncertain-cli');
 assert.equal(sendFailureCode({stderr:'Target input contains an unsent draft'}),'send-uncertain-draft');
 assert.equal(sendFailureCode({stdout:'Input text verification failed before Return'}),'send-uncertain-input');
});

test('slow Kakao DB acknowledgement is checked longer without sending the message again',async()=>{
 let polls=0,waits=0;
 const s=new KakaoSource('/usr/bin/true',[room],source.selfId,{wait:async()=>{waits++;}});
 s.assertPolicy=async()=>{};s.latest=async()=> '1';
 s.query=async()=>{polls++;return polls<8?[]:[[id,'지연 반영된 답변']];};
 assert.equal(await s.send(event,'지연 반영된 답변'),id);assert.equal(polls,8);assert.equal(waits,7);
});

test('input fallback diagnostics retain AX codes only, never clipboard or message text',async()=>{
 const {reportInputDiagnostic}=await import('../src/mac-source.mjs');
 const logs=[],previous=console.error;console.error=x=>logs.push(JSON.parse(x));
 try{reportInputDiagnostic('private message\nbridge-input-diagnostic ax=-25205 capability=0 settable=0 trusted=1\nsecret');reportInputDiagnostic('unstructured secret');}
 finally{console.error=previous;}
 assert.equal(logs.length,1);assert.equal(logs[0].ax,-25205);assert.equal(logs[0].trusted,true);assert.equal(logs[0].settable,false);assert.ok(!JSON.stringify(logs).includes('secret'));
});

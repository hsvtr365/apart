import { createHash } from 'node:crypto';
import { createDailyNews } from './daily-news.mjs';
import { claimsCurrentWeather } from './knowledge.mjs';
import { AutomaticQueue } from './automatic-queue.mjs';
import { registrationIntent } from './registration-commands.mjs';
import { isCalled, calledText } from './self-commands.mjs';
import { createWelcome } from './welcome.mjs';
import { allowOwnEvent } from './self-commands.mjs';
import { mkdirSync, chmodSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KakaoSource, numericId } from './mac-source.mjs';
import { resolvePhotos, MediaError } from './mac-media.mjs';
import { createAI } from './ai.mjs';
import { createApp } from './app.mjs';
import { createEngine } from './engine.mjs';
import { openStore } from './store.mjs';
import { SiteTunnel } from './tunnel.mjs';
import { acquireLock } from './process-lock.mjs';
import { BotError } from './errors.mjs';
export { parseMessage } from './mac-source.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const CODES = new Set(['kakao-db-unavailable', 'send-policy-unavailable', 'send-policy-mismatch', 'send-uncertain', 'invalid-reply',
  'macOS-required', 'configure-rooms', 'invalid-numeric-id', 'bridge-stopping', 'send-uncertain-timeout', 'send-uncertain-permission', 'send-uncertain-window', 'send-uncertain-policy', 'send-uncertain-cli', 'send-uncertain-draft', 'send-uncertain-input', 'send-uncertain-ack-ambiguous', 'send-uncertain-ack-missing']);
const codeOf = e => e instanceof MediaError || e instanceof BotError ? e.code : CODES.has(e?.message) ? e.message : 'bridge-internal-error';

export class Inbox {
  constructor(filename) {
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending');
      CREATE TABLE IF NOT EXISTS room_cursor (room TEXT PRIMARY KEY, logid TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outgoing (room TEXT NOT NULL, message_id TEXT, fingerprint TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS outgoing_message ON outgoing(room,message_id);`);
    if (!this.db.prepare('PRAGMA table_info(outgoing)').all().some(c=>c.name==='kind')) this.db.exec("ALTER TABLE outgoing ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'");
  }
  prepareOutgoing(room, text, kind = 'general') {
    return this.db.prepare('INSERT INTO outgoing(room,fingerprint,created,kind) VALUES(?,?,?,?)').run(room,createHash('sha256').update(text).digest('hex'),Date.now(),kind).lastInsertRowid;
  }
  confirmOutgoing(token, id) {
    if (typeof id === 'string') this.db.prepare('UPDATE outgoing SET message_id=? WHERE rowid=?').run(id,token);
  }
  sentReplyKind(room, id) {
    return this.db.prepare('SELECT kind FROM outgoing WHERE room=? AND message_id=? ORDER BY rowid DESC LIMIT 1').get(room,id)?.kind;
  }
  isOutgoing(event, selfId) {
    if (event.senderId !== selfId || typeof event.text !== 'string') return false;
    return !!this.db.prepare('SELECT 1 FROM outgoing WHERE room=? AND (message_id=? OR (message_id IS NULL AND fingerprint=? AND created>=?)) LIMIT 1')
      .get(event.roomId,event.id,createHash('sha256').update(event.text).digest('hex'),Date.now()-120000);
  }
  cursor(room) { return this.db.prepare('SELECT logid FROM room_cursor WHERE room=?').get(room)?.logid; }
  setCursor(room, id) { this.db.prepare('INSERT OR REPLACE INTO room_cursor VALUES(?,?)').run(room, id); }
  accept(room, events) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const event of events) {
        this.db.prepare('INSERT OR IGNORE INTO inbox(id,payload) VALUES(?,?)').run(`${room}:${event.id}`, JSON.stringify({ ...event, receivedAt: event.receivedAt ?? Date.now() }));
        this.setCursor(room, event.id);
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  discardRequestsOnRestart() {
    // Keep welcome events and completed/uncertain audit records. Never replay
    // a previous process's ordinary request or publish attempt automatically.
    return this.db.prepare("UPDATE inbox SET status='skipped-restart',payload='{}' WHERE status='pending' AND COALESCE(json_extract(payload,'$.messageType'),-1)<>0").run().changes;
  }
  pendingRows() { return this.db.prepare("SELECT * FROM inbox WHERE status='pending' ORDER BY rowid LIMIT 100").all(); }
  claimMany(ids) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const id of ids) if (!this.claimSend(id)) { this.db.exec('ROLLBACK'); return false; }
      this.db.exec('COMMIT'); return true;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  pending() { return this.db.prepare("SELECT * FROM inbox WHERE status='pending' ORDER BY rowid LIMIT 1").get(); }
  finish(id, status) {
    this.db.prepare('UPDATE inbox SET status=?,payload=? WHERE id=?').run(status, '{}', id);
  }
  claimSend(id) {
    return this.db.prepare("UPDATE inbox SET status='uncertain',payload='{}' WHERE id=? AND status='pending'").run(id).changes === 1;
  }
  counts() { return this.db.prepare('SELECT status,COUNT(*) AS count FROM inbox GROUP BY status').all(); }
  close() { this.db.close(); }
}

export async function deliverOne({ inbox, source, processEvent, send = (e, reply) => source.send(e, reply), media = resolvePhotos, welcome, automaticQueue, acceptsReply = () => false, recordSent = () => {} }) {
  const row = inbox.pending();
  if (!row) return false;
  const raw = JSON.parse(row.payload);
  const trackedSend = async (event, reply, result) => {
    const token=inbox.prepareOutgoing(event.roomId,reply,result?.awaitingReply ? 'registration-question' : 'general');
    const id=await send(event,reply);
    inbox.confirmOutgoing(token,id);
    return id;
  };
  if (inbox.isOutgoing(raw,source.selfId)) { inbox.finish(row.id,'ignored'); return true; }

  if (source.rooms.includes(raw.roomId) && raw.messageType === 0 && welcome) {
    const result = await welcome.process(raw, inbox.pendingRows().map(p => JSON.parse(p.payload)));
    if (result.waiting) return false;
    const ids = result.batchIds || [row.id];
    if (result.ignored || !result.reply) { for (const id of ids) inbox.finish(id, 'ignored'); return true; }
    if (typeof result.reply !== 'string' || result.reply.length > 280) throw new Error('invalid-reply');
    if (automaticQueue) {
      // Queue first, then finish reception. A crash between these steps is deduped.
      automaticQueue.enqueue({ id: JSON.stringify(ids), roomId: raw.roomId, kind: 'welcome', text: result.reply, members: result.members || [] });
      for (const id of ids) inbox.finish(id, 'done');
      return true;
    }
    if (!inbox.claimMany(ids)) return true;
    await trackedSend({ id:raw.id, roomId:raw.roomId, senderId:raw.senderId, kind:'welcome' }, result.reply);
    for (const id of ids) inbox.finish(id, 'done');
    return true;
  }
  let contextualReply;
  if (source.rooms.includes(raw.roomId) && raw.messageType===1 && raw.replyToId && !raw.replyInvalid
    && inbox.sentReplyKind(raw.roomId,raw.replyToId)==='general') {
    contextualReply = await source.botReplyContext(raw);
  }
  const ownFloor = source.ownCommandFloor?.get(raw.roomId);
  if (raw.senderId === source.selfId && ownFloor !== undefined && /^[1-9][0-9]*$/.test(raw.id) && BigInt(raw.id) <= BigInt(ownFloor)) {
    inbox.finish(row.id, 'ignored'); return true;
  }
  if (!source.rooms.includes(raw.roomId) || (raw.senderId === source.selfId && !allowOwnEvent(raw, source.allowSelfCommands, source.botName) && !(source.allowSelfCommands && (acceptsReply(raw) || contextualReply))) || ![1, 2, 27].includes(raw.messageType)) {
    inbox.finish(row.id, 'ignored'); return true;
  }
  if (raw.messageType === 27) {
    inbox.finish(row.id, 'blocked'); throw new MediaError('media-album-schema-unverified');
  }
  if (typeof raw.text !== 'string' || raw.text.length > 3000) {
    inbox.finish(row.id, 'blocked'); throw new MediaError('event-text-invalid');
  }
  let images = [];
  if (raw.messageType === 2) {
    try { ({ images } = await media(await source.photo(raw))); }
    catch (e) {
      if (e instanceof MediaError && !e.retryable) inbox.finish(row.id, 'blocked');
      throw e;
    }
  }
  let replyPhotoId, photoReplyError;
  const replyRegistration = !contextualReply && !acceptsReply(raw) && raw.messageType === 1 && (raw.replyToId || raw.replyInvalid)
    && isCalled(raw.text, source.botName) && registrationIntent(calledText(raw.text, source.botName));
  if (replyRegistration) {
    try {
      if (raw.replyInvalid) throw new MediaError('reply-reference-invalid');
      const rows = await source.replyPhoto(raw);
      if (!rows.length) throw new MediaError('reply-photo-unavailable');
      ({ images } = await media(rows));
      replyPhotoId = raw.replyToId;
    } catch (error) {
      if (!(error instanceof MediaError) || error.retryable) throw error;
      photoReplyError = '답장한 원본 사진을 확인하거나 가져올 수 없습니다. 등록할 사진을 다시 올린 뒤 등록을 요청해주세요.';
    }
  }
  const event = { id: raw.id, roomId: raw.roomId, senderId: raw.senderId, text: raw.text, images,
    ...(replyPhotoId ? { replyPhotoId } : {}), ...(raw.replyToId ? { replyToId: raw.replyToId } : {}), ...(contextualReply || {}) };
  const result = photoReplyError ? { reply: photoReplyError } : await processEvent(event);
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('invalid-reply');
  if (result.ignored === true || result.reply == null || result.reply === '') {
    inbox.finish(row.id, 'done'); return true;
  }
  if (typeof result.reply !== 'string' || result.reply.length > 10000) {
    inbox.finish(row.id, 'blocked'); throw new Error('invalid-reply');
  }
  // Persist before the UI side effect. Uncertain sends are never retried.
  if (!inbox.claimSend(row.id)) return true;
  const messageId = await trackedSend(event, result.reply, result);
  recordSent(event, result, messageId);
  inbox.finish(row.id, 'done');
  return true;
}

export async function main(env = process.env) {
  if (process.platform !== 'darwin') throw new Error('macOS-required');
  const rooms = (env.ALLOWED_ROOM_IDS || '').split(',').filter(Boolean).map(numericId);
  if (!rooms.length || new Set(rooms).size !== rooms.length) throw new Error('configure-rooms');
  const source = new KakaoSource(env.KAKAOCLI_BIN || 'kakaocli', rooms, env.BOT_SENDER_ID, {
    allowSelfCommands: env.ALLOW_SELF_COMMANDS === 'true', botName: env.BOT_NAME || '뽀롱봇',
  });
  await source.assertPolicy();
  const dir = path.resolve(env.MAC_STATE_DIR || './data/mac');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const checkOnly = process.argv.includes('--check');
  const releaseLock = checkOnly ? () => {} : acquireLock(path.join(dir, 'bot.lock'));
  const filename = path.join(dir, 'mac-inbox.sqlite');
  const previousMask = process.umask(0o077);
  const inbox = new Inbox(filename);
  process.umask(previousMask);
  chmodSync(filename, 0o600);
  let stopped = false;
  const abort = new AbortController();
  let store, engine, welcome, automaticQueue;
  const tunnel = new SiteTunnel({ port: Number(env.SITE_TUNNEL_PORT || 28006) });
  const stop = () => { stopped = true; abort.abort(); };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
  let automaticRetryAt = 0;
  let lastError = '', lastLoggedAt = 0, nextDeliveryAt = 0, failures = 0, lastSentAt = 0, tunnelWarningAt = 0;
  try {
    const app = createApp(env, { signal: abort.signal });
    store = openStore(path.join(dir, 'engine'));
    automaticQueue = new AutomaticQueue(path.join(dir, 'automatic-outbox.sqlite'));
    const ai = createAI(env, { signal: abort.signal });
    engine = createEngine({ env, ai, app, store });
    const dailyNews = createDailyNews({ env, queue: automaticQueue,
      build: ({roomId,date}) => engine.process({ id: `daily-news:${date}:${Date.now()}`, roomId,
        senderId: 'automatic-daily-news', text: `@${env.BOT_NAME || '뽀롱봇'} 오늘소식` }),
    });
    // A previous self-excluding cursor may be far behind the newest own posts.
    // Opt-in own-account testing starts NOW, not by replaying those old commands.
    if (source.allowSelfCommands) for (const room of rooms) source.ownCommandFloor.set(room, await source.latest(room, true));
    const welcomeBaseline = new Map();
    // Every profile starts at the current room head. Only newly arriving requests
    // may cause replies; saved welcome outbox entries are handled separately.
    for (const room of rooms) welcomeBaseline.set(room, await source.latest(room));
    welcome = createWelcome({ env, ai, store, startupCursors: welcomeBaseline });
    if (!checkOnly) {
      inbox.discardRequestsOnRestart();
      automaticQueue.discardOnRestart();
      for (const room of rooms) inbox.setCursor(room, welcomeBaseline.get(room));
    }
    console.log(JSON.stringify({ event: 'mac-bot-ready', rooms, selfId: source.selfId, appConfigured: app.configured,
      model: env.GEMMA_MODEL || 'gemma4:26b', qwenEnabled: false, allowSelfCommands: source.allowSelfCommands, welcomeEnabled: welcome.enabled }));
    if (checkOnly) {
      console.log(JSON.stringify({ event: 'inbox-status', counts: inbox.counts(), publications: store.counts(), automatic: automaticQueue.counts() })); return;
    }
    while (!stopped) {
      try {
        const tunnelReady = await tunnel.ensure();
        if (!tunnelReady && Date.now() - tunnelWarningAt > 60_000) {
          console.error(JSON.stringify({ event: 'bridge-attention', code: 'tunnel-unavailable' })); tunnelWarningAt = Date.now();
        }
        for (const room of rooms) {
          const events = await source.poll(room, inbox.cursor(room));
          for (const event of events) welcome.observe(event);
          inbox.accept(room, events);
          if (events.length) console.log(JSON.stringify({ event: 'captured', roomId: room, count: events.length }));
        }
        if (Date.now() >= nextDeliveryAt) {
          const didWork = await deliverOne({ inbox, source, welcome, automaticQueue, acceptsReply: engine.acceptsReply, recordSent: engine.recordSent, processEvent: async event => {
            const result = await engine.process(event);
            if (result.code) console.error(JSON.stringify({ event: 'bot-attention', code: result.code }));
            return result;
          }, send: async (event, reply) => {
            if (stopped) throw new Error('bridge-stopping');
            await sleep(Math.max(0, 2000 - (Date.now() - lastSentAt)));
            const messageId = await source.send(event, reply);
            lastSentAt = Date.now();
            return messageId;
          } });
          for (const result of await dailyNews.tick()) console.log(JSON.stringify({event:result.queued?'daily-news-queued':'daily-news-unavailable',roomId:result.roomId}));
          const automaticSent = Date.now() >= automaticRetryAt && await automaticQueue.flush({ rooms,
            renderWelcome: async members => {
              const reply = await ai.welcome({ botName: env.BOT_NAME || '뽀롱봇', names: members.slice(0,5).map(m=>m.name),
                additionalMembers: Math.max(0,members.length-5), roomDescription: '새로 참여한 아파트 이웃들을 한 번에 함께 환영', topics: [], recentGreetings: [] });
              const clean = typeof reply==='string' ? reply.replace(/https?:\/\/\S+/g,'').replace(/[*_`#]/g,'').trim().slice(0,280) : '';
              if (!clean || claimsCurrentWeather(clean)) throw new BotError('ai-response-invalid');
              return clean;
            },
            beforeSend: async () => {
              if (stopped) throw new Error('bridge-stopping');
              await sleep(Math.max(0, 2000 - (Date.now() - lastSentAt)));
              if (stopped) throw new Error('bridge-stopping');
            },
            send: async (event, reply) => { const token=inbox.prepareOutgoing(event.roomId,reply); const id=await source.send(event,reply); inbox.confirmOutgoing(token,id); lastSentAt = Date.now(); },
          }).catch(error => { automaticRetryAt = Date.now()+60_000; console.error(JSON.stringify({event:'automatic-attention',code:codeOf(error)})); return false; });
          if (automaticSent) console.log(JSON.stringify({ event: 'automatic-delivery-complete' }));
          if (didWork) console.log(JSON.stringify({ event: 'delivery-complete' }));
          failures = 0; lastError = '';
        }
      } catch (e) {
        const code = codeOf(e);
        failures++;
        nextDeliveryAt = Date.now() + Math.min(60_000, 2000 * 2 ** Math.min(failures, 5));
        if (code !== lastError || Date.now() - lastLoggedAt > 60_000) {
          console.error(JSON.stringify({ event: 'bridge-attention', code }));
          lastError = code; lastLoggedAt = Date.now();
        }
      }
      if (!stopped) await sleep(2000);
    }
  } finally {
    console.log(JSON.stringify({ event: 'bridge-stopped', counts: inbox.counts() }));
    abort.abort();
    await tunnel.close();
    welcome?.close(); engine?.close(); automaticQueue?.close(); store?.close();
    inbox.close();
    releaseLock();
    process.removeListener('SIGTERM', stop); process.removeListener('SIGINT', stop);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(JSON.stringify({ event: 'bridge-start-failed', code: codeOf(e) })); process.exitCode = 1; });
}

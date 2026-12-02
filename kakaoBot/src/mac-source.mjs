import { withSendLock } from './send-lock.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);
export function numericId(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) throw new Error('invalid-numeric-id');
  return value;
}
export function parseMessage(line) {
  return JSON.parse(line, (key, value, context) => {
    if (['log_id', 'chat_id', 'sender_id'].includes(key)) return numericId(typeof value === 'number' ? context.source : value);
    return value;
  });
}

// Verified on this Mac: a photo reply is type=1 with supplement scope=3,
// threadId pointing to the original type=2 message in the same room.
export function replyReference(raw) {
  if (!raw) return {};
  let value;
  try {
    value = JSON.parse(raw, (key, v, context) => key === 'threadId' && typeof v === 'number' ? context.source : v);
  } catch { return { replyInvalid: true }; }
  if (value?.scope !== 3) return {};
  try { return { replyToId: numericId(value.threadId) }; }
  catch { return { replyInvalid: true }; }
}

export function sendFailureCode(error) {
  const text=String(error?.stderr ?? '')+'\n'+String(error?.stdout ?? '');
  if (error?.killed || error?.code==='ETIMEDOUT') return 'send-uncertain-timeout';
  if (/Target input contains an unsent draft/i.test(text)) return 'send-uncertain-draft';
  if (/Input text verification failed before Return/i.test(text)) return 'send-uncertain-input';
  if (/Accessibility|not trusted|not authorized|permission/i.test(text)) return 'send-uncertain-permission';
  if (/no open windows|not found in the chat list|input field|window header mismatch|Multiple windows/i.test(text)) return 'send-uncertain-window';
  if (/policy|allowlist|expectedName mismatch/i.test(text)) return 'send-uncertain-policy';
  return 'send-uncertain-cli';
}

export function reportInputDiagnostic(stderr) {
  if (String(stderr ?? '').split('\n').includes('bridge-input-refreshed')) console.error(JSON.stringify({event:'bridge-input-refreshed',at:new Date().toISOString()}));
  const match = String(stderr ?? '').match(/bridge-input-diagnostic ax=(-?\d+) capability=(-?\d+) settable=([01]) trusted=([01])/);
  if (match) console.error(JSON.stringify({event:'bridge-input-diagnostic',at:new Date().toISOString(),ax:Number(match[1]),capability:Number(match[2]),settable:match[3]==='1',trusted:match[4]==='1'}));
}

export class KakaoSource {
  constructor(bin, rooms, selfId, { allowSelfCommands = false, botName = '뽀롱봇', wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    this.bin = bin;
    this.wait = wait;
    this.allowSelfCommands = allowSelfCommands;
    this.botName = botName;
    this.ownCommandFloor = new Map();
    this.rooms = rooms.map(numericId);
    this.selfId = numericId(selfId);
  }
  checkRoom(roomId) {
    numericId(roomId);
    if (!this.rooms.includes(roomId)) throw new Error('room-denied');
  }
  async query(sql) {
    try {
      const { stdout } = await exec(this.bin, ['query', sql], { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 });
      return JSON.parse(stdout);
    } catch { throw new Error('kakao-db-unavailable'); }
  }
  async latest(roomId, selfOnly = false) {
    this.checkRoom(roomId);
    const rows = await this.query(`SELECT CAST(COALESCE(MAX(logId),0) AS TEXT) FROM NTChatMessage WHERE chatId=${roomId}${selfOnly ? ` AND authorId=${this.selfId}` : ''}`);
    return rows[0][0];
  }
  async poll(roomId, cursor) {
    this.checkRoom(roomId);
    if (cursor !== '0') numericId(cursor);
    const floor = this.ownCommandFloor.get(roomId);
    if (floor !== undefined && floor !== '0') numericId(floor);
    const ownFilter = !this.allowSelfCommands ? `AND authorId<>${this.selfId}`
      : floor !== undefined ? `AND (authorId<>${this.selfId} OR logId>${floor})` : '';
    const rows = await this.query(`SELECT CAST(logId AS TEXT), CAST(chatId AS TEXT), CAST(authorId AS TEXT), type, message, CASE WHEN type=0 THEN CAST(sentAt AS TEXT) ELSE NULL END, supplement FROM NTChatMessage WHERE chatId=${roomId} AND logId>${cursor} ${ownFilter} ORDER BY logId ASC LIMIT 50`);
    return rows.map(([id, roomId, senderId, messageType, text, sentAt, supplement]) => ({
      id: numericId(id), roomId: numericId(roomId), senderId: messageType === 0 && senderId === '0' ? '0' : numericId(senderId), messageType, text: text ?? '',
      ...(messageType === 0 ? { occurredAt: Number(sentAt) * 1000 } : {}),
      ...(messageType === 1 ? replyReference(supplement) : {}),
    }));
  }
  async photo(event) {
    this.checkRoom(event.roomId);
    numericId(event.id); numericId(event.senderId);
    const rows = await this.query(`SELECT type, attachment, supplement, extra, localFilePath FROM NTChatMessage WHERE chatId=${event.roomId} AND logId=${event.id} AND authorId=${event.senderId} ${this.allowSelfCommands ? '' : `AND authorId<>${this.selfId}`} LIMIT 7`);
    return rows.map(([messageType, attachment, supplement, extra, localFilePath]) => ({ messageType, attachment, supplement, extra, localFilePath }));
  }
  async replyPhoto(event) {
    this.checkRoom(event.roomId);
    numericId(event.id); numericId(event.replyToId);
    if (BigInt(event.replyToId) >= BigInt(event.id)) return [];
    // Explicit reference permits another sender's photo, but never another room.
    // Read the original DB attachment, never URLs/text embedded in the reply.
    const rows = await this.query(`SELECT type, attachment, supplement, extra, localFilePath FROM NTChatMessage WHERE chatId=${event.roomId} AND logId=${event.replyToId} AND type=2 LIMIT 2`);
    if (rows.length !== 1) return [];
    return rows.map(([messageType, attachment, supplement, extra, localFilePath]) => ({ messageType, attachment, supplement, extra, localFilePath }));
  }
  async botReplyContext(event) {
    this.checkRoom(event.roomId);
    numericId(event.id); numericId(event.senderId); numericId(event.replyToId);
    if (BigInt(event.replyToId) >= BigInt(event.id)) return null;
    const original = await this.query(`SELECT message FROM NTChatMessage WHERE chatId=${event.roomId} AND logId=${event.replyToId} AND authorId=${this.selfId} AND type=1 LIMIT 1`);
    if (original.length !== 1 || typeof original[0][0] !== 'string') return null;
    const rows = await this.query(`SELECT CAST(authorId AS TEXT),type,SUBSTR(message,1,500) FROM NTChatMessage WHERE chatId=${event.roomId} AND logId<${event.id} AND type IN (1,2,27) ORDER BY logId DESC LIMIT 30`);
    const names = new Map();
    const roomContext = rows.reverse().map(([id,type,text]) => {
      if (!names.has(id)) names.set(id,`participant${names.size+1}`);
      return { speaker: id===this.selfId ? 'bot' : id===event.senderId ? 'requester' : names.get(id),
        text: type===1 ? String(text??'').slice(0,500) : '[사진]' };
    });
    return { botReply: { id:event.replyToId, text:original[0][0].slice(0,2000) }, roomContext };
  }
  async assertPolicy() {
    let p;
    try {
      p = JSON.parse(await readFile(path.join(os.homedir(), '.kakaocli/policy.json'), 'utf8'),
        (key, value, ctx) => ['chatId', 'primaryChatId', 'expectedUserId'].includes(key) && typeof value === 'number' ? ctx.source : value);
    } catch { throw new Error('send-policy-unavailable'); }
    if (p.strictMode !== true || p.denyByDefault !== true || !Array.isArray(p.allowlist)
      || this.rooms.some(id => !p.allowlist.some(e => String(e.chatId) === id && e.expectedName?.trim()))) throw new Error('send-policy-mismatch');
  }
  async send(event, reply) {
    return withSendLock(() => this.sendUnlocked(event, reply));
  }
  async sendUnlocked(event, reply) {
    this.checkRoom(event.roomId);
    if (typeof reply !== 'string' || !reply.trim() || reply.length > 10000) throw new Error('invalid-reply');
    await this.assertPolicy();
    const before = await this.latest(event.roomId, true);
    try {
      const result = await exec(this.bin, ['send', event.roomId, reply], { timeout: 60_000, maxBuffer: 1024 * 1024, env: { ...process.env, KAKAOCLI_REPLACE_DRAFT: '1' } });
      reportInputDiagnostic(result.stderr);
    } catch (error) { reportInputDiagnostic(error.stderr); throw new Error(sendFailureCode(error)); }
    for (let attempt = 0; attempt < 20; attempt++) {
      const rows = await this.query(`SELECT CAST(logId AS TEXT), message FROM NTChatMessage WHERE chatId=${event.roomId} AND authorId=${this.selfId} AND logId>${before} ORDER BY logId ASC LIMIT 20`);
      const matches = rows.filter(r => r[1] === reply);
      if (matches.length === 1) return numericId(matches[0][0]);
      if (matches.length > 1) throw new Error('send-uncertain-ack-ambiguous');
      await this.wait(1000);
    }
    throw new Error('send-uncertain-ack-missing');
  }
}

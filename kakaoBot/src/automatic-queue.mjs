import { DatabaseSync } from 'node:sqlite';
import { chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { numericId } from './mac-source.mjs';

export function quietHours(at = Date.now()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hourCycle: 'h23' }).format(new Date(at))) < 8;
}
export function automaticDue(at) {
  if (!quietHours(at)) return at;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(at));
  return Date.parse(`${date}T08:00:00+09:00`);
}
export class AutomaticQueue {
  constructor(filename, { now = Date.now } = {}) {
    const mask = process.umask(0o077);
    try { this.db = new DatabaseSync(filename); } finally { process.umask(mask); }
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    this.now = now;
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS automatic_outbox (
        id TEXT PRIMARY KEY, room TEXT NOT NULL, kind TEXT NOT NULL,
        body TEXT NOT NULL, created INTEGER NOT NULL, due INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending');
      CREATE INDEX IF NOT EXISTS automatic_due ON automatic_outbox(status,due);`);
    if (!this.db.prepare('PRAGMA table_info(automatic_outbox)').all().some(c=>c.name==='members')) this.db.exec("ALTER TABLE automatic_outbox ADD COLUMN members TEXT NOT NULL DEFAULT '[]'");
    if (!this.db.prepare('PRAGMA table_info(automatic_outbox)').all().some(c=>c.name==='expires')) this.db.exec('ALTER TABLE automatic_outbox ADD COLUMN expires INTEGER');
  }
  enqueue({ id, roomId, kind, text, members = [], createdAt = this.now(), expiresAt = null }) {
    numericId(roomId);
    if (typeof id !== 'string' || !id || id.length > 1000 || !['welcome','schedule','automatic'].includes(kind)
      || typeof text !== 'string' || !text.trim() || text.length > 8000 || !Number.isFinite(createdAt)) throw new Error('automatic-message-invalid');
    if (!Array.isArray(members) || members.length>400 || members.some(m=>typeof m.name!=='string'||!m.name.trim()||m.name.length>40)) throw new Error('automatic-message-invalid');
    for (const member of members) numericId(member.id);
    if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= createdAt)) throw new Error('automatic-message-invalid');
    const key = createHash('sha256').update(JSON.stringify([roomId,kind,id])).digest('hex');
    this.db.prepare('INSERT OR IGNORE INTO automatic_outbox(id,room,kind,body,created,due,members,expires) VALUES(?,?,?,?,?,?,?,?)')
      .run(key,roomId,kind,kind==='welcome' && members.length && quietHours(createdAt) ? '' : text,createdAt,automaticDue(createdAt),JSON.stringify(members),expiresAt);
  }
  discardOnRestart() {
    return this.db.prepare("UPDATE automatic_outbox SET status='skipped-restart',body='',members='[]' WHERE status='pending' AND kind<>'welcome'").run().changes;
  }
  has({id,roomId,kind}) {
    const key=createHash('sha256').update(JSON.stringify([roomId,kind,id])).digest('hex');
    return !!this.db.prepare('SELECT 1 FROM automatic_outbox WHERE id=?').get(key);
  }
  async flush({ rooms, send, beforeSend = async () => {}, renderWelcome }) {
    this.db.prepare("UPDATE automatic_outbox SET status='expired',body='',members='[]' WHERE status='pending' AND expires IS NOT NULL AND expires<=?").run(this.now());
    if (quietHours(this.now())) return false;
    // Never deliver an old room's queue after changing the allowlist.
    for (const row of this.db.prepare("SELECT DISTINCT room FROM automatic_outbox WHERE status='pending'").all()) {
      if (!rooms.includes(row.room)) this.db.prepare("UPDATE automatic_outbox SET status='blocked',body='',members='[]' WHERE room=? AND status='pending'").run(row.room);
    }
    const first = this.db.prepare("SELECT * FROM automatic_outbox WHERE status='pending' AND due<=? ORDER BY due,created,id LIMIT 1").get(this.now());
    if (!first) return false;
    const candidates = this.db.prepare("SELECT * FROM automatic_outbox WHERE status='pending' AND room=? AND due<=? ORDER BY due,created,id LIMIT 5000").all(first.room,this.now());
    const rows=[], parts=[];
    const welcomes=candidates.filter(r=>r.kind==='welcome');
    if (welcomes.length) {
      const members=[...new Map(welcomes.flatMap(r=>JSON.parse(r.members)).map(m=>[m.id,m])).values()];
      // All night batches in this room become ONE greeting. Other automatic
      // messages are independent; never concatenate ten welcome paragraphs.
      const text=renderWelcome && (welcomes.length>1 || welcomes.some(r=>r.due>r.created)) && members.length
        ? await renderWelcome(members) : welcomes[0].body;
      if (typeof text!=='string'||!text.trim()||text.length>1000) throw new Error('automatic-message-invalid');
      parts.push(text); rows.push(...welcomes);
    }
    let length=80+parts.join('\n\n').length;
    for (const row of candidates.filter(r=>r.kind!=='welcome')) {
      if (length+row.body.length+2>9500) break;
      rows.push(row); parts.push(row.body); length+=row.body.length+2;
    }
    const deferred=rows.some(r=>r.due>r.created);
    const reply=`${deferred && welcomes.length ? '밤사이 새로 오신 이웃님들\n\n' : ''}${parts.join('\n\n')}`;
    await beforeSend();
    // A rate-limit wait may cross midnight. No automatic UI send can start then.
    if (quietHours(this.now())) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        const changed=this.db.prepare("UPDATE automatic_outbox SET status='uncertain',body='',members='[]' WHERE id=? AND status='pending'").run(row.id).changes;
        if (changed!==1) { this.db.exec('ROLLBACK'); return false; }
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    // Persist uncertainty before sending; never automatically retry an ambiguous send.
    await send({id:first.id,roomId:first.room,kind:'automatic'},reply);
    for (const row of rows) this.db.prepare("UPDATE automatic_outbox SET status='done' WHERE id=?").run(row.id);
    return true;
  }
  counts() { return this.db.prepare('SELECT status,COUNT(*) AS count FROM automatic_outbox GROUP BY status').all(); }
  close() { this.db.close(); }
}

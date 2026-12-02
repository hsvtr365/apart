import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import os from 'node:os';

// Both profiles share the same Kakao UI; serialize the entire send and verification.
export async function withSendLock(action, filename = process.env.KAKAO_SEND_LOCK_PATH || path.join(os.homedir(), '.kakaocli/bot-ui.sqlite')) {
  mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + 120_000;
  let db;
  while (!db) {
    let candidate;
    try {
      const mask = process.umask(0o077);
      try { candidate = new DatabaseSync(filename); } finally { process.umask(mask); }
      candidate.exec('PRAGMA busy_timeout=0; PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE;');
      db = candidate;
    } catch (error) {
      candidate?.close();
      if (!/locked|busy/i.test(error.message) || Date.now() >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  try { return await action(); } finally { db.close(); }
}

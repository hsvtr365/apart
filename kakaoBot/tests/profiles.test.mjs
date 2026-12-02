import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withSendLock } from '../src/send-lock.mjs';
import { SiteTunnel } from '../src/tunnel.mjs';
import { createApp } from '../src/app.mjs';
import { KakaoSource } from '../src/mac-source.mjs';

test('profile tunnel ports stay isolated and only approved ports are allowed', () => {
  assert.equal(new SiteTunnel({ port: 28006 }).port, 28006);
  assert.equal(new SiteTunnel({ port: 28007 }).port, 28007);
  assert.throws(() => new SiteTunnel({ port: 80 }));
  assert.throws(() => createApp({ SITE_TUNNEL_PORT: '28006', APP_INTERNAL_URL: 'http://127.0.0.1:28007/api/internal/bot' }));
  assert.equal(createApp({ SITE_TUNNEL_PORT: '28007', APP_INTERNAL_URL: 'http://127.0.0.1:28007/api/internal/bot' }).configured, false);
});
test('each source refuses a room belonging to the other profile before any CLI call', () => {
  const prod = new KakaoSource('never-run', ['123'], '789');
  const dev = new KakaoSource('never-run', ['456'], '789');
  assert.throws(() => prod.checkRoom('456'), /room-denied/);
  assert.throws(() => dev.checkRoom('123'), /room-denied/);
});
test('shared UI lock serializes actions and releases after an error without opening Kakao', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kakao-profile-lock-'));
  const file = path.join(dir, 'send.sqlite');
  let active = 0, maximum = 0;
  try {
    const work = () => withSendLock(async () => { active++; maximum = Math.max(active, maximum); await new Promise(r => setTimeout(r, 15)); active--; }, file);
    await Promise.all([work(), work()]);
    assert.equal(maximum, 1);
    await assert.rejects(withSendLock(async () => { throw new Error('mock'); }, file), /mock/);
    assert.equal(await withSendLock(async () => 'released', file), 'released');
  } finally {
    assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await rm(dir, { recursive: true, force: true });
  }
});

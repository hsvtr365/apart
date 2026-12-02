import { spawn } from 'node:child_process';
import { mkdirSync, createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const profile = process.argv[2];
if (!['prod', 'test'].includes(profile)) throw new Error('Use prod or test');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', profile);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const out = createWriteStream(path.join(dir, 'bot.out.log'), { flags: 'a', mode: 0o600 });
const err = createWriteStream(path.join(dir, 'bot.err.log'), { flags: 'a', mode: 0o600 });
// Match launchd's approved runtime even when npm itself uses another Node.
const child = spawn('/opt/homebrew/opt/node@24/bin/node', [`--env-file=${path.join(root, `.env.${profile}`)}`, path.join(root, 'src/mac-bridge.mjs')], { cwd: root, stdio: ['inherit', 'pipe', 'pipe'] });
child.stdout.on('data', data => { process.stdout.write(data); out.write(data); });
child.stderr.on('data', data => { process.stderr.write(data); err.write(data); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', () => { err.write('Profile process could not start\n'); process.exitCode = 1; });
child.on('close', code => { out.end(); err.end(); process.exitCode = code ?? 1; });

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [profile, action] = process.argv.slice(2);
if (!['prod', 'test'].includes(profile) || !['prepare', 'start', 'stop', 'status'].includes(action)) {
  throw new Error('Usage: profile-service.mjs prod|test prepare|start|stop|status');
}
if (process.platform !== 'darwin') throw new Error('macOS only');
const label = `com.village20.mac-bot.${profile}`;
const target = `gui/${process.getuid()}/${label}`;
const config = path.join(root, `.env.${profile}`);
const settings = parseEnv(readFileSync(config, 'utf8'));
const dir = path.join(root, 'data', profile);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const prepared = path.join(dir, label + '.plist');
const installed = path.join(os.homedir(), 'Library/LaunchAgents', label + '.plist');
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const launch = args => execFileSync('/bin/launchctl', args, { stdio: 'inherit' });
if (action === 'prepare' || action === 'start') {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${escape(process.execPath)}</string><string>--env-file=${escape(config)}</string><string>${escape(path.join(root, 'src/mac-bridge.mjs'))}</string></array>
<key>WorkingDirectory</key><string>${escape(root)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
<key>LimitLoadToSessionType</key><string>Aqua</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>30</integer><key>ExitTimeOut</key><integer>15</integer>
<key>StandardOutPath</key><string>${escape(path.join(dir, 'bot.out.log'))}</string>
<key>StandardErrorPath</key><string>${escape(path.join(dir, 'bot.err.log'))}</string>
</dict></plist>`;
  writeFileSync(prepared, xml, { mode: 0o600 });
  execFileSync('/usr/bin/plutil', ['-lint', prepared], { stdio: 'inherit' });
  if (action === 'prepare') console.log('Prepared only. No service installed or started.');
}
if (action === 'start') {
  if (!settings.ALLOWED_ROOM_IDS || !settings.ALLOWED_ROOM_IDS.split(',').every(id => /^[1-9][0-9]{0,18}$/.test(id)))
    throw new Error('Room ID is not configured. Service was not started.');
  const policy = JSON.parse(readFileSync(path.join(os.homedir(), '.kakaocli/policy.json'), 'utf8'),
    (key, value, context) => ['chatId', 'primaryChatId', 'expectedUserId'].includes(key) && typeof value === 'number' ? context.source : value);
  const rooms = settings.ALLOWED_ROOM_IDS.split(',');
  if (!policy.strictMode || !policy.denyByDefault || !policy.allowlist?.length
    || rooms.some(id => !policy.allowlist.some(entry => String(entry.chatId) === id && entry.expectedName?.trim()
      && (!settings.BOT_ROOM_NAME || entry.expectedName.trim() === settings.BOT_ROOM_NAME.trim()))))
    throw new Error('Room policy not configured');
  if (existsSync(installed) && readFileSync(installed, 'utf8') !== readFileSync(prepared, 'utf8')) throw new Error('Existing profile service differs; stop and review first');
  mkdirSync(path.dirname(installed), { recursive: true });
  copyFileSync(prepared, installed);
  launch(['bootstrap', `gui/${process.getuid()}`, installed]);
} else if (action === 'stop') launch(['bootout', target]);
else if (action === 'status') launch(['print', target]);

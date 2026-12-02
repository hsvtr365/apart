// Own-account commands are opt-in; ordinary own text and bot replies stay excluded.
export function calledText(text, name = '뽀롱봇') {
  const value = typeof text === 'string' ? text.trim() : '';
  const prefix = `@${name}`;
  if (value.startsWith(prefix) && (!value[prefix.length] || /\s/.test(value[prefix.length]))) return value.slice(prefix.length).trim();
  if (name === '뽀롱봇' && value.startsWith('뽀롱아')) return value.slice(3).replace(/^[\s,，!！~～]+/, '').trim();
  return null;
}
export const isCalled = (text, name = '뽀롱봇') => calledText(text, name) !== null;
export function allowOwnEvent(event, enabled, name) {
  if (typeof event.text === 'string' && event.text.trimStart().startsWith(`[${name || '뽀롱봇'}]`)) return false;
  return enabled && (event.messageType === 2 || event.images?.length > 0 || isCalled(event.text, name));
}

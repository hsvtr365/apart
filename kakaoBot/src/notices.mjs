import { isLongNotice } from './notice-kind.mjs';
export function noticeScope(question, { targetedNotice = false } = {}) {
  const q = question.replace(/\s+/g, '');
  if (/전체|모든|전부|일상.*단기|단기.*일상/.test(q)) return 'all';
  if (/일상|상시/.test(q)) return 'routine';
  if (/단기/.test(q)) return 'short';
  return targetedNotice ? 'all' : 'short';
}
export async function filterNotices(posts, scope, today) {
  if (today) posts = posts.filter(p => p.category !== 'NOTICE' || !p.noticeEndDate || p.noticeEndDate >= today);
  if (scope === 'all') return posts;
  return posts.filter(p => p.category !== 'NOTICE' ||
    (isLongNotice(p.noticeStartDate, p.noticeEndDate) || p.noticeKind === 'ROUTINE' ? 'routine' : 'short') === scope);
}

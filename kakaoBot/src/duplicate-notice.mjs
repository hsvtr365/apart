import { publicResults } from './app.mjs';
import { BotError } from './errors.mjs';
const compact = value => String(value ?? '').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'');
export async function duplicateNotices(post, app, ai, images = []) {
  if (post.category !== 'NOTICE') return [];
  const input={query:'', category:'NOTICE', date:null, noticeScope:'ALL'};
  const found=publicResults(await app.search(input));
  const rows=[...found.posts];
  if (found.truncated) rows.push(...publicResults(await app.search({...input,query:post.title})).posts);
  const candidates=[...new Map(rows.filter(p=>p.category==='NOTICE').map(p=>[p.id,p])).values()]
    // Clearly separate publication periods must not be treated as the same notice.
    .filter(p=>!(p.noticeEndDate && p.noticeStartDate && (p.noticeEndDate<post.noticeStartDate || p.noticeStartDate>post.noticeEndDate)));
  if (!candidates.length) return [];
  const title=compact(post.title);
  const exact=candidates.filter(p=>title.length>=4 && !['공고안내','공지안내','공지사항','공고','공지'].includes(title) && compact(p.title)===title);
  // Identical meeting titles recur; publication windows alone do not identify a session.
  // Ask the model to compare the source photo with the candidate dates and rounds.
  const recurring = /입주자대표회의|정기회의|임시회의/.test(title);
  if(exact.length && !recurring) return exact.slice(0,3);
  if(!ai.duplicateNotice) return [];
  let result;
  try { result=await ai.duplicateNotice({post,candidates,images}); }
  catch (error) { throw new BotError(error.code === 'ai-duplicate-response-invalid' ? error.code : 'ai-duplicate-unavailable'); }
  if(!result || !Array.isArray(result.ids) || result.ids.length>3 || result.ids.some(id=>typeof id!=='string'||!candidates.some(p=>p.id===id))) throw new BotError('ai-duplicate-response-invalid');
  return candidates.filter(p=>result.ids.includes(p.id)).slice(0,3);
}

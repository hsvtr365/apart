import { confirmedPeriod, isPeriodQuestion } from './registration-period.mjs';
import { duplicateNotices } from './duplicate-notice.mjs';
import { registrationIntent, foodRegistrationIntent } from './registration-commands.mjs';
export { registrationIntent } from './registration-commands.mjs';
import { directSearch } from './direct-search.mjs';
import { unsupportedQuestion, claimsCurrentWeather, isFictionRequest, WEATHER_UNKNOWN, LIVE_UNKNOWN } from './knowledge.mjs';
import { isLongNotice } from './notice-kind.mjs';
import { filterNotices, noticeScope } from './notices.mjs';
import { allowOwnEvent, calledText } from './self-commands.mjs';
import { createHash } from 'node:crypto';
import { BotError } from './errors.mjs';
import { publicResults, searchInput } from './app.mjs';

export const keyOf = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export function validateEvent(e) {
  if (!e || ['id', 'roomId', 'senderId'].some(k => typeof e[k] !== 'string' || !e[k] || e[k].length > 200)
    || typeof e.text !== 'string' || e.text.length > 3000) throw new BotError('invalid-event');
  if (e.images !== undefined && (!Array.isArray(e.images) || e.images.length > 6)) throw new BotError('invalid-images');
  if (e.botReply !== undefined && (!e.botReply || e.botReply.id !== e.replyToId || typeof e.botReply.text !== 'string' || e.botReply.text.length>2000)) throw new BotError('invalid-event');
  if (e.roomContext !== undefined && (!Array.isArray(e.roomContext) || e.roomContext.length>30 || e.roomContext.some(m=>typeof m?.speaker!=='string'||m.speaker.length>30||typeof m?.text!=='string'||m.text.length>500))) throw new BotError('invalid-event');
  if (e.replyToId !== undefined && (typeof e.replyToId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(e.replyToId))) throw new BotError('invalid-event');
  if (e.replyPhotoId !== undefined && (typeof e.replyPhotoId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(e.replyPhotoId) || !e.images?.length)) throw new BotError('invalid-event');
  let total = 0;
  for (const image of e.images ?? []) {
    if (!image || !['image/jpeg', 'image/png', 'image/webp'].includes(image.mime)
      || typeof image.base64 !== 'string'
      || !image.base64.length || image.base64.length > 11_184_812) throw new BotError('invalid-image');
    const decoded = Buffer.from(image.base64, 'base64');
    if (decoded.toString('base64') !== image.base64) throw new BotError('invalid-image');
    const size = decoded.length;
    if (size > 8 * 1024 * 1024 || (total += size) > 16 * 1024 * 1024) throw new BotError('invalid-image');
  }
  return e;
}
export function normalizePost(raw) {
  if (!raw) return { question: '게시물 정보를 확인하지 못했습니다. 사진과 함께 다시 요청해주세요.' };
  if (typeof raw.title !== 'string' || !raw.title.trim()) return { question: '공고 제목을 알려주세요.' };
  if (raw.title.length > 15) return { question: '제목을 15자 이내로 알려주세요.' };
  if (typeof raw.body !== 'string' || !raw.body.trim()) return { question: '게시물 내용을 알려주세요.' };
  if (raw.body.length > 500) return { question: '게시물 내용을 500자 이내로 줄여 알려주세요.' };
  if (!['FOOD', 'NOTICE', 'MARKET'].includes(raw.category)) return { question: '게시물 종류가 공고, 먹거리, 요일장 중 무엇인지 알려주세요.' };
  if (raw.category !== 'NOTICE' && !['ONCE', 'WEEKLY'].includes(raw.scheduleType)) return { question: '일회성 일정인지 매주 반복되는지 알려주세요.' };
  const p = Object.fromEntries(['title', 'body', 'category', 'scheduleType'].map(k => [k, raw[k]]));
  if (p.category === 'NOTICE') p.scheduleType = 'WEEKLY';
  for (const key of ['startDate', 'finishDate', 'noticeStartDate', 'noticeEndDate']) {
    p[key] = raw[key] ?? null;
    if (p[key] !== null && !day(p[key])) return { question: '연도를 포함한 정확한 날짜를 알려주세요.' };
  }
  for (const key of ['arrivalTime', 'departureTime']) {
    p[key] = raw[key] ?? null;
    if (p[key] !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p[key])) return { question: '정확한 시작·종료 시각을 알려주세요.' };
  }
  p.weekdays = raw.weekdays ?? []; p.seasons = raw.seasons ?? [];
  if (!Array.isArray(p.weekdays) || p.weekdays.length > 7 || p.weekdays.some(n => !Number.isInteger(n) || n < 0 || n > 6)
    || !Array.isArray(p.seasons) || p.seasons.length > 4 || p.seasons.some(s => !['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'].includes(s))) return { question: '반복 요일이나 계절을 확인해주세요.' };
  p.weekdays = [...new Set(p.weekdays)].sort(); p.seasons = [...new Set(p.seasons)];
  if (p.category === 'NOTICE') {
    if (!p.noticeStartDate || !p.noticeEndDate) return { question: '공고를 게시할 시작일과 종료일을 연도와 함께 알려주세요.' };
    if (p.noticeEndDate < p.noticeStartDate) return { question: '공고 종료일이 시작일보다 빠릅니다. 올바른 게시 기간을 알려주세요.' };
    p.noticeKind = isLongNotice(p.noticeStartDate, p.noticeEndDate) || raw.noticeKind === "ROUTINE" ? "ROUTINE" : "SHORT";
    Object.assign(p, { scheduleType: 'WEEKLY', startDate: null, finishDate: null, weekdays: [], seasons: [], arrivalTime: null, departureTime: null });
  } else {
    p.noticeKind = null;
    p.noticeStartDate = null; p.noticeEndDate = null;
    if (p.scheduleType === 'ONCE') {
      if (!p.startDate || (p.finishDate && p.finishDate < p.startDate)) return { question: '일정의 정확한 시작일과 종료일을 알려주세요.' };
      p.weekdays = []; p.seasons = [];
    } else {
      if (!p.weekdays.length) return { question: '매주 어느 요일에 열리는지 알려주세요.' };
      p.startDate = null; p.finishDate = null;
    }
    if (p.arrivalTime && p.departureTime && p.arrivalTime > p.departureTime) return { question: '종료 시각이 시작보다 빠릅니다. 자정을 넘기는 일정인지 알려주세요.' };
  }
  return { post: { ...p, mapX: null, mapY: null, latitude: null, longitude: null, imageUrl: null } };
}

export function usefulSummary(title, summary, addsInformation) {
  if (typeof summary !== 'string' || addsInformation === false) return '';
  const clean = summary.trim();
  if (!clean || /^(?:자세한|상세한)\s*(?:사항|내용)은?\s*사진을?\s*(?:참조|참고)/.test(clean)) return '';
  const compact = value => value.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '')
    .replace(/내용|사항|안내|정보|관련|입니다|합니다|드립니다|하세요/g, '');
  const a = compact(title), b = compact(clean);
  if (!b || a === b || a.includes(b)) return '';
  return clean;
}

const todayInKorea = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(time));

export function createEngine({ env, ai, app, store, now = Date.now }) {
  const sessions = new Map(), scopes = new Map(), chats = new Map(), rates = new Map(), inflight = new Map();
  const allowed = new Set((env.ALLOWED_ROOM_IDS ?? '').split(',').filter(Boolean));
  const prefix = `@${env.BOT_NAME || '뽀롱봇'}`;
  const publicURL = new URL(env.APP_PUBLIC_URL || 'https://apart.jujeop.com');
  if (publicURL.protocol !== 'https:' || publicURL.username || publicURL.password || publicURL.pathname !== '/') throw new BotError('public-url-invalid');
  const link = id => `${publicURL.origin}/post/${encodeURIComponent(id)}`;
  function acceptsReply(event) {
    if (!allowed.has(event?.roomId) || !event.replyToId || event.replyInvalid) return false;
    const state = sessions.get(keyOf(event.roomId, event.senderId));
    return !!(state?.registering && state.questionId === event.replyToId && now() - state.at <= 600_000);
  }
  function recordSent(event, result, messageId) {
    if (!result?.awaitingReply || typeof messageId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(messageId)) return;
    const state = sessions.get(keyOf(event.roomId, event.senderId));
    if (state?.awaitingKey === keyOf(event.roomId, event.senderId, event.id)) state.questionId = messageId;
  }
  let tail = Promise.resolve();
  async function processOne(raw) {
    const e = validateEvent(raw);
    if (!allowed.has(e.roomId) || ((e.senderId === env.BOT_SENDER_ID || e.isFromMe) && !(allowOwnEvent(e, env.ALLOW_SELF_COMMANDS === 'true', env.BOT_NAME || '뽀롱봇') || (env.ALLOW_SELF_COMMANDS === 'true' && (acceptsReply(e) || !!e.botReply))))) return { ignored: true };
    const key = keyOf(e.roomId, e.senderId, e.id), user = keyOf(e.roomId, e.senderId), time = now();
    const prior = store.get(key);
    if (prior) return prior;
    const reply = (message, code, awaiting = false) => {
      const result = { reply: message, ...(code ? { code } : {}), ...(awaiting ? { awaitingReply: true } : {}) };
      if (awaiting && state) { state.awaitingKey = key; delete state.questionId; }
      store.put(key, result); return result;
    };
    for (const [id, s] of sessions) if (time - s.at > 600_000) sessions.delete(id);
    for (const [id, c] of scopes) if (time - c.at > 600_000) scopes.delete(id);
    for (const [id, c] of chats) if (time - c.at > 600_000) chats.delete(id);
    for (const [id, r] of rates) if (time - r.at > 60_000) rates.delete(id);
    let state = sessions.get(user);
    const replyCalled = acceptsReply(e);
    const trimmed = e.text.trim(), command = calledText(trimmed, env.BOT_NAME || '뽀롱봇'), tagged = command !== null;
    const called = tagged || replyCalled || !!e.botReply;
    const text = tagged ? command : trimmed;
    const pending = store.pending(user);
    const ask = question => {
      const clean = question.replace(/\((?:noticeStartDate|noticeEndDate|startDate|finishDate|arrivalTime|departureTime)\)/g, '')
        .replace(/noticeStartDate/g, '공고 게시 시작일').replace(/noticeEndDate/g, '공고 게시 종료일')
        .replace(/startDate/g, '일정 시작일').replace(/finishDate/g, '일정 종료일');
      return reply(`${clean.slice(0, 850)}\n이 메시지에 답장하거나 ${prefix}으로 불러 답해주세요.`, undefined, true);
    };
    async function publish(op) {
      const { post, images, forceDuplicate } = op.payload;
      const result = await app.publish(op.requestKey, post, images, forceDuplicate);
      let response;
      if (result.validationError) {
        response = { reply: `등록 정보를 보완해주세요. ${String(result.validationError).slice(0, 600)}\n${prefix}으로 불러 답해주세요.` };
        if (state) state.requestKey = keyOf(op.requestKey, 'correction');
        response.awaitingReply = true;
      } else if (result.candidate) {
        response = { reply: `같은 사진으로 등록된 게시물이 이미 있습니다. 다시 등록할까요?${post.category === 'MARKET' ? '' : `\n${link(result.id)}`}\n별도 등록은 ${prefix} 중복이어도 등록이라고 확인해주세요.` };
        response.awaitingReply = true;
        if (state) { state.candidatePayload = op.payload; state.duplicateCandidate = true; state.requestKey = keyOf(op.requestKey, 'confirmed-duplicate'); }
      } else {
        if (typeof result.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(result.id)) throw new BotError('app-response-invalid');
        response = { reply: `게시물을 등록했습니다.${post.category === 'MARKET' ? '' : `\n${link(result.id)}`}` };
        sessions.delete(user);
      }
      if (response.awaitingReply && state) { state.awaitingKey = key; delete state.questionId; }
      store.complete(op.requestKey, response);
      store.put(key, response);
      return response;
    }
    try {
      const recorded = store.operation(key);
      if (recorded?.status === 'done') { store.put(key, recorded.result); return recorded.result; }
      if (recorded?.status === 'pending') return await publish(recorded);
      if (called && (text === '취소' || /등록\s*취소|등록\s*하지|저장\s*하지/.test(text))) {
        sessions.delete(user); scopes.delete(user);
        return reply(pending ? '등록 대화를 중단했습니다. 이미 전송한 요청의 처리 여부는 아직 확인되지 않았습니다. 다시 요청하면 이전 등록 건부터 확인합니다.' : '등록 요청을 취소했습니다.');
      }
      if (!called) {
        if (e.images?.length) {
          state ??= { at: time, images: [], requests: [], registering: false };
          state.images = mergeImages(state.images, e.images, sessions, user);
          state.at = time; state.photoAt = time; sessions.set(user, state);
        }
        return reply(null);
      }
      const rate = rates.get(user) ?? { at: time, count: 0 };
      if (++rate.count > 5) return reply('요청이 많습니다. 잠시 후 다시 불러주세요.');
      rates.set(user, rate);
      if (pending) {
        if (text !== '재시도') return reply(`이전 등록 요청의 처리 여부가 아직 확인되지 않았습니다. ${prefix} 재시도라고 보내면 같은 요청으로 확인·재시도합니다.`);
        if (time - pending.created > 86_400_000) return reply('오래된 등록 요청의 결과 확인이 필요합니다. 운영자에게 확인해주세요. 새 게시물은 만들지 않았습니다.');
        return await publish(pending);
      }
      const forceDuplicate = ['중복이어도등록','그래도등록해줘','그래도등록해주세요','다시등록해줘'].includes(text.replace(/\s+/g,'').replace(/[.!?。！？]+$/g,''));
      if (forceDuplicate && !state?.duplicateCandidate) return reply('확인 중인 중복 등록 요청이 없습니다. 사진과 등록 요청을 다시 보내주세요.');
      const registering = registrationIntent(text) || state?.registering || forceDuplicate;
      if (registering) {
        scopes.delete(user);
        if (e.replyPhotoId && registrationIntent(text)) {
          // The explicit reply selects exactly this photo; do not mix cached photos
          // or a previous draft belonging to the requester.
          state = { at: time, images: [], requests: [], registering: true };
        }
        state ??= { at: time, images: [], requests: [], registering: true };
        if (!state.registering && time - (state.photoAt ?? 0) > 300_000) state.images = [];
        if (e.images?.length) state.images = mergeImages(state.images, e.images, sessions, user);
        if (foodRegistrationIntent(text)) state.foodRegistration = true;
        state.registering = true; state.at = time;
        if (!state.requests.some(r => r.key === key)) state.requests.push({ key, text });
        state.requestKey ??= key;
        sessions.set(user, state);
        if (!state.images.length) return reply(`등록할 사진을 올린 뒤 ${prefix} 등록이라고 보내주세요.`, undefined, true);
        let post;
        if (forceDuplicate) post = state.candidatePayload.post;
        else {
          const imageKey = keyOf(...state.images.map(i => keyOf(i.mime, i.base64)));
          if (state.imageKey !== imageKey) {
            state.descriptions = [];
            for (const image of state.images) state.descriptions.push(await ai.describe(image));
            state.imageKey = imageKey;
          }
          const descriptions = state.descriptions;
          const photoPeriods = descriptions.map(d=>d.noticePeriod).filter(p=>p && day(p.start) && day(p.end) && p.start<=p.end);
          if (photoPeriods.length && photoPeriods.every(p=>p.start===photoPeriods[0].start && p.end===photoPeriods[0].end)) {
            state.confirmedPeriod ??= { ...photoPeriods[0] };
          }
          const yearAnswer = text.match(/^(?:연도(?:는|가|:)?\s*)?(20\d{2})\s*년(?:이야|입니다|이에요|요|이다)?[.!?\s]*$/);
          if (yearAnswer) state.periodYear = yearAnswer[1];
          for (const request of state.requests) state.confirmedPeriod = confirmedPeriod(request.text, state.confirmedPeriod, descriptions, state.periodYear, todayInKorea(time));
          const draft = await ai.draft({ today: todayInKorea(time), requests: state.requests.map(r => r.text), descriptions,
            previousPost: state.draftPost ?? null, previousQuestion: state.lastQuestion ?? null,
            confirmedPeriod: state.confirmedPeriod ?? null, foodRegistration: state.foodRegistration === true });
          if (draft?.post) state.draftPost = { ...state.draftPost, ...draft.post };
          if (state.foodRegistration && state.draftPost) {
            state.draftPost.category = 'FOOD';
            const answer = state.requests.map(r => r.text).join(' ');
            const weekdays = [...answer.matchAll(/([월화수목금토일])\s*요일/g)].map(m => '월화수목금토일'.indexOf(m[1]));
            if (!weekdays.length) return ask('어느 요일에 오나요?');
            state.draftPost.scheduleType = 'WEEKLY';
            state.draftPost.weekdays = [...new Set(weekdays)];
          }
          const headerTitles = [...new Set(descriptions.map(d=>d.shortTitle).filter(t=>typeof t==='string' && t.trim() && t.length<=15))];
          if (state.draftPost && headerTitles.length===1 && (state.draftPost.title?.length > 15 || /^(?:공고\s*안내|공지\s*안내)$/.test(state.draftPost.title ?? ''))) state.draftPost.title=headerTitles[0];
          if (typeof state.draftPost?.title === 'string' && state.draftPost.title.length > 15 && ai.shortenTitle) {
            try {
              const shortened = await ai.shortenTitle({title:state.draftPost.title, descriptions:descriptions.map(d=>({title:d.title ?? '', text:d.text ?? ''}))});
              if (typeof shortened === 'string' && shortened.trim().length > 0 && shortened.trim().length <= 15 && !/^(?:공고|공지)\s*안내$/.test(shortened.trim())) state.draftPost.title=shortened.trim();
            } catch {} // Ask the user if the model cannot produce a usable title.
          }
          if (state.draftPost?.category === 'NOTICE' && state.confirmedPeriod) {
            state.draftPost = { ...state.draftPost,
              ...(state.confirmedPeriod.start ? { noticeStartDate: state.confirmedPeriod.start } : {}),
              ...(state.confirmedPeriod.end ? { noticeEndDate: state.confirmedPeriod.end } : {}) };
          }
          const completePeriod = state.confirmedPeriod?.start && state.confirmedPeriod?.end;
          if (typeof draft?.question === 'string' && draft.question.trim()
            && !(completePeriod && state.draftPost?.category === 'NOTICE' && isPeriodQuestion(draft.question))) {
            state.lastQuestion = draft.question;
            return ask(state.lastQuestion);
          }
          let photoReference = !state.foodRegistration && (draft?.photoReference === true || descriptions.some(d => d.bodyReadable !== true || d.bodyComplex === true));
          if (!state.foodRegistration && !photoReference && state.draftPost && ai.verifyBody) {
            // A failed verification must never publish an unverified summary.
            try { photoReference = !(await ai.verifyBody({post:state.draftPost,images:state.images})); }
            catch { photoReference = true; }
          }
          const candidate = state.draftPost && photoReference
            ? { ...state.draftPost, body: '자세한 사항은 사진을 참조하세요.' } : state.draftPost;
          // Only the requester can explicitly choose a short-period routine notice.
          if (candidate?.category === 'NOTICE') {
            candidate.noticeKind = state.requests.some(r => /(?:일상|상시)\s*(?:공고|공지)/.test(r.text)) ? 'ROUTINE' : 'SHORT';
          }
          const normalized = normalizePost(candidate);
          if (normalized.question) return ask(normalized.question);
          post = normalized.post;
        }
        app.assertReady?.();
        if (!forceDuplicate) {
          const duplicates = await duplicateNotices(post, app, ai, state.images);
          if (duplicates.length) {
            state.candidatePayload = { post, images: state.images, forceDuplicate: false };
            state.duplicateCandidate = true;
            state.requestKey = keyOf(state.requestKey, 'confirmed-duplicate');
            const existing = duplicates.map(p => `${String(p.title).replace(/[\r\n]/g,' ').slice(0,100)}\n${link(p.id)}`).join('\n\n');
            return reply(`이미 등록된 것으로 보이는 공고가 있습니다.\n${existing}\n\n그래도 다시 등록할까요?\n별도 등록은 ${prefix} 중복이어도 등록, 중단은 ${prefix} 취소라고 보내주세요. 이 메시지에 답장으로도 보낼 수 있어요.`, undefined, true);
          }
        }
        const op = store.begin({ requestKey: state.requestKey, userKey: user, eventKey: key,
          payload: { post, images: forceDuplicate ? state.candidatePayload.images : state.images, forceDuplicate } });
        return await publish(op);
      }
      const unavailable = unsupportedQuestion(text);
      if (unavailable) return reply(unavailable);
      const history = chats.get(user)?.turns ?? [];
      const context = e.botReply ? { replyTo: e.botReply.text, roomContext: e.roomContext ?? [] } : {};
      let question = text;
      const previousScope = scopes.get(user);
      const selection = text.replace(/[.!?。！？\s]/g, '');
      const followup = previousScope && ['전체','전체일정','오늘','오늘만'].includes(selection);
      if (followup) question = `${previousScope.question} (${selection.startsWith('전체') ? '전체 일정' : '오늘 일정'} 조회)`;
      const direct = directSearch(text, todayInKorea(time));
      const decision = !direct && !followup && ai.decision ? await ai.decision({ question, history, ...context }) : null;
      if (decision && (!['site','chat','unavailable'].includes(decision.kind) || !['yes','no'].includes(decision.market) || !['today','all','dated','unspecified'].includes(decision.range))) throw new BotError('ai-decision-response-invalid');
      const market = direct ? direct.category === 'MARKET' : followup || decision?.market === 'yes';
      const range = direct?.category === 'MARKET' ? (direct.date === null ? 'all' : 'today') : followup ? (selection.startsWith('전체') ? 'all' : 'today') : decision?.range;
      if (market && range === 'unspecified') {
        scopes.set(user, { at: time, question: text });
        if (scopes.size > 100) scopes.delete(scopes.keys().next().value);
        return reply(`전체 요일장 일정을 볼까요, 오늘 열리는 장터만 볼까요?\n${prefix} 전체 또는 ${prefix} 오늘로 답해주세요.`);
      }
      scopes.delete(user);
      const route = direct || market ? { kind: 'site' } : decision ?? (ai.route ? await ai.route({ question: text, history, ...context }) : { kind: 'site' });
      if (!route || !['site', 'chat', 'unavailable'].includes(route.kind)) throw new BotError('ai-response-invalid');
      if (route.kind === 'unavailable') return reply(LIVE_UNKNOWN);
      if (route.kind === 'chat') {
        const response = await ai.chat({ question: text, history, ...context });
        if (typeof response !== 'string' || !response.trim()) throw new BotError('ai-response-invalid');
        const clean = response.replace(/[*_`#]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 400);
        if (!clean) throw new BotError('ai-response-invalid');
        if (!isFictionRequest(text) && claimsCurrentWeather(clean)) return reply(WEATHER_UNKNOWN);
        chats.set(user, { at: time, turns: [...history, { question: text.slice(0, 500), answer: clean }].slice(-3) });
        if (chats.size > 100) chats.delete(chats.keys().next().value);
        return reply(clean);
      }
      const input = searchInput(direct ?? await ai.search({ question, today: todayInKorea(time), ...context }));
      if (market) {
        input.category = 'MARKET';
        if (range === 'all') input.date = null;
        if (range === 'today') input.date = todayInKorea(time);
      }
      const targetedNotice = input.category === 'NOTICE' && !!input.query.trim();
      const scope = direct?.noticeScope.toLowerCase() ?? noticeScope(text, { targetedNotice });
      input.noticeScope = scope.toUpperCase();
      let found = publicResults(await app.search(input));
      if (targetedNotice && !found.posts.length && ai.selectNotices) {
        const broad = publicResults(await app.search({ ...input, query: '' }));
        broad.posts = await filterNotices(broad.posts, scope, todayInKorea(time));
        if (broad.posts.length) {
          const selected = await ai.selectNotices({ question: text, posts: broad.posts });
          if (!selected || !Array.isArray(selected.ids) || selected.ids.length>4 || selected.ids.some(id=>!broad.posts.some(p=>p.id===id))) throw new BotError('ai-selectNotices-response-invalid');
          broad.posts = broad.posts.filter(p=>selected.ids.includes(p.id));
        }
        found = broad;
      }
      const beforeFilter = found.posts.length;
      found.posts = await filterNotices(found.posts, scope, todayInKorea(time));
      if (!found.posts.length) {
        if (beforeFilter || input.category === 'NOTICE') return reply(`조회 범위에 ${scope === 'routine' ? '일상' : scope === 'all' ? '' : '단기'}공고가 없습니다.${scope === 'short' ? ' 일상공고는 “일상공고 알려줘”로 볼 수 있어요.' : ''}${found.truncated ? ' 일부 자료만 조회되어 검색어를 좁혀 다시 확인해주세요.' : ''}`);
        return reply('조회 범위에서 확인할 자료가 없습니다. 검색어를 바꿔주세요.');
      }
      const groups = [
        { category: 'MARKET', label: '1. 요일장' },
        { category: 'NOTICE', label: '2. 공고' },
        { category: 'FOOD', label: '3. 먹거리' },
      ].map(group => ({ ...group, posts: found.posts.filter(p => p.category === group.category).slice(0, market && range === 'all' ? 15 : 4) }))
        .filter(group => group.posts.length);
      const posts = groups.flatMap(group => group.posts);
      const notices = posts.filter(p => p.category === 'NOTICE');
      const answer = notices.length ? await ai.answer({ question: text, ...found, posts: notices }) : null;
      if (notices.length && (!answer || (typeof answer !== 'string' && !Array.isArray(answer.items)))) throw new BotError('ai-response-invalid');
      const plain = value => String(value ?? '').replace(/https?:\/\/\S+/g, '')
        .replace(/[*_`#]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
      const sections = groups.map(group => {
        const lines = group.posts.map(p => {
          const title = plain(p.title).slice(0, 40);
          if (p.category === 'MARKET') return title;
          if (p.category === 'FOOD') return `${title}\n${link(p.id)}`;
          const item = answer?.items?.find(i => i?.id === p.id && typeof i.summary === 'string');
          const summary = usefulSummary(title, plain(item?.summary ?? '').slice(0, 60), item?.addsInformation);
          return `${title}${summary ? `\n${summary}` : ''}\n${link(p.id)}`;
        });
        return `${group.label}\n${lines.join(group.category === 'MARKET' ? '\n' : '\n\n')}`;
      });
      return reply(sections.join('\n\n') + (found.truncated || found.posts.length > posts.length ? '\n\n일부만 표시했습니다. 검색어를 좁혀주세요.' : ''));

    } catch (error) {
      const code = error instanceof BotError ? error.code : 'processing-failed';
      if (store.pending(user)) return reply(`사이트 등록 결과를 아직 확인하지 못했습니다. ${prefix} 재시도로 같은 요청을 확인·재시도할 수 있습니다.`, code);
      if (code === 'photos-too-large') return reply('사진은 최대 6장, 장당 8MB, 합계 16MB 이내로 보내주세요.', code);
      if (code.startsWith('ai-duplicate-')) return reply(`기존 공고와 중복인지 비교하는 응답을 확인하지 못했습니다. 아직 등록하지 않았으며 입력한 기간은 유지했습니다. ${prefix} 재시도라고 보내주세요.`, code);
      if (code.startsWith('ai-')) {
        const message = state?.registering ? '공고 내용을 정리하지 못했습니다. 입력한 내용은 유지했으니 잠시 후 다시 불러주세요.'
          : '잠깐 답변을 만들지 못했어요. 한 번만 다시 말해주시겠어요?';
        return reply(message, code);
      }
      return reply('지금은 사이트에서 정보를 확인하거나 등록할 수 없습니다. 잠시 후 다시 요청해주세요.', code);
    }
  }
  function process(raw) {
    const key = keyOf(raw?.roomId, raw?.senderId, raw?.id);
    if (inflight.has(key)) return inflight.get(key);
    const task = tail.then(() => processOne(raw));
    tail = task.catch(() => {}); inflight.set(key, task);
    task.finally(() => inflight.delete(key)).catch(() => {});
    return task;
  }
  return { process, acceptsReply, recordSent, close: () => { sessions.clear(); scopes.clear(); chats.clear(); } };
}

function mergeImages(previous, added, sessions, user) {
  const unique = new Map();
  for (const image of [...previous, ...added]) unique.set(keyOf(image.mime, image.base64), image);
  const images = [...unique.values()];
  const size = list => list.reduce((n, i) => n + Buffer.from(i.base64, 'base64').length, 0);
  if (images.length > 6 || size(images) > 16 * 1024 * 1024) throw new BotError('photos-too-large');
  let total = size(images);
  for (const [id, state] of sessions) if (id !== user) total += size(state.images);
  if (total > 64 * 1024 * 1024) throw new BotError('photos-too-large');
  return images;
}

// Whole commands only: mentioning a category inside another request is not a lookup.
export function directSearch(text, today) {
  const command = text.normalize('NFKC').trim().replace(/[.!?。！？]+$/u, '').replace(/\s+/gu, '');
  const commands = {
    '오늘소식': [null, today, 'SHORT'],
    '오늘소식알려줘': [null, today, 'SHORT'],
    '오늘소식알려주세요': [null, today, 'SHORT'],
    '오늘의소식': [null, today, 'SHORT'],
    '오늘의소식알려줘': [null, today, 'SHORT'],
    '오늘의소식알려주세요': [null, today, 'SHORT'],
    '오늘일정': [null, today, 'SHORT'],
    '오늘먹거리': ['FOOD', today, 'SHORT'],
    '오늘장터': ['MARKET', today, 'SHORT'],
    '오늘요일장': ['MARKET', today, 'SHORT'],
    '전체장터': ['MARKET', null, 'SHORT'],
    '전체요일장': ['MARKET', null, 'SHORT'],
    '단기공고': ['NOTICE', null, 'SHORT'],
    '일상공고': ['NOTICE', null, 'ROUTINE'],
    '상시공고': ['NOTICE', null, 'ROUTINE'],
    '전체공고': ['NOTICE', null, 'ALL'],
  };
  if (!Object.hasOwn(commands, command)) return null;
  const [category, date, noticeScope] = commands[command];
  return { query: '', category, date, noticeScope };
}

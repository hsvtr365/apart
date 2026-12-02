const valid = (year,month,day) => {
  const s=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  return !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s ? s : null;
};
// Only a user's explicit period answer may override OCR/model dates. A shortened
// day range inherits a month/year only from an already confirmed period.
export function confirmedPeriod(text, previous, descriptions=[], explicitYear, today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul'}).format(new Date())) {
  const years=[...new Set(descriptions.flatMap(d=>[...(String(d?.text ?? d).matchAll(/\b(20\d{2})\s*(?:년|[-./])/g))].map(m=>m[1])))];
  const year=explicitYear ?? previous?.start?.slice(0,4) ?? (years.length===1?years[0]:today.slice(0,4));
  let m=text.match(/(?:(20\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일?\s*(?:부터|[~〜～–-])\s*(?:(20\d{2})\s*년\s*)?(?:(\d{1,2})\s*월\s*)?(\d{1,2})(?!\d)\s*일?/);
  if(m){
    const startYear=m[1]||year;
    const endMonth=m[5]||m[2];
    const rolls=Number(endMonth)*100+Number(m[6]) < Number(m[2])*100+Number(m[3]);
    const endYear=m[4] || String(Number(startYear)+(rolls?1:0));
    const a=valid(startYear,m[2],m[3]),b=valid(endYear,endMonth,m[6]);
    if(a&&b&&a<=b)return{start:a,end:b};
    return previous;
  }
  const start=text.match(/시작(?:일)?(?:은|는|이|:)?\s*(?:(20\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  const end=text.match(/(?:끝|종료)(?:일)?(?:은|는|이|:)?\s*(?:(20\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  let result={...previous};
  const commonYear=start?.[1]||year;
  if(start){const s=valid(start[1]||commonYear,start[2],start[3]);if(s)result.start=s;}
  if(end){const startYear=result.start?.slice(0,4)||commonYear;const rolls=result.start && Number(end[2])*100+Number(end[3]) < Number(result.start.slice(5,7))*100+Number(result.start.slice(8,10));const e=valid(end[1]||String(Number(startYear)+(rolls?1:0)),end[2],end[3]);if(e)result.end=e;}
  if(!start&&!end&&previous?.start){
    m=text.trim().match(/^(\d{1,2})\s*(?:일)?\s*[~〜～–-]\s*(\d{1,2})\s*일?(?:까지|이지|이야|입니다|요|야|지|\s|[.!?])*$/);
    if(m){const a=valid(year,previous.start.slice(5,7),m[1]),b=valid(year,previous.start.slice(5,7),m[2]);if(a&&b&&a<=b)result={start:a,end:b};}
  }
  if(result.start&&result.end&&result.start>result.end)return previous;
  return Object.keys(result).length?result:undefined;
}
export const isPeriodQuestion = question => /(?:게시|공고|투표|시작|종료|기간|날짜)/.test(question) && /(?:언제|알려|기간|시작일|종료일|시작.*종료)/.test(question);

export function mentionsPeriod(text) {
  return /시작(?:일)?/.test(text) && /끝|종료/.test(text) && /\d{1,2}\s*월/.test(text)
    || /\d{1,2}\s*월\s*\d{1,2}\s*일?\s*(?:부터|[~〜～–-])/.test(text);
}

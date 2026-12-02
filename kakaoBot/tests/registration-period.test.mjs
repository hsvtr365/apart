import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmedPeriod} from '../src/registration-period.mjs';
test('explicit dates persist and abbreviated day correction inherits confirmed year/month',()=>{
 const d=[{text:'2026년 공고, 10월 투표 안내'}];
 const p=confirmedPeriod('시작일은 10월 13일. 끝은 10월29일',undefined,d);
 assert.deepEqual(p,{start:'2026-10-13',end:'2026-10-29'});
 assert.deepEqual(confirmedPeriod('14~29일까지.',p,d),{start:'2026-10-14',end:'2026-10-29'});
 assert.deepEqual(confirmedPeriod('이미 말했는데?',p,d),p);
 assert.deepEqual(confirmedPeriod('2026년 10월 13일부터 10월 29일까지',undefined),p);
});
test('missing year uses current year while invalid dates and explicit inverted years are rejected',()=>{
 assert.deepEqual(confirmedPeriod('시작일은 10월13일 끝은 10월29일',undefined,[],undefined,'2026-10-21'),{start:'2026-10-13',end:'2026-10-29'});
 assert.equal(confirmedPeriod('2026년 2월30일부터 3월1일까지',undefined),undefined);
 assert.equal(confirmedPeriod('2026년 10월29일부터 2026년 10월13일까지',undefined),undefined);
 assert.equal(confirmedPeriod('14~29일까지',undefined,[]),undefined);
});

test('year rollover works with optional day suffix and explicit years take precedence',()=>{
 const parse=(text,descriptions=[])=>confirmedPeriod(text,undefined,descriptions,undefined,'2026-10-21');
 for(const text of ['12월 20 ~ 1월 2일','12월20일~1월2일','시작일은 12월20일 끝은 1월2일']) assert.deepEqual(parse(text),{start:'2026-12-20',end:'2027-01-02'},text);
 assert.deepEqual(parse('2025년 12월20일~1월2일'),{start:'2025-12-20',end:'2026-01-02'});
 assert.deepEqual(parse('12월20일~1월2일',[{text:'2024년 공고'}]),{start:'2024-12-20',end:'2025-01-02'});
 assert.deepEqual(parse('10월13일~10월29일',[{text:'2024년과 2025년 기록'}]),{start:'2026-10-13',end:'2026-10-29'});
 assert.equal(parse('2026년 12월20일~2026년 1월2일'),undefined);
 assert.equal(parse('2월30일~3월2일'),undefined);
 assert.deepEqual(confirmedPeriod('12월20일~1월2일',undefined,[],undefined,'2027-01-01'),{start:'2027-12-20',end:'2028-01-02'});
});

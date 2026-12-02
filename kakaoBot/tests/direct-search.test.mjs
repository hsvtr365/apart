import test from 'node:test';
import assert from 'node:assert/strict';
import { directSearch } from '../src/direct-search.mjs';
test('direct lookup requires a whole command, never a write, negation or explanation',()=>{
  for(const text of ['장터가 뭐야?','오늘 장터 등록해줘','전체 공고 삭제','오늘 먹거리 말고 내일 먹거리','일상공고 등록','오늘일정은 보여주지마','constructor','__proto__']) assert.equal(directSearch(text,'2026-10-21'),null);
  assert.deepEqual(directSearch(' 오늘  일정！ ','2026-10-21'),{query:'',category:null,date:'2026-10-21',noticeScope:'SHORT'});
});

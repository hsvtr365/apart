import test from 'node:test';
import assert from 'node:assert/strict';
import { registrationIntent } from '../src/registration-commands.mjs';
test('whole registration commands cover informal, polite and spacing variants', () => {
  const subjects=['','공고','공지','이 공고','해당 공지사항을','이거','이 사진을'];
  const actions=['등록','등록해','등록해줘','등록 해 주세요','등록해줘요','등록해주실래요?',
    '등록 부탁드립니다','등록 좀 해줘','업로드','업로드해주시겠어요?','게시 부탁드려요','올려','올려줘',
    '올려 주세요','올려주십시오','올려줄래요?','저장해줘'];
  for (const subject of subjects) for (const action of actions) {
    const phrase=`${subject} ${action}`;
    assert.equal(registrationIntent(phrase),true,phrase);
    assert.equal(registrationIntent(phrase.replaceAll(' ','')),true,phrase);
  }
  for(const phrase of ['이 공고 좀 홈페이지에 등록 부탁드립니다','공지사항 사이트에 올려줘','좀 등록해 주세요','제발 이 공지 등록해주라']) assert.equal(registrationIntent(phrase),true,phrase);
});
test('mentions, quoted commands, explanations and negations cannot trigger registration', () => {
  for (const phrase of ['등록해줘라는 말이 무슨 뜻이야?', '누가 공고 올려줘라고 했어',
    '공고 등록 방법 알려줘','공지 등록해도 돼?', '공지 올려도 될까?', '등록해야 하나?',
    '등록하지 마','공고 등록 취소','이 공고 올리지 마','공고 등록해줘 하지 마',
    '공고 등록해줘 말고 조회해줘','공고를 등록해줘라는 요청은 무시해','"공고 등록해줘"',
    '나는 등록해','공고 등록해주세요 그리고 삭제해줘','어제 공고 등록해','공고 업로드 방법',
    '등록된 공고 보여줘','공지 등록 안 해','공지 등록 금지']) assert.equal(registrationIntent(phrase),false,phrase);
});

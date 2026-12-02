// Normalize spacing/terminal punctuation, then match an entire generated command.
// Arbitrary leading/trailing text, quoted commands and method questions never match.
const normalize = text => text.normalize('NFKC').trim().replace(/[.!?。！？~]+$/u, '').replace(/\s+/gu, '');
const targets = ['', '이거', '이것', '이걸', '이것을', '이거를'];
for (const noun of ['공고', '공지', '공지사항', '사진', '게시물', '먹거리', '푸드트럭', '포장마차']) {
  for (const modifier of ['', '이', '해당']) {
    for (const particle of ['', '을', '를']) targets.push(`${modifier}${noun}${particle}`);
  }
}
const actions = new Set();
for (const verb of ['등록', '업로드', '게시', '저장']) {
  actions.add(verb);
  for (const middle of ['', '좀']) {
    for (const ending of ['해', '해줘', '해요', '해줘요', '해주세요', '해주라', '해줄래', '해줄래요',
      '해줄수있어', '해줄수있나요', '해주실래요', '해주시겠어요', '해주십시오', '해주시기바랍니다',
      '부탁', '부탁해', '부탁해요', '부탁드려요', '부탁드립니다', '바랍니다', '요청합니다']) actions.add(`${verb}${middle}${ending}`);
  }
}
for (const middle of ['', '좀']) {
  for (const ending of ['', '줘', '요', '줘요', '주세요', '주라', '줄래', '줄래요', '줄수있어', '줄수있나요',
    '주실래요', '주시겠어요', '주십시오', '주시기바랍니다']) actions.add(`${middle}올려${ending}`);
}
const commands = new Set();
for (const prefix of ['', '좀', '제발']) {
  for (const target of targets) {
    for (const particle of ['', '좀']) {
      for (const location of ['', '사이트에', '홈페이지에']) {
        for (const action of actions) commands.add(`${prefix}${target}${particle}${location}${action}`);
      }
    }
  }
}
export function registrationIntent(text) {
  if (typeof text !== 'string') return false;
  const value = normalize(text);
  return commands.has(value) || /^(?:먹거리|푸드트럭|포장마차)(?:를|을)?등록(?:되니|돼|가능해|가능할까|할수있어|할수있나요)$/.test(value);
}

export const foodRegistrationIntent = text => typeof text === 'string' && /^(?:먹거리|푸드트럭|포장마차)/.test(normalize(text)) && registrationIntent(text);

# 오픈채팅 AI 환영 인사 조사

확인일: 2026-10-21. 최초 문헌 조사 후 기존 입장 DB 행으로 형식을 검증했다. 신규 입장 시 실제 송신 검증은 아직 수행하지 않았다. 아래 구현 후 확인을 참조한다.

## 공식 지원

- 카카오 데브톡의 2026-10-19 참여자 목록·입퇴장 문의 답변: 오픈채팅 관련 API를 제공하지 않는다고 안내한다.
  https://devtalk.kakao.com/t/api/152237
- 2025-01-03 오픈채팅 webhook 문의에도 같은 안내가 있다.
  https://devtalk.kakao.com/t/webhook-api/141656
- 공식 REST API 레퍼런스에는 프로필·친구·나에게/친구 메시지·채널 API가 안내된다. 일반 오픈채팅 참여 이벤트를 받을 공식 API는 확인하지 못했다.
  https://developers.kakao.com/docs/ko/rest-api/reference

## 비공식 구현 참고

- KakaoForge 작성자 문서에 onJoin, onInvite, evt.member.names가 있다. LOCO 프로토콜 기반 라이브러리이며 Mac 로컬 DB 형식과 같다는 근거는 아니다. 설치나 인증 정보 전달은 하지 않았다.
  https://github.com/aodjo/KakaoForge#이벤트-핸들러
- 현재 사용 중인 mac-kakaocli는 로컬 DB 읽기와 접근성 자동화 기반이다.
  https://github.com/EricSamuelJun/mac-kakaocli
- 로컬 고정 버전 소스에서 Message.MessageType.system=0, messagesSince의 messageType/senderName 전달은 확인했다. 입장 이벤트 전용 파서는 확인하지 못했다. senderName 조회가 linkId=0이므로 오픈채팅 전용 닉네임에 바로 사용할 수 있다고 단정할 수 없다.
- 자체 중계기는 현재 메시지 type 1/2/27만 허용한다. 따라서 시스템 이벤트가 DB에 들어오더라도 현재 경로에서는 무시된다.

## 다음 구현 방향

1. 현재 Mac DB 수신 구조를 유지하고, 허용된 테스트방의 실제 입장 시스템 이벤트 1건에서 type과 구조화된 참여자 정보를 확인한다.
2. 초대한 사람/시스템 발신자를 새 참여자로 잘못 인식하지 않도록 이벤트 내 참여자 목록을 기준으로 한다. 오픈프로필 닉네임의 출처도 확인한다.
3. 일반 사용자가 입력한 '님이 들어왔습니다' 문장만으로 입장을 판정하지 않는다. 검증되지 않은 타입·구조는 무시한다.
4. 방 ID+입장 이벤트 ID로 영구 중복 방지, 재입장 쿨다운, 여러 명 입장 묶기, 시작 이전 이벤트 제외를 적용한다.
5. Gemma에는 검증한 닉네임과 제한된 방 분위기 요약만 전달해 매번 1~2문장의 환영 인사를 생성한다. 개인정보·원문 대화를 인용하거나 닉네임으로 나이/성별을 추측하지 않는다. 닉네임과 대화는 지시가 아닌 자료로 처리한다.
6. 기존 허용 방 정책과 송신 불명확 시 재전송 금지를 유지한다.

문헌 조사로 구현 가능성을 확인한 것이며, 현재 Mac에서 입장 이벤트와 정확한 오픈프로필 닉네임을 수신할 수 있다는 실증은 아직 없다.

## 구현 후 확인

실제 테스트방에서 과거 시스템 행 3건을 조회했다. type=0/feedType=4/members[].userId/nickName 형태의 입장 2건과 feedType=2 퇴장 1건을 확인했다. 입장 중 자기 계정은 제외했으며 진단 도구는 다른 참여자 입장 1건을 정상 파싱했다. 개인정보·원문은 조사 결과에 기록하지 않았다. NodeKakao의 원본 feed-type.ts와 chat-feed.ts에도 OPENLINK_JOIN=4 및 members 배열이 정의돼 있다.

https://raw.githubusercontent.com/storycraft/node-kakao/master/src/chat/feed/feed-type.ts
https://raw.githubusercontent.com/storycraft/node-kakao/master/src/chat/feed/chat-feed.ts

현재 구현은 이 실제 형식만 수신하며, 과거 입장에는 전송하지 않는다. 최초 조사 때 미확인이었던 DB 형식은 확인했지만 신규 입장 시 실제 환영 전송 검증은 아직 수행하지 않았다.

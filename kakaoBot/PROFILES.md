# 운영·테스트 실행 (한 폴더, 같은 소스)

작업 폴더: `/Users/suji/app/kakaoBot` (실제 위치 `/Users/suji/Projects/apart/kakaoBot`).
소스 복사본이나 별도 프로젝트 폴더 없이 `src/`를 같이 사용한다.

| 항목 | 운영 | 테스트 |
|---|---|---|
| 실행 | `npm run start:prod` | `npm run start:test` |
| 환경 파일 | `.env.prod` | `.env.test` |
| 대상 방 | 행신 햇빛마을20단지 단톡방 2026 | 테스트오카방 |
| 터널 포트 | 28006 | 28007 |
| 로그·상태·실행 잠금 | `data/prod/` | `data/test/` |

Mac → OCI는 계속 Tailscale `100.92.167.33`만 사용한다. 두 포트는 사이트 내부 API로 연결하는 로컬 SSH 터널이며 인터넷에 공개하지 않는다. 두 환경 모두 같은 사이트 DB에 연결하므로, 나중에 테스트방에서 게시물을 등록하면 같은 사이트에 생성된다.

## 지금 준비한 상태

- 운영·테스트 설정과 인증값을 각각 준비했다. 비밀값은 Git에 포함하지 않는다.
- 운영용 LaunchAgent 파일은 `data/prod/com.village20.mac-bot.prod.plist`에 준비만 했다. macOS LaunchAgents에 설치하거나 로드하지 않았다.
- 운영방 이름은 설정했지만 Mac 카카오톡 DB에서 일치하는 방을 찾지 못했다. `.env.prod`의 ALLOWED_ROOM_IDS는 비어 있으므로 운영용 시작은 차단된다.
- 환영 메시지는 두 설정 모두 꺼두었다.
- 기존 단일 서비스 `com.village20.mac-bot`의 자동 시작은 비활성화했다. 기존 프로세스는 사용자가 이미 중지한 상태이며 새 프로세스는 시작하지 않았다.
- 실제 카카오 메시지 수신·전송 테스트는 하지 않았다. 설정/포트 검사와 가짜 작업을 사용한 공유 전송 잠금 검사만 실행했다.

## 나중에 운영 시작

1. Mac의 카카오톡에 운영방이 보이도록 준비하고 정확한 방 ID를 확인한다.
2. `.env.prod`의 ALLOWED_ROOM_IDS를 그 ID로 설정한다.
3. 기존 `~/.kakaocli/policy.json`의 strictMode/denyByDefault를 유지하면서 운영방의 ID와 정확한 expectedName을 추가한다. 테스트방 항목도 유지한다. 각 봇 프로세스는 자기 설정의 방만 처리한다.
4. 운영용은 아래 명령으로 백그라운드에 올린다.

```sh
cd /Users/suji/app/kakaoBot
npm run service:prod:start
npm run service:prod:status
```

서비스는 GUI 로그인 세션의 LaunchAgent다. 터미널을 닫아도 유지되고 로그인 시 자동 시작된다. Mac 로그아웃·절전·카카오톡 권한은 여전히 실행에 영향을 준다.

```sh
# 현재 운영용 중지
npm run service:prod:stop
# 테스트용만 수동 실행·종료
npm run start:test
# 테스트 종료는 해당 터미널에서 Ctrl+C
```

운영 서비스를 실행한 상태에서 `start:prod`를 추가 실행하면 운영용 실행 잠금이 중복 실행을 막는다. 테스트는 별도 잠금이므로 동시에 실행할 수 있다. 두 프로세스의 카카오 UI 송신은 `data/shared/kakao-send.sqlite`를 통해 순서대로 처리한다.

## 변경과 반영

같은 소스를 수정한 뒤 테스트 프로세스만 재시작한다. 운영에는 원하는 때 운영 서비스를 중지·시작해서 반영한다. 별도 버전 스냅샷·릴리스 폴더는 만들지 않는다. `npm start`는 기존 `.env.mac` 실행과의 호환을 위해 남겨두었으며, 프로필 운영 중에는 혼용하지 않는다.

변경 전 파일은 `data/profile-backup/`에 보관했다. 기존 DB·로그는 삭제하거나 새 프로필로 옮기지 않았다. OCI 서버·사이트·Nginx는 이 작업에서 변경하지 않았다.

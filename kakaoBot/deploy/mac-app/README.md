# 뽀롱봇 실행 앱 (개발 검증)

설치: ~/Applications/PporongBot.app. CFBundleIdentifier=com.village20.pporongbot.
AppKit 네이티브 실행기가 Node24를 자식으로 실행한다. Node/JS 업데이트 때 실행기 바이너리를 재빌드하지 않는다.
현재 인증서가 없어 ad-hoc 서명 사용. 실행기 자체 재빌드 시 승인 유지 보장 불가. 영구 업데이트 식별은 동일 인증서 및 지정 요구사항을 유지한 서명이 필요하다.

개발 실행: `open -n ~/Applications/PporongBot.app --args test`
읽기 전용 점검: `open -n ~/Applications/PporongBot.app --args check`
기존 개발 프로세스와 중복 실행 금지. 운영 LaunchAgent com.village20.mac-bot.prod도 이 앱의 네이티브 실행기에 prod 인수를 전달한다. AssociatedBundleIdentifiers=com.village20.pporongbot. 앱 자체를 재빌드하지 않고 Node 및 JS만 갱신한다.
권한은 시스템 설정에서 사용자가 앱에 승인하며 TCC DB를 수정하지 않는다.
로그와 상태 저장소는 기존 data/test를 재사용한다. 실패한 과거 요청은 재전송하지 않는다.

## 게시기간 상단 분석 도구

JPEG 원본의 EXIF 방향을 적용하고 상단45%만 별도 분석한다. 전체 사진에서 추출된 투표기간은 게시기간으로 재사용하지 않는다. 원본 업로드 파일은 변경하지 않는다.
빌드(저장소 루트):
```sh
xcrun swiftc deploy/mac-app/CropNoticeHeader.swift -o data/crop-notice-header -framework CoreImage -framework ImageIO -framework UniformTypeIdentifiers
```
도구가 없거나 이미지 처리에 실패하면 게시기간을 확정하지 않는다. 임의 파일/URL을 입력받지 않고 검증된 원본 바이트만 stdin으로 전달한다.

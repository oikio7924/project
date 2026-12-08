# rtu-alert — 발전소 장애 카카오톡 알림

모니터링 DB(`monitering`)를 **1분마다**(POLL_SEC) 보고, 발전소마다 **새 수집이 올라오면 바로** 판단해서 발전소 상태가 바뀌면 카카오톡으로 알린다.
사이트에 들어가 보지 않아도 장애·연결 끊김을 바로 알 수 있게 하려는 것.

## 알림 기준 (2026-12-07 사용자 결정)

| 상황 | 언제 | 카톡 |
|---|---|---|
| ☀️ 아침 현황 | 평일 09:00(MORNING_TIME) | 카톡 1통: 숫자 줄 + 섹션 🔴 장애(발전소 아래 같은 에러끼리 묶어 "1·3호 전력망 폴트") / 🟠 통신값 없음 / ⚫ 끊김(이름만 한 줄씩). 목록 없는 섹션은 뺌. 밤사이 변화는 여기로 정리(따로 알림 없음) |
| 🔴 장애 | `DDM_STATUS`=장애가 **새 수집에서 1번**(CONFIRM_CHECKS=1, 12/7 사용자 요청) | 바로. 고장 인버터를 같은 에러끼리 묶어 한 줄씩, 계통 0V면 "정전·차단기 확인" |
| 🟠 통신값 없음 | `DDM_STATUS`=대기 이면서 이번 수집에 **인버터 noData**가 있음(1번) | 바로. 몇 호기 응답 없음 |
| 🟢 복구 | 장애·통신값 없음을 알린 곳이 정상으로 | 바로. "장애 1시간 30분 만에 정상" |
| ⚫ 연결 끊김 | 마지막 수집이 **25분**(STALE_MIN) 넘음, 어제부터 끊긴 곳 포함 | **실시간 알림 없음** → 현황·요약의 ⚫ 끊김 섹션에 이름 |
| 📊 하루 요약 | 평일 18:00(SUMMARY_TIME) | 카톡 1통: 숫자 줄 + 오늘 발생·복구 수 + 현황과 같은 섹션 + 🟢 복구(오늘 복구된 곳). 넘치면 "외 N곳" |
| 🚨 동시 이상 | 한 번에 3곳 이상 | 한 메시지로 묶음 |

- 홈페이지는 `대기`를 "통신값 없음"으로 표시하지만, 대기에는 아침·저녁 인버터 Wait 도 섞여 있어서 **noData 가 있을 때만** 알린다.
- 미개통 등 다른 상태값은 늘 제외. **감시는 평일(월~금) 09:00~18:00, 단 발전소마다 그 위치 일몰 1시간 전까지**(ACTIVE_DAYS·ACTIVE_START·ACTIVE_END·SUNSET_MARGIN_MIN — 해 질 무렵 인버터가 꺼지며 생기는 가짜 장애·통신값 없음 방지, 좌표 DPP_X_LOCATION·DPP_Y_LOCATION, 없으면 광주 기준, 12월 약 16:10~16:30·6월 18:00 끝, 계산 src/sun.js), 밖에서 생긴 변화는 다음 아침 현황에 정리된다. 낮에 재시작해 그날 첫 현황이 늦게 나가면 제목이 "현재 현황".
- 처음 실행하면 지금 장애·통신값 없음인 곳을 한 번 목록으로 보내고, 그 뒤로는 **바뀔 때만** 보낸다(`data/state.json`).
- 카카오 문서는 텍스트 200자라지만 실제 909자도 안 잘려서(12/7 시험) 한 통 1000자까지, 넘치면 "외 N곳". `MUTE_KEYNOS`에 넣은 발전소 번호는 알림·요약에서 뺀다.

## 카카오톡 보내는 방식

- **회사 카카오계정 → 받는 사람 카톡 "친구에게 보내기"** (무료). "나에게 보내기"는 휴대폰 알림이 안 울려서 안 씀.
- 카카오 개발자 앱은 회사 계정 소유. 검수 전이라 **받는 사람은 앱 팀원(뷰어)이면서 앱에 동의하고, 업무폰 카톡 친구**여야 한다.
- 받는 사람 추가: 팀원 초대(카카오계정 이메일) → 업무폰 카톡에 QR로 친구 추가 → 받는 사람이 동의 주소로 동의 → 회사 계정으로 친구 목록 조회해서 uuid 를 `data/kakao_receivers.json` 에 추가.
  대표 이메일과 연락처가 다른 계정은 친구 목록에 안 나올 수 있음(12/7 사례).
- 토큰(`data/kakao_token.json`)은 자동 갱신. 서버가 두 달 넘게 멈추면 회사 계정으로 다시 동의해야 한다.
  토큰 사본을 두 곳에서 쓰지 말 것(갱신 때 한쪽이 끊김).

## 파일

```
src/index.js    실행·스케줄 (--once, --morning, --summary, --kakao-test, --fake 파일)
src/detect.js   상태 판단 (순수 함수)
src/format.js   메시지 문구
src/kakao.js    카카오 발송·토큰 갱신
src/db.js       DB 읽기 (rtualert 계정, SELECT만)
test/detect.test.js   node test/detect.test.js
deploy/install.sh     첫 설치
deploy/update.sh      업데이트 (.env·data 유지)
deploy/start.sh       preview / test / start / restart / status
data/           (서버에만) state.json, alert.log, kakao_token.json, kakao_receivers.json
.env            (서버에만) .env.example 참고
```

## DB 계정

실서버 MariaDB 에 읽기 전용 계정 (2026-12-07 생성):

```sql
CREATE USER 'rtualert'@'localhost' IDENTIFIED BY '...';
GRANT SELECT ON monitering.dy_power_plant        TO 'rtualert'@'localhost';
GRANT SELECT ON monitering.dy_inverter_data_main TO 'rtualert'@'localhost';
GRANT SELECT ON monitering.dy_inverter_data      TO 'rtualert'@'localhost';
GRANT SELECT ON monitering.dy_inverter_error     TO 'rtualert'@'localhost';
```

## 서버 설치 (운영 서버, /var/www/rtu-alert, root pm2)

1. PC에서 배포 파일 `rtu-alert-YYMMDD.tar.gz` 와 비밀 파일(`~/rtu-alert-secrets/env`, `kakao_token.json`, `kakao_receivers.json`)을 dyadmin 홈에 올린다.
2. `sudo bash install.sh ~/rtu-alert-YYMMDD.tar.gz`
3. `sudo nano /var/www/rtu-alert/.env` → `MARIADB_PASSWORD` 입력
4. `sudo bash /var/www/rtu-alert/deploy/start.sh preview` → 지금 이상 목록 확인, 뺄 곳은 `MUTE_KEYNOS`
5. `sudo bash /var/www/rtu-alert/deploy/start.sh start`

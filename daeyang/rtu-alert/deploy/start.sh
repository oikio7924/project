#!/bin/bash
# rtu-alert 실행 관리 (서버에서 root 로 실행)
#   sudo bash start.sh preview   DB 읽기 + 지금 이상인 발전소 목록을 화면에만 출력 (카톡 안 보냄, 상태 파일 안 바꿈)
#   sudo bash start.sh test      카톡 시험 메시지 1통
#   sudo bash start.sh start     pm2 로 상시 실행 시작 (+ pm2 save)
#   sudo bash start.sh restart   .env 바꾼 뒤 다시 시작
#   sudo bash start.sh status    상태·최근 로그
set -euo pipefail
export PATH=/usr/local/bin:$PATH
export PM2_HOME=/root/.pm2
APP=/var/www/rtu-alert
NAME=rtu-alert
cd "$APP"

case "${1:-}" in
  preview)
    TMP=$(mktemp -d)
    echo "=== 처음 시작할 때 알릴 것 (장애·통신값 없음) ==="
    DRY_RUN=1 DATA_DIR="$TMP" node src/index.js --once
    echo "=== 아침 현황 모양 ==="
    DRY_RUN=1 DATA_DIR="$TMP" node src/index.js --morning
    echo "=== 저녁 하루 요약 모양 ==="
    DRY_RUN=1 DATA_DIR="$TMP" node src/index.js --summary
    rm -rf "$TMP"
    echo
    echo "위 목록 중 알림에서 뺄 곳(회수·폐지 현장 등)은 .env 의 MUTE_KEYNOS=번호,번호 에 넣으세요."
    ;;
  test)
    node src/index.js --kakao-test
    ;;
  start)
    pm2 start src/index.js --name "$NAME" --cwd "$APP" --time
    pm2 save
    sleep 2
    pm2 logs "$NAME" --lines 5 --nostream
    ;;
  restart)
    pm2 restart "$NAME" --update-env
    sleep 2
    pm2 logs "$NAME" --lines 5 --nostream
    ;;
  status)
    pm2 describe "$NAME" | grep -E 'status|uptime|restarts' || true
    tail -n 20 "$APP/data/alert.log" 2>/dev/null || true
    ;;
  *)
    sed -n 2,7p "$0"; exit 1;;
esac

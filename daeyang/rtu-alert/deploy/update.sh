#!/bin/bash
# rtu-alert 업데이트 (서버에서 root 로 실행)
#   sudo bash update.sh /home/dyadmin/rtu-alert-YYMMDD.tar.gz
# .env·data(토큰·상태)는 그대로 두고 코드만 바꾼 뒤, 시험 통과하면 (실행 중일 때만) pm2 재시작
set -euo pipefail
export PATH=/usr/local/bin:$PATH
export PM2_HOME=/root/.pm2
PKG="${1:-}"
APP=/var/www/rtu-alert
NAME=rtu-alert

[ -n "$PKG" ] && [ -f "$PKG" ] || { echo "사용법: sudo bash update.sh /home/dyadmin/rtu-alert-YYMMDD.tar.gz"; exit 1; }
[ -f "$APP/.env" ] || { echo "$APP/.env 가 없습니다. 첫 설치는 install.sh"; exit 1; }

echo "[1/4] 새 코드 풀기 (.env·data 유지)"
tar -xzf "$PKG" -C "$APP" --no-same-owner --exclude='.env' --exclude='data'

echo "[2/4] npm install"
cd "$APP"
npm install --omit=dev --no-audit --no-fund

echo "[3/4] 문법·단위 시험"
for f in src/*.js; do node --check "$f"; done
node test/detect.test.js | tail -1

echo "[4/4] 재시작"
if pm2 describe "$NAME" >/dev/null 2>&1; then
  pm2 restart "$NAME" --update-env
  sleep 2
  pm2 logs "$NAME" --lines 5 --nostream
else
  echo "아직 실행 전입니다. 미리보기: sudo bash $APP/deploy/start.sh preview"
fi

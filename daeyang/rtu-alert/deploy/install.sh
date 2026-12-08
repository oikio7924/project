#!/bin/bash
# rtu-alert 첫 설치 (서버에서 root 로 실행)
#   sudo bash install.sh /home/dyadmin/rtu-alert-YYMMDD.tar.gz
# 1) /var/www/rtu-alert 에 풀기  2) npm install  3) 비밀 파일(.env·카카오 토큰·받는 사람) 옮기기
# 4) 문법·단위 시험  5) DB 비밀번호가 비어 있으면 넣는 방법 안내
set -euo pipefail
export PATH=/usr/local/bin:$PATH   # root PATH 에 node·pm2 가 없음

PKG="${1:-}"
APP=/var/www/rtu-alert
SECRETS=/home/dyadmin/rtu-alert-secrets

if [ -z "$PKG" ] || [ ! -f "$PKG" ]; then
  echo "사용법: sudo bash install.sh /home/dyadmin/rtu-alert-YYMMDD.tar.gz"; exit 1
fi
if [ -d "$APP" ]; then
  echo "$APP 가 이미 있습니다. 업데이트는 update.sh 를 쓰세요."; exit 1
fi
for f in env kakao_token.json kakao_receivers.json; do
  [ -f "$SECRETS/$f" ] || { echo "$SECRETS/$f 가 없습니다."; exit 1; }
done

echo "[1/5] 풀기: $APP"
mkdir -p "$APP"
tar -xzf "$PKG" -C "$APP" --no-same-owner

echo "[2/5] npm install"
cd "$APP"
npm install --omit=dev --no-audit --no-fund

echo "[3/5] 비밀 파일 옮기기 (root 전용 600)"
mkdir -p "$APP/data"
install -m 600 -o root -g root "$SECRETS/env" "$APP/.env"
install -m 600 -o root -g root "$SECRETS/kakao_token.json" "$APP/data/kakao_token.json"
install -m 600 -o root -g root "$SECRETS/kakao_receivers.json" "$APP/data/kakao_receivers.json"
chmod 700 "$APP/data"
rm -rf "$SECRETS"

echo "[4/5] 문법·단위 시험"
for f in src/*.js; do node --check "$f"; done
node test/detect.test.js | tail -1

echo "[5/5] DB 비밀번호 확인"
if grep -q '^MARIADB_PASSWORD=$' "$APP/.env"; then
  echo
  echo "설치 완료. 이제 DB 비밀번호를 직접 넣어 주세요:"
  echo "  sudo nano $APP/.env      → MARIADB_PASSWORD= 뒤에 rtualert 비밀번호 입력, Ctrl+O 저장, Ctrl+X 나가기"
  echo "그다음 미리보기(카톡 안 보냄):"
  echo "  sudo bash $APP/deploy/start.sh preview"
else
  echo "설치 완료. 미리보기: sudo bash $APP/deploy/start.sh preview"
fi

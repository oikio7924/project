-- 2026-12-07 장비이력에 회수일 칸 추가
-- 회수일을 넣고 저장하면 그 장비의 발전소 연결(rtm_device_plant)이 같은 날짜로 해제된다 (server.js closeLinksOnRemove)
ALTER TABLE rtm_device
  ADD COLUMN removed_date DATE NULL COMMENT '회수일 (현장에서 떼어 온 날), 사용 중·미설치 장비는 빈칸' AFTER install_date;

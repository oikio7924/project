-- 태양광 발전소 인허가 일정관리 스키마
-- 실행 예시: mysql -u계정 -p DB명 < db/schema.sql
--
-- 테이블 prefix: bdm_ (Biz Dev Management)
-- 데이터베이스: monitoring (세금계산서와 동일 DB 공유)
-- 서버 포트: 3001

-- ─────────────────────────────────────────────
-- 발전소 인허가 정보
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bdm_plants (
  id                          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY COMMENT '발전소 ID',

  -- 기본 정보
  plant_name                  VARCHAR(255) NOT NULL                  COMMENT '발전소 명',
  owner_name                  VARCHAR(255) NOT NULL DEFAULT ''       COMMENT '사업자 명',
  contact                     VARCHAR(100) NOT NULL DEFAULT ''       COMMENT '연락처',
  address                     VARCHAR(500) NOT NULL DEFAULT ''       COMMENT '소재지',
  capacity                    VARCHAR(100) NOT NULL DEFAULT ''       COMMENT '용량 (예: 999kW)',
  install_type                VARCHAR(100) NOT NULL DEFAULT ''       COMMENT '설치형태 (지상형/건물형/수상형 등)',
  memo                        TEXT                  NULL             COMMENT '메모',

  -- 발전사업 인허가
  power_biz_permit_scheduled  DATE          NULL                     COMMENT '발전사업허가예정일',
  power_biz_permit_date       DATE          NULL                     COMMENT '발전사업허가일',
  power_biz_permit_expire     DATE          NULL                     COMMENT '발전사업만료일',

  -- 개발행위 인허가
  dev_permit_date             DATE          NULL                     COMMENT '개발행위허가일',
  dev_permit_expire           DATE          NULL                     COMMENT '개발행위만료일',

  -- PPA (전력구매계약)
  ppa_receive_date            DATE          NULL                     COMMENT 'PPA 접수일',
  ppa_receive_capacity        VARCHAR(100) NOT NULL DEFAULT ''       COMMENT 'PPA 접수용량',

  -- 준공 및 운전
  dev_completion_date         DATE          NULL                     COMMENT '개발행위준공일',
  commercial_operation_date   DATE          NULL                     COMMENT '상업운전개시일',

  -- NAS 서류 연결 (읽기 전용)
  nas_folder                  VARCHAR(1000) NULL                     COMMENT 'NAS 서류 폴더 전체 경로 (.env NAS_ROOT 아래만 허용, NULL=연결 안 함). bd-web은 이 폴더를 읽기만 함',

  -- 메타
  created_at                  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP            COMMENT '등록일시',
  updated_at                  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
                                           ON UPDATE CURRENT_TIMESTAMP                  COMMENT '수정일시',

  -- 인덱스 (만료일 기준 조회 빈도 높음)
  INDEX idx_bdm_power_expire  (power_biz_permit_expire),
  INDEX idx_bdm_dev_expire    (dev_permit_expire),
  INDEX idx_bdm_plant_name    (plant_name),
  INDEX idx_bdm_created       (created_at)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='태양광 발전소 인허가 정보';

-- ─────────────────────────────────────────────
-- 발전소 첨부파일 (다중, 발전소당 최대 50개)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bdm_plant_files (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  plant_id          INT UNSIGNED NOT NULL                       COMMENT 'bdm_plants.id',
  original_filename VARCHAR(500) NOT NULL                       COMMENT '업로드 당시 원본 파일명',
  file_size         INT UNSIGNED NOT NULL DEFAULT 0              COMMENT '파일 크기(byte)',
  uploaded_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bdm_plant_files_plant (plant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='발전소별 첨부 서류. 실제 파일은 uploads/plant-docs/<plant_id>/<file_id>.<ext>에 저장';

-- ─────────────────────────────────────────────
-- 로그인 계정
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bdm_users (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username          VARCHAR(100) NOT NULL UNIQUE                COMMENT '아이디',
  password          VARCHAR(255) NOT NULL                       COMMENT 'bcrypt 해시',
  login_fail_count  INT NOT NULL DEFAULT 0                      COMMENT '로그인 실패 횟수',
  is_locked         TINYINT(1) NOT NULL DEFAULT 0                COMMENT '계정 잠금 여부',
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='bd-web 로그인 계정';

-- ─────────────────────────────────────────────
-- 발전소 정보 변경 이력 (history.js 가 기록)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bdm_plant_history (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY COMMENT '이력 ID',
  plant_id INT UNSIGNED NOT NULL COMMENT 'bdm_plants.id (삭제된 발전소의 번호도 그대로 남음)',
  plant_name VARCHAR(255) NOT NULL DEFAULT '' COMMENT '변경 당시 발전소 명',
  action VARCHAR(20) NOT NULL COMMENT 'create=등록, update=수정, delete=삭제, nas=NAS 폴더 연결·변경·해제, file=첨부파일 삭제, revert=되돌리기, restore=삭제한 발전소 복구',
  source VARCHAR(20) NOT NULL DEFAULT 'web' COMMENT 'web=화면에서 입력, excel=엑셀 등록, auto=서류 폴더 자동 연결',
  username VARCHAR(100) NOT NULL DEFAULT '' COMMENT '작업한 로그인 아이디 (bdm_users.username)',
  changes LONGTEXT NOT NULL COMMENT '바뀐 칸 목록 JSON [{field, old, new}], 빈 값은 빈 문자열',
  ref_id INT UNSIGNED NULL DEFAULT NULL COMMENT 'revert·restore일 때 대상이 된 이력 ID, 그 외 NULL',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '작업 일시',
  INDEX idx_bdm_history_plant (plant_id, id),
  INDEX idx_bdm_history_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='발전소 정보 변경 이력 (bd-web)';

-- ─────────────────────────────────────────────
-- 업무 메모 (memos.js)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bdm_memos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY COMMENT '메모 ID',
  content TEXT NOT NULL COMMENT '메모 내용 (최대 5000자)',
  due_date DATE NULL DEFAULT NULL COMMENT '할 날짜 (캘린더에 표시), 없으면 NULL',
  plant_id INT UNSIGNED NULL DEFAULT NULL COMMENT '관련 발전소 bdm_plants.id, 없으면 NULL',
  assignee VARCHAR(50) NOT NULL DEFAULT '' COMMENT '담당자 이름 (직접 입력), 없으면 빈 문자열',
  priority TINYINT NOT NULL DEFAULT 2 COMMENT '중요도 1=높음, 2=보통, 3=낮음',
  pinned TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=목록 맨 위에 고정, 0=고정 안 함',
  done_at DATETIME NULL DEFAULT NULL COMMENT '완료로 체크한 일시, NULL=아직 안 함',
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '삭제한 일시 (화면에는 안 나오고 DB에만 남음), NULL=삭제 안 함',
  username VARCHAR(100) NOT NULL DEFAULT '' COMMENT '적은 로그인 아이디 (bdm_users.username)',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '적은 일시',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막으로 바꾼 일시',
  INDEX idx_bdm_memos_open (deleted_at, done_at, due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='업무 메모 (bd-web)';

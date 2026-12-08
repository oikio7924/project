'use strict';
// rtu-alert — 발전소 장애·연결 끊김·복구를 카카오톡 "나에게 보내기"로 알림
//
//   node src/index.js              상시 실행 (pm2) — POLL_SEC(60)초마다 확인, 새 수집이 올라온 발전소만 판단, SUMMARY_TIME 에 하루 요약
//   node src/index.js --once       한 번만 확인 (상태 파일 반영, 알림 발송)
//   node src/index.js --summary    하루 요약 지금 보내기
//   node src/index.js --morning    아침 현황 지금 보내기 (상태 기준도 다시 잡음)
//   node src/index.js --kakao-test 카톡 시험 메시지
//   node src/index.js --fake <file.json> [--once]   DB 대신 가짜 스냅샷(시험용, DRY_RUN 권장)

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const { evaluate, ymd } = require('./detect');
const { eventMessages, summaryMessages, morningMessages } = require('./format');
const { Kakao } = require('./kakao');
const { sunTimes } = require('./sun');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const argVal = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };

const DATA_DIR = path.resolve(path.join(__dirname, '..'), process.env.DATA_DIR || './data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LOG_FILE = path.join(DATA_DIR, 'alert.log');

const cfg = {
  activeStart: process.env.ACTIVE_START || '09:00',
  activeEnd: process.env.ACTIVE_END || '18:00',
  // 감시 요일 (0=일 … 6=토), 기본 평일 1~5
  activeDays: new Set((process.env.ACTIVE_DAYS || '1,2,3,4,5').split(',').map((x) => Number(x.trim())).filter((x) => x >= 0 && x <= 6)),
  // 몇 초마다 DB 를 볼지 — 발전소마다 새 수집이 올라오면 그때만 판단하므로 짧게 둬도 같은 데이터를 두 번 세지 않음
  pollSec: Math.max(20, Number(process.env.POLL_SEC || 60)),
  confirmChecks: Math.max(1, Number(process.env.CONFIRM_CHECKS || 1)),
  staleMin: Number(process.env.STALE_MIN || 25),
  summaryTime: (process.env.SUMMARY_TIME || '').trim(),
  // 아침 현황 보내는 시각 (감시 요일에만, 비우면 안 보냄) — 보통 ACTIVE_START 와 같게
  morningTime: (process.env.MORNING_TIME === undefined ? '09:00' : process.env.MORNING_TIME).trim(),
  mute: new Set((process.env.MUTE_KEYNOS || '').split(',').map((s) => s.trim()).filter(Boolean)),
  // 해 질 무렵 인버터가 꺼지며 생기는 가짜 장애·통신값 없음 방지: 일몰 N분 전에 실시간 감시 끝 (비우면 안 씀) — 12/7 사용자 요청
  sunsetMarginMin: process.env.SUNSET_MARGIN_MIN === '' ? null : Number(process.env.SUNSET_MARGIN_MIN || 60),
  sunLat: Number(process.env.SUN_LAT || 35.16),
  sunLon: Number(process.env.SUN_LON || 126.85),
};

const dbCfg = {
  host: process.env.MARIADB_HOST || '127.0.0.1',
  port: Number(process.env.MARIADB_PORT || 3306),
  user: process.env.MARIADB_USER || '',
  password: process.env.MARIADB_PASSWORD || '',
  database: process.env.MARIADB_DATABASE || 'monitering',
};

function stamp() {
  const d = new Date();
  return `${ymd(d)} ${d.toTimeString().slice(0, 8)}`;
}
function log(msg) {
  const line = `[${stamp()}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) { /* 무시 */ }
}

const kakao = new Kakao({
  restApiKey: process.env.KAKAO_REST_API_KEY,
  clientSecret: process.env.KAKAO_CLIENT_SECRET,
  tokenFile: path.join(DATA_DIR, 'kakao_token.json'),
  linkUrl: process.env.KAKAO_LINK_URL || 'https://dymonitering.co.kr',
  dryRun: process.env.DRY_RUN === '1',
  log,
});

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (_) { return {}; }
}
function writeState(s) {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}

function toMin(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// 감시 시간(전체): 감시 요일 ACTIVE_START~ACTIVE_END. 발전소마다 끝나는 시각은 아래 plantEndMin
function inActive(now) {
  if (!cfg.activeDays.has(now.getDay())) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  return m >= toMin(cfg.activeStart) && m <= toMin(cfg.activeEnd);
}

// 발전소 좌표(DPP_X_LOCATION=위도, DPP_Y_LOCATION=경도)가 국내 범위면 그 위치, 아니면 기본(광주)
function plantLatLng(p) {
  const lat = Number(p.lat); const lng = Number(p.lng);
  if (lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132) return { lat, lng, own: true };
  return { lat: cfg.sunLat, lng: cfg.sunLon, own: false };
}

// 발전소별 오늘 실시간 감시 끝(분): ACTIVE_END 와 (그 위치 일몰 − SUNSET_MARGIN_MIN) 중 이른 쪽
function plantEndMin(p, now) {
  const end = toMin(cfg.activeEnd);
  if (cfg.sunsetMarginMin === null || Number.isNaN(cfg.sunsetMarginMin)) return end;
  const { lat, lng } = plantLatLng(p);
  const t = sunTimes(now, lat, lng);
  if (!t) return end;
  return Math.min(end, t.sunset.getHours() * 60 + t.sunset.getMinutes() - cfg.sunsetMarginMin);
}

// 지금 감시가 끝난 발전소 keyno 들 + 하루 한 번 로그(가장 이른·늦은 끝 시각, 좌표 없는 곳 수)
let lastEndLogDay = null;
function asleepKeys(snap, now) {
  const m = now.getHours() * 60 + now.getMinutes();
  const ends = snap.map((p) => ({ k: String(p.keyno), end: plantEndMin(p, now) }));
  if (lastEndLogDay !== ymd(now) && ends.length) {
    lastEndLogDay = ymd(now);
    const e = ends.map((x) => x.end);
    const noPos = snap.filter((p) => !plantLatLng(p).own).length;
    log(`오늘 발전소별 실시간 감시 끝: ${hhmm(Math.min(...e))}~${hhmm(Math.max(...e))}`
      + (cfg.sunsetMarginMin !== null ? ` (각 위치 일몰 − ${cfg.sunsetMarginMin}분, 최대 ${cfg.activeEnd}, 좌표 없는 ${noPos}곳은 광주 기준)` : ''));
  }
  return new Set(ends.filter((x) => m > x.end).map((x) => x.k));
}

async function snapshot() {
  const fake = argVal('--fake');
  if (fake) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(fake), 'utf8'));
    return raw.map((p) => ({ ...p, lastDate: p.lastDate ? new Date(p.lastDate) : null }));
  }
  return require('./db').loadSnapshot(dbCfg);
}

async function sendAll(msgs) {
  for (const m of msgs) {
    const one = m.replace(/\n+/g, ' / ');
    try { await kakao.send(m); log((kakao.dryRun ? '미리보기(안 보냄): ' : '카톡 보냄: ') + one); }
    catch (e) { log('카톡 실패: ' + e.message + ' / ' + one); }
  }
}

let lastQuietLog = 0;
async function check({ force = false } = {}) {
  const now = new Date();
  if (!force && !inActive(now)) return;
  const t0 = Date.now();
  const snap = await snapshot();
  const prev = readState();
  const asleep = force ? new Set() : asleepKeys(snap, now);
  const { state, events } = evaluate(snap, prev, now, cfg, { asleep });
  state.lastCheck = now.toISOString();
  state.names = Object.fromEntries(snap.map((p) => [String(p.keyno), p.name]));
  writeState(state);
  // 1분마다 로그가 쌓이지 않게: 알림이 있거나 10분에 한 번만 (DB 조회 시간도 같이)
  if (force || events.length || Date.now() - lastQuietLog >= 10 * 60000) {
    log(`확인: 발전소 ${snap.length}곳, 새 수집 ${state.freshCount || 0}곳, 알림 ${events.length}건 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
    lastQuietLog = Date.now();
  }
  if (events.length) await sendAll(eventMessages(events, now));
}

// 아침 현황: 지금 상태를 기준으로 다시 잡고(밤사이 변화는 알림 대신 현황에 포함) 전체 현황을 보냄
async function morning() {
  const now = new Date();
  const snap = await snapshot();
  const { state, classified } = evaluate(snap, readState(), now, cfg, { rebaseline: true });
  state.lastCheck = now.toISOString();
  state.names = Object.fromEntries(snap.map((p) => [String(p.keyno), p.name]));
  state.lastMorningDay = ymd(now);
  writeState(state);
  log(`아침 현황: 발전소 ${classified.length}곳`);
  await sendAll(morningMessages(classified, state, now));
}

async function summary() {
  const now = new Date();
  const state = readState();
  if (state.day && state.day !== ymd(now)) { state.dayLog = []; }
  let snap = [];
  try { snap = await snapshot(); } catch (e) { log('요약용 데이터 읽기 실패(이름만 보냄): ' + e.message); }
  const msgs = summaryMessages(state, now, snap);
  const days = kakao.refreshDaysLeft();
  if (days !== null && days <= 14) msgs.push(`⚠️ 카톡 알림 로그인이 ${days}일 뒤 만료됩니다. 다시 동의가 필요할 수 있어요.`);
  await sendAll(msgs);
}

// 다음 확인까지 (분·초 경계에 맞춤: 60초면 매분 0초)
function msUntilNextCheck() {
  const ms = cfg.pollSec * 1000;
  return ms - (Date.now() % ms) + 500;
}

async function loop() {
  log(`시작 — 아침 현황 ${cfg.morningTime || '없음'}, ${cfg.pollSec}초마다 확인(새 수집이 올라온 발전소만 판단), 감시 ${[...cfg.activeDays].map((d) => '일월화수목금토'[d]).join('')} ${cfg.activeStart}~${cfg.activeEnd}${cfg.sunsetMarginMin !== null ? `(발전소별 일몰 ${cfg.sunsetMarginMin}분 전까지)` : ''}, 연속 ${cfg.confirmChecks}회 확인, 요약 ${cfg.summaryTime || '없음'}${kakao.dryRun ? ', DRY_RUN' : ''}`);
  let lastSummaryDay = readState().lastSummaryDay || null;
  const tick = async () => {
    try {
      const now = new Date();
      const st = readState();
      if (cfg.morningTime && cfg.activeDays.has(now.getDay()) && st.lastMorningDay !== ymd(now)
          && now.getHours() * 60 + now.getMinutes() >= toMin(cfg.morningTime)
          && (!cfg.summaryTime || now.getHours() * 60 + now.getMinutes() < toMin(cfg.summaryTime))) {
        await morning();
      } else {
        await check();
      }
    } catch (e) { log('확인 실패: ' + (e.stack || e.message)); }
    try {
      const now = new Date();
      if (cfg.summaryTime && cfg.activeDays.has(now.getDay()) && lastSummaryDay !== ymd(now) && now.getHours() * 60 + now.getMinutes() >= toMin(cfg.summaryTime)) {
        await summary();
        lastSummaryDay = ymd(now);
        const s = readState(); s.lastSummaryDay = lastSummaryDay; writeState(s);
      }
    } catch (e) { log('요약 실패: ' + (e.stack || e.message)); }
    setTimeout(tick, msUntilNextCheck());
  };
  setTimeout(tick, msUntilNextCheck());
}

(async () => {
  try {
    if (has('--kakao-test')) { await kakao.send(`🟢 대양 RTU 알림 시험\n${stamp()}`); log('카톡 시험 보냄'); }
    else if (has('--summary')) await summary();
    else if (has('--morning')) await morning();
    else if (has('--once')) await check({ force: true });
    else { await loop(); return; }
  } catch (e) { log('오류: ' + (e.stack || e.message)); process.exitCode = 1; }
  if (!args.includes('--fake')) { try { await require('./db').close(); } catch (_) { /* 무시 */ } }
})();

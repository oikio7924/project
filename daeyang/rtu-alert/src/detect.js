'use strict';
// 상태 판단 — DB·카카오와 분리된 순수 함수 (test/detect.test.js 로 시험)
//
// snapshot: [{ keyno, name, ddmStatus, lastDate(Date|null), inverters:[{name, workMode, error, va, vb, vc, connDate}] }]
// state:    { plants: { [keyno]: { status, since, pending, pendingCount, alerted } }, day, dayLog: [] }
// 반환:     { state, events: [{ type:'problem'|'recover'|'baseline', ... }] }
//
// 사용자 기준(2026-12-07):
//   장애·통신값 없음 → 바로 알림(새 수집 연속 CONFIRM_CHECKS 회) + 복구 알림
//   연결 끊김        → 실시간 알림 없음, 저녁 하루 요약에만
//   대기(Wait 만)    → 정상 취급 (아침·저녁 인버터 대기)

const OK = 'ok';
const FAULT = '장애';
const NODATA = '통신값 없음';      // 사이트 '대기' 중 인버터 무응답(noData)이 있는 경우 (홈페이지 표기와 같음)
const LOST = '연결 끊김';
const IGNORE = 'ignore';
const ALERT_STATUSES = new Set([FAULT, NODATA]);

// 이번 수집(마지막 메인 행 시각 근처)의 인버터 행만
function currentInverters(p) {
  const inv = p.inverters || [];
  if (!p.lastDate) return inv;
  const base = p.lastDate.getTime();
  return inv.filter((i) => !i.connDate || Math.abs(new Date(i.connDate).getTime() - base) <= 10 * 60000);
}

const KNOWN = new Set(['', '정상', '대기', '장애', '연결 끊김']);

function normalize(p, now, cfg) {
  const s = (p.ddmStatus || '').trim();
  if (!KNOWN.has(s)) return IGNORE;                               // 미개통 등은 늘 제외
  if (!p.lastDate) return LOST;                                   // 최근 이틀 수집 기록 없음
  const ageMin = (now - p.lastDate) / 60000;
  if (ageMin >= cfg.staleMin) return LOST;                        // 수집이 멈춤
  if (s === '연결 끊김') return LOST;
  if (s === '장애') return FAULT;
  if (s === '대기') {
    const noData = currentInverters(p).some((i) => /^nodata$/i.test(String(i.workMode || '').trim()));
    return noData ? NODATA : OK;
  }
  if (s === '정상') return OK;
  return IGNORE;                                                  // 미개통 등
}

function ymd(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

// opts.rebaseline: 아침 현황 때 — 지금 상태를 그대로 기준으로 삼음(알림 이벤트 없음, 현황 메시지가 대신함)
function evaluate(snapshot, prevState, now, cfg, opts = {}) {
  const state = JSON.parse(JSON.stringify(prevState || {}));
  state.plants = state.plants || {};
  const today = ymd(now);
  if (state.day !== today) { state.day = today; state.dayLog = []; }
  const events = [];
  const firstRun = !state.initialized;
  const rebaseline = !!opts.rebaseline;
  const classified = [];
  const iso = now.toISOString();
  let fresh = 0;

  for (const p of snapshot) {
    if (cfg.mute.has(String(p.keyno))) continue;
    const cur = normalize(p, now, cfg);
    if (cur === IGNORE) continue;
    classified.push({ plant: p, status: cur });
    const key = String(p.keyno);
    const st = state.plants[key];
    const seen = p.lastDate ? p.lastDate.toISOString() : null;

    // 이 발전소는 오늘 감시 끝(자기 위치 일몰 − N분 지남) → 판단 안 함, 상태 그대로 (해 질 무렵 가짜 장애·통신값 없음 방지)
    if (!rebaseline && st && opts.asleep && opts.asleep.has(key)) continue;

    if (rebaseline && st) {
      // 상태가 그대로면 시작 시각 유지, 바뀌었으면 지금부터. 장애·통신값 없음은 현황으로 알린 셈(alerted)
      const alertNow = ALERT_STATUSES.has(cur);
      Object.assign(st, { status: cur, since: st.status === cur ? st.since : iso, pending: null, pendingCount: 0, pendingSince: null,
        alerted: alertNow || (cur === LOST && st.alerted), seen });
      continue;
    }

    if (firstRun || rebaseline || !st) {
      // 처음 보는 발전소: 기준만 잡음 (첫 실행 때 장애·통신값 없음인 곳은 한 번에 목록으로)
      const alertNow = ALERT_STATUSES.has(cur);
      state.plants[key] = { status: cur, since: iso, pending: null, pendingCount: 0, alerted: alertNow, seen };
      if (alertNow && firstRun) events.push({ type: 'baseline', plant: p, status: cur });
      continue;
    }

    // 1분마다 보더라도 새 수집이 올라온 발전소만 판단 (같은 수집을 두 번 세지 않음). 연결 끊김은 시간 기준이라 늘 판단
    if (cur !== LOST && st.seen === seen) continue;
    st.seen = seen;
    if (cur !== LOST) fresh += 1;

    if (cur === st.status) { st.pending = null; st.pendingCount = 0; st.pendingSince = null; continue; }

    if (cur === OK) {
      // 복구는 바로 (정상 수집이 들어왔다는 것 자체가 확인) — 알린 적 있는 곳만
      if (st.alerted) {
        events.push({ type: 'recover', plant: p, from: st.status, since: st.since });
        state.dayLog.push({ t: iso, keyno: key, name: p.name, kind: 'recover', from: st.status });
      }
      Object.assign(st, { status: OK, since: iso, pending: null, pendingCount: 0, pendingSince: null, alerted: false });
      continue;
    }

    if (cur === LOST) {
      // 연결 끊김은 조용히 상태만 바꿈 (하루 요약에 나옴). 이미 알린 장애는 alerted 유지 → 나중에 정상이면 복구 알림
      Object.assign(st, { status: LOST, since: iso, pending: null, pendingCount: 0, pendingSince: null });
      continue;
    }

    // 장애·통신값 없음으로 바뀜 → CONFIRM_CHECKS 번 연속이면 알림
    if (st.pending === cur) st.pendingCount += 1;
    else { st.pending = cur; st.pendingCount = 1; st.pendingSince = iso; }
    if (st.pendingCount >= cfg.confirmChecks) {
      const since = st.pendingSince || iso;                          // 처음 감지한 때부터
      events.push({ type: 'problem', plant: p, status: cur, from: st.status, since });
      state.dayLog.push({ t: since, keyno: key, name: p.name, kind: 'problem', status: cur });
      Object.assign(st, { status: cur, since, pending: null, pendingCount: 0, pendingSince: null, alerted: true });
    }
  }
  // 마지막 수집 시각 기억 (하루 요약의 "연결 끊김 — 마지막 수집" 표시용)
  for (const p of snapshot) {
    const st = state.plants[String(p.keyno)];
    if (st) st.last = p.lastDate ? p.lastDate.toISOString() : (st.last || null);
  }
  state.freshCount = fresh;
  state.initialized = true;
  return { state, events, classified };
}

module.exports = { evaluate, normalize, currentInverters, ymd, OK, FAULT, NODATA, LOST };

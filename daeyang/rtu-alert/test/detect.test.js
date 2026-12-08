'use strict';
// 상태 판단·문구 시험 (DB·카카오 없이) — node test/detect.test.js
const assert = require('assert');
const { evaluate, OK } = require('../src/detect');
const { eventMessages, summaryMessages, MAX_LEN } = require('../src/format');

const cfg = { staleMin: 25, confirmChecks: 2, mute: new Set(['182']) };
const at = (hm) => new Date(`2026-12-07T${hm}:00+09:00`);
const inv = (n, mode, err, v, t) => Array.from({ length: n }, (_, i) => ({ name: `인버터 ${i + 1}호`, workMode: mode(i), error: err(i), va: v, vb: v, vc: v, connDate: t }));

// s126: 정상/장애, s130: 정상/nodata/wait, s87: 정상 or 'stale'
function plants(t, { s126 = '정상', s130 = '정상', s87 = '정상', last87 } = {}) {
  const T = at(t);
  const p126 = s126 === '장애'
    ? { ddmStatus: '장애', inverters: inv(5, () => 'Fault', () => '전력망 폴트', 0, T) }
    : { ddmStatus: '정상', inverters: inv(5, () => 'Normal', () => 'Normal', 227, T) };
  const p130 = s130 === 'nodata'
    ? { ddmStatus: '대기', inverters: inv(2, (i) => (i === 1 ? 'noData' : 'Normal'), () => 'Normal', 227, T) }
    : s130 === 'wait'
      ? { ddmStatus: '대기', inverters: inv(2, () => 'Wait', () => 'Normal', 227, T) }
      : { ddmStatus: '정상', inverters: inv(2, () => 'Normal', () => 'Normal', 227, T) };
  return [
    { keyno: 126, name: '광산 1호 태양광발전소', lastDate: T, ...p126 },
    { keyno: 130, name: '봉황동석', lastDate: T, ...p130 },
    { keyno: 87, name: '그린기업', ddmStatus: s87 === '연결 끊김' ? '연결 끊김' : '정상', lastDate: last87 || T, inverters: [] },
    { keyno: 17, name: '정원', ddmStatus: '정상', lastDate: at('06:00'), inverters: [] },   // 오래 끊김
    { keyno: 182, name: '회수된 곳', ddmStatus: '연결 끊김', lastDate: null, inverters: [] },
    { keyno: 999, name: '미개통 곳', ddmStatus: '미개통', lastDate: T, inverters: [] },
  ];
}
const ev = (r) => r.events.map((e) => [e.type, e.plant.keyno, e.status || e.from]);
let state = {};
let r;
const step = (t, opts, nowT) => { r = evaluate(plants(t, opts), state, at(nowT), cfg); state = r.state; return r; };
const show = (label, nowT) => console.log(`${label}:\n` + eventMessages(r.events, at(nowT)).join('\n---\n') + '\n');

// 1) 첫 실행: 126 장애는 목록, 17 연결 끊김은 조용히, 182 MUTE, 999 미개통 무시
step('10:50', { s126: '장애' }, '10:53');
assert.deepStrictEqual(ev(r), [['baseline', 126, '장애']]);
show('첫 실행', '10:53');
assert.strictEqual(state.plants['17'].status, '연결 끊김');
assert.strictEqual(state.plants['182'], undefined);

// 2) 130 통신값 없음 1회 → 없음, 2회 → 알림
step('11:00', { s126: '장애', s130: 'nodata' }, '11:03');
assert.deepStrictEqual(ev(r), []);
step('11:10', { s126: '장애', s130: 'nodata' }, '11:13');
assert.deepStrictEqual(ev(r), [['problem', 130, '통신값 없음']]);
show('통신값 없음', '11:13');
assert.ok(eventMessages(r.events, at('11:13'))[0].includes('2호'));

// 3) 대기인데 Wait 만 → 정상 취급 (복구 알림)
step('11:20', { s126: '장애', s130: 'wait' }, '11:23');
assert.deepStrictEqual(ev(r), [['recover', 130, '통신값 없음']]);

// 4) 87 연결 끊김 → 실시간 알림 없음
step('11:30', { s126: '장애', last87: at('10:50') }, '11:33');
assert.deepStrictEqual(ev(r), []);
assert.strictEqual(state.plants['87'].status, '연결 끊김');
// 87 다시 정상 → 알린 적 없으므로 복구 알림도 없음
step('11:40', { s126: '장애' }, '11:43');
assert.deepStrictEqual(ev(r), []);

// 5) 126 복구 (첫 실행 목록으로 알렸으니 복구 알림)
step('12:40', {}, '12:43');
assert.deepStrictEqual(ev(r), [['recover', 126, '장애']]);
show('복구', '12:43');

// 6) 126 장애 2회 → 알림, 계통 0V 안내
step('13:00', { s126: '장애' }, '13:03');
step('13:10', { s126: '장애' }, '13:13');
assert.deepStrictEqual(ev(r), [['problem', 126, '장애']]);
const m6 = eventMessages(r.events, at('13:13'));
show('장애', '13:13');
assert.ok(m6[0].includes('계통 0V'));

// 7) 장애 알린 뒤 연결 끊김 → 조용히, 나중에 정상 → 복구 알림
step('13:20', { s126: '장애' }, '14:00');                 // 126 마지막 수집 13:20, 40분 지남 → 끊김
assert.deepStrictEqual(ev(r), []);
assert.strictEqual(state.plants['126'].status, '연결 끊김');
step('14:10', {}, '14:13');
assert.deepStrictEqual(ev(r), [['recover', 126, '연결 끊김']]);

// 8) 한 번만 튄 장애 → 알림 없음
step('14:20', { s126: '장애' }, '14:23'); assert.deepStrictEqual(ev(r), []);
step('14:30', {}, '14:33'); assert.deepStrictEqual(ev(r), []);

// 8-2) 1분마다 읽기: 같은 수집(14:40)을 여러 번 봐도 1회로만 셈 → 다음 수집(14:50)에서 2회째 알림
step('14:40', { s126: '장애' }, '14:41'); assert.deepStrictEqual(ev(r), []);
step('14:40', { s126: '장애' }, '14:42'); assert.deepStrictEqual(ev(r), []);
step('14:40', { s126: '장애' }, '14:49'); assert.deepStrictEqual(ev(r), []);
assert.strictEqual(state.freshCount, 0);
step('14:50', { s126: '장애' }, '14:51');
assert.deepStrictEqual(ev(r), [['problem', 126, '장애']]);
step('14:50', { s126: '장애' }, '14:52'); assert.deepStrictEqual(ev(r), []);   // 같은 알림 반복 없음
step('15:00', {}, '15:01'); assert.deepStrictEqual(ev(r), [['recover', 126, '장애']]);

// 8-3) 아침 현황(재기준): 밤사이 126 장애·130 통신값 없음 → 09:00 현황에 나오고, 같은 상태는 다시 알리지 않음
{
  const { morningMessages } = require('../src/format');
  let s2 = JSON.parse(JSON.stringify(state));
  const night = plants('08:50', { s126: '장애', s130: 'nodata' });
  const m = evaluate(night, s2, at('09:00'), cfg, { rebaseline: true });
  s2 = m.state;
  assert.deepStrictEqual(m.events, []);
  const mm = morningMessages(m.classified, s2, at('09:00'));
  console.log('아침 현황:\n' + mm.join('\n---\n') + '\n');
  assert.strictEqual(mm.length, 1);                                 // 현황은 항상 한 통
  assert.ok(mm[0].includes('장애 1') && mm[0].includes('통신값 없음 1'));
  assert.ok(mm[0].includes('🔴 장애\n광산 1호 (계통 0V)\n  1~5호 전력망 폴트\n'));   // 같은 에러는 묶음
  assert.ok(mm[0].includes('🟠 통신값 없음\n봉황동석') && mm[0].includes('⚫ 끊김\n정원'));          // 이름만, 한 줄씩
  for (const x of mm) assert.ok(x.length <= MAX_LEN);
  // 09:10, 09:20 수집에서도 같은 장애 → 알림 없음
  let r2 = evaluate(plants('09:00', { s126: '장애', s130: 'nodata' }), s2, at('09:01'), cfg); s2 = r2.state;
  r2 = evaluate(plants('09:10', { s126: '장애', s130: 'nodata' }), s2, at('09:11'), cfg); s2 = r2.state;
  assert.deepStrictEqual(ev(r2), []);
  // 09:20 126 복구 → 🟢 (현황으로 알린 셈이라)
  r2 = evaluate(plants('09:20', { s130: 'nodata' }), s2, at('09:21'), cfg); s2 = r2.state;
  assert.deepStrictEqual(ev(r2), [['recover', 126, '장애']]);
}

// 9) 하루 요약: 연결 끊김 전부 + 오늘 복구
state.names = { 126: '광산 1호 태양광발전소', 130: '봉황동석', 87: '그린기업', 17: '정원' };
const sm = summaryMessages(state, at('20:13'));
console.log('하루 요약:\n' + sm.join('\n---\n') + '\n');
assert.strictEqual(sm.length, 1);                                  // 요약은 항상 한 통
assert.ok(sm[0].includes('⚫ 끊김\n정원') && sm[0].includes('🟢 복구\n'));
assert.ok(!sm[0].includes('🔴 장애\n'));                             // 목록 없는 섹션은 뺌
assert.ok(sm[0].includes('광산 1호') && !sm[0].includes('태양광'));
for (const m of [...m6, ...sm]) assert.ok(m.length <= MAX_LEN, '1000자 초과: ' + m.length);

// 10) 해 질 무렵: 감시 끝난 발전소(asleep)는 장애·통신값 없음이 와도 판단 안 함, 상태 그대로
{
  let s3 = JSON.parse(JSON.stringify(state));
  let r3 = evaluate(plants('16:00'), s3, at('16:01'), cfg); s3 = r3.state;
  assert.strictEqual(s3.plants['126'].status, OK);
  r3 = evaluate(plants('16:30', { s126: '장애', s130: 'nodata' }), s3, at('16:31'), cfg, { asleep: new Set(['126', '130']) }); s3 = r3.state;
  assert.deepStrictEqual(ev(r3), []);
  assert.strictEqual(s3.plants['126'].status, OK);
  // 다른 발전소(아직 해 있음)는 그대로 판단
  r3 = evaluate(plants('16:40', { s126: '장애' }), s3, at('16:41'), cfg, { asleep: new Set(['130']) }); s3 = r3.state;
  r3 = evaluate(plants('16:50', { s126: '장애' }), s3, at('16:51'), cfg, { asleep: new Set(['130']) });   // 시험 cfg 는 2회 확인
  assert.deepStrictEqual(ev(r3), [['problem', 126, '장애']]);
}

console.log('시험 통과 ✅');

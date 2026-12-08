'use strict';
// 카톡 메시지 문구 — 문서상 200자지만 2026-12-07 실제 283·909자 발송 시험에서 안 잘림 → 1000자로, 넘치면 "외 N곳"·나눠 보냄

const { LOST, FAULT, NODATA, OK, currentInverters } = require('./detect');

const MAX_LEN = 1000;
const ICON = { [FAULT]: '🔴', [NODATA]: '🟠', [LOST]: '⚫' };
const DAY = '일월화수목금토';

function hm(d) {
  const x = new Date(d);
  return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
}

function dur(fromIso, now) {
  const m = Math.max(0, Math.round((now - new Date(fromIso)) / 60000));
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  if (h >= 48) return `${Math.floor(h / 24)}일`;
  return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`;
}

// 발전소 이름만 짧게 (번호 없이, "태양광발전소·태양광 발전소·발전소·태양광·주식회사" 빼고) — 2026-12-07 사용자 요청
function title(p) {
  const raw = String(p.name || '').trim();
  const name = raw
    .replace(/\(?\s*주\s*\)|주식회사|㈜/g, ' ')
    .replace(/태양광\s*발전소|발전소|태양광/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,)])/g, '$1')
    .trim();
  return name || raw || String(p.keyno);
}

function invNum(i) {
  const m = String(i.name || '').match(/(\d+)\s*호/);
  return m ? Number(m[1]) : null;
}
function invNo(i) {
  const n = invNum(i);
  return n !== null ? `${n}호` : String(i.name || '');
}

// 호기 번호 묶기: [1,3] → "1·3호", [1,2,3,5] → "1~3·5호" (3대 이상 이어지면 ~)
function invRange(nums) {
  const n = [...new Set(nums)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < n.length; i++) {
    let j = i;
    while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
    parts.push(j - i >= 2 ? `${n[i]}~${n[j]}` : j > i ? `${n[i]}·${n[j]}` : `${n[i]}`);
    i = j;
  }
  return parts.join('·') + '호';
}

// 고장 인버터를 같은 에러끼리 묶어 한 줄씩: ["  1·3호 전력망 폴트", "  2호 절연 저항 낮음"] + 계통 0V 여부
// (DB DSP_Error_Code 엔 RTU가 번역한 에러 내용만 있음 — 원래 코드 번호는 저장 안 됨)
function faultInverters(p) {
  const bad = currentInverters(p).filter((i) => /fault/i.test(i.workMode || ''))
    .sort((a, b) => (invNum(a) ?? 999) - (invNum(b) ?? 999));
  const groups = new Map();                                        // 에러 → 인버터들 (처음 나온 호기 순)
  for (const i of bad) {
    const err = i.error && i.error !== 'Normal' ? String(i.error).trim().slice(0, 40) : 'Fault';
    if (!groups.has(err)) groups.set(err, []);
    groups.get(err).push(i);
  }
  const lines = [...groups].map(([err, list]) => {
    const nums = list.map(invNum);
    const who = nums.every((x) => x !== null) ? invRange(nums) : list.map(invNo).join('·');
    return `  ${who} ${err}`;
  });
  const zeroV = bad.length > 0 && bad.every((i) => [i.va, i.vb, i.vc].every((v) => v !== null && v !== undefined && Number(v) === 0));
  return { lines, zeroV };
}

// 장애 상세(실시간 알림): 호기별 에러 + 계통 0V 안내
function faultDetail(p) {
  const { lines, zeroV } = faultInverters(p);
  if (zeroV) lines.push('계통 0V → 정전·차단기 확인');
  return lines.join('\n');
}

// 통신값 없음 상세: 몇 호기가 응답 없는지
function noDataDetail(p) {
  const inv = currentInverters(p);
  const nd = inv.filter((i) => /^nodata$/i.test(String(i.workMode || '').trim()));
  if (!nd.length) return '';
  return `인버터 ${nd.length}/${inv.length}대 응답 없음 (${nd.map(invNo).join(', ').slice(0, 60)})`;
}

// 현황·요약용 장애 발전소 블록: "광산 1호 (계통 0V)\n  1호 전력망 폴트\n  2호 …"
function faultBlock(p) {
  const { lines, zeroV } = faultInverters(p);
  return [`${title(p)}${zeroV ? ' (계통 0V)' : ''}`, ...lines].join('\n');
}

const countLine = (f, n, l) => `🔴 장애 ${f} · 🟠 통신값 없음 ${n} · ⚫ 끊김 ${l}`;

// 현황·요약 한 통: 머리 + 섹션(🔴 장애 n / 목록, 🟠 …, ⚫ …, [🟢 …])
// 1000자 넘으면 끊김 → 복구 → 통신값 없음 → 장애 순으로 뒤에서부터 "… 외 N곳"
function sectionMessage(head, sections) {
  const secs = sections.filter((s) => s.items.length).map((s) => ({ ...s, shown: s.items.length }));
  if (!secs.length) return `${head}\n\n이상 없음 👍`;
  const render = () => [head, ...secs.map((s) => {
    const more = s.items.length - s.shown;
    return [s.hdr, ...s.items.slice(0, s.shown), ...(more ? [`… 외 ${more}곳`] : [])].join('\n');
  })].join('\n\n');
  let msg = render();
  for (const key of ['lost', 'recover', 'nodata', 'fault']) {
    const s = secs.find((x) => x.key === key);
    while (s && msg.length > MAX_LEN && s.shown > 0) { s.shown -= 1; msg = render(); }
  }
  return msg.length > MAX_LEN ? msg.slice(0, MAX_LEN - 1) + '…' : msg;
}

function statusSections(faultPlants, nodataNames, lostNames) {
  return [
    { key: 'fault', hdr: "🔴 장애", items: faultPlants.map(faultBlock) },
    { key: 'nodata', hdr: "🟠 통신값 없음", items: nodataNames },
    { key: 'lost', hdr: "⚫ 끊김", items: lostNames },
  ];
}

function eventText(ev, now) {
  const p = ev.plant;
  if (ev.type === 'recover') {
    return `🟢 복구 ${title(p)}\n${ev.from} ${dur(ev.since, now)} 만에 정상`;
  }
  const d = ev.status === FAULT ? faultDetail(p) : ev.status === NODATA ? noDataDetail(p) : '';
  return `${ICON[ev.status] || '⚠️'} ${ev.status} ${title(p)}${d ? '\n' + d : ''}`;
}

// 여러 블록을 1000자 안쪽 메시지 여러 개로 (실시간 알림용)
function pack(blocks, header, sep = '\n\n') {
  const msgs = [];
  let cur = header || '';
  for (const b of blocks) {
    const add = (cur ? sep : '') + b;
    if ((cur + add).length > MAX_LEN && cur) { msgs.push(cur); cur = b; }
    else cur += add;
  }
  if (cur) msgs.push(cur);
  return msgs.map((m) => (m.length > MAX_LEN ? m.slice(0, MAX_LEN - 1) + '…' : m));
}

function eventMessages(events, now) {
  const problems = events.filter((e) => e.type === 'problem');
  const recovers = events.filter((e) => e.type === 'recover');
  const baseline = events.filter((e) => e.type === 'baseline');
  const msgs = [];
  if (baseline.length) {
    msgs.push(...pack(baseline.map((e) => eventText(e, now)), `📋 알림 시작 — 지금 장애·통신값 없음 ${baseline.length}곳`));
  }
  if (problems.length) {
    const header = problems.length >= 3 ? `🚨 ${problems.length}곳 동시 이상 (정전 등 공통 원인 확인)` : '';
    msgs.push(...pack(problems.map((e) => eventText(e, now)), header));
  }
  if (recovers.length) msgs.push(...pack(recovers.map((e) => eventText(e, now))));
  return msgs;
}

// 끊김은 최근에 끊긴 곳부터
const byLastDesc = (a, b) => new Date(b.last || 0) - new Date(a.last || 0);

// 하루 요약 (한 통): 숫자 줄 + 오늘 발생·복구 수 + 🔴/🟠/⚫/🟢 섹션
// snap: 요약 보낼 때 읽은 최신 데이터(장애 에러 내용용), 못 읽으면 이름만
function summaryMessages(state, now, snap = []) {
  const log = state.dayLog || [];
  const names = state.names || {};
  const bySnap = new Map(snap.map((p) => [String(p.keyno), p]));
  const plantOf = (k) => bySnap.get(k) || { keyno: k, name: names[k] || '', inverters: [] };
  const plants = Object.entries(state.plants || {});
  const of = (st) => plants.filter(([, s]) => s.status === st).map(([k]) => k);
  const fault = of(FAULT); const nodata = of(NODATA);
  const lost = plants.filter(([, s]) => s.status === LOST).map(([k, s]) => ({ k, last: s.last })).sort(byLastDesc).map((x) => x.k);
  const todayProbs = new Set(log.filter((l) => l.kind === 'problem').map((l) => l.keyno));
  const recovered = [...new Set(log.filter((l) => l.kind === 'recover').map((l) => l.keyno))]
    .filter((k) => !fault.includes(k) && !nodata.includes(k));
  const head = [
    `📊 ${now.getMonth() + 1}/${now.getDate()}(${DAY[now.getDay()]}) 하루 요약`,
    countLine(fault.length, nodata.length, lost.length),
    `오늘 발생 ${todayProbs.size} · 복구 ${recovered.length}`,
  ].join('\n');
  const nm = (k) => title(plantOf(k));
  const secs = statusSections(fault.map(plantOf), nodata.map(nm), lost.map(nm));
  if (recovered.length) secs.push({ key: 'recover', hdr: "🟢 복구", items: recovered.map(nm) });
  return [sectionMessage(head, secs)];
}

// 아침(현재) 현황 (한 통): 숫자 줄 + 🔴/🟠/⚫ 섹션
function morningMessages(classified, state, now) {
  const by = (st) => classified.filter((c) => c.status === st);
  const fault = by(FAULT); const nodata = by(NODATA);
  const lost = by(LOST)
    .map((c) => ({ c, last: (state.plants[String(c.plant.keyno)] || {}).last || (c.plant.lastDate && new Date(c.plant.lastDate).toISOString()) }))
    .sort(byLastDesc).map((x) => x.c);
  // 낮에 재시작해서 그날 첫 현황이 늦게 나가면 "현재 현황"
  const label = now.getHours() < 10
    ? `☀️ ${now.getMonth() + 1}/${now.getDate()}(${DAY[now.getDay()]}) 아침 현황`
    : `📋 ${now.getMonth() + 1}/${now.getDate()}(${DAY[now.getDay()]}) ${hm(now)} 현재 현황`;
  const head = `${label}\n${countLine(fault.length, nodata.length, lost.length)}`;
  const secs = statusSections(fault.map((c) => c.plant), nodata.map((c) => title(c.plant)), lost.map((c) => title(c.plant)));
  return [sectionMessage(head, secs)];
}

module.exports = { eventMessages, summaryMessages, morningMessages, eventText, title, MAX_LEN };

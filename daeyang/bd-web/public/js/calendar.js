/* 캘린더 메인 로직 */

const state = {
  view: 'monthly',
  year: new Date().getFullYear(),
  month: new Date().getMonth(), // 0-based
  events: [],
  byDate: {},
  yearlyEventDates: new Map(),
};

let alertsData = { overdue: [], upcoming: [] };
let activeAlertTab = 'overdue';

const MONTH_KO = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
const DOW_KO   = ['일','월','화','수','목','금','토'];

/* ── 초기화 ─────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  const ok = await checkLogin();
  if (!ok) return;
  bindLogout();

  document.getElementById('btn-first').addEventListener('click', () => { navigate(-12); });
  document.getElementById('btn-prev').addEventListener('click',  () => { navigate(-1);  });
  document.getElementById('btn-today').addEventListener('click', goToday);
  document.getElementById('btn-next').addEventListener('click',  () => { navigate(1);   });
  document.getElementById('btn-last').addEventListener('click',  () => { navigate(12);  });

  document.getElementById('btn-monthly').addEventListener('click', () => setView('monthly'));
  document.getElementById('btn-yearly').addEventListener('click',  () => setView('yearly'));

  document.getElementById('day-modal-close').addEventListener('click', closeModal);
  document.getElementById('day-modal').addEventListener('click', e => {
    if (e.target === document.getElementById('day-modal')) closeModal();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  document.querySelectorAll('.alerts-tab').forEach(btn => {
    btn.addEventListener('click', () => setAlertTab(btn.dataset.tab));
  });

  document.getElementById('btn-memo-add').addEventListener('click', () => openMemoModal({}, memoChanged));

  loadAlerts(true);
  loadMemos();
  refresh();
  onPlantChanged(() => { loadAlerts(); loadMemos(); refresh(); });
});

/* ── 업무 메모 ───────────────────────────────────────────────────────────── */
function memoChanged() {
  closeModal();
  loadMemos();
  refresh();
}

/* 오른쪽 아래 메모 칸: 아직 안 끝난 메모 (고정 → 날짜 빠른 순) */
async function loadMemos() {
  const list = document.getElementById('memo-side-list');
  let data;
  try { data = await apiGet('api/memos'); }
  catch (e) { list.innerHTML = '<div class="alerts-empty">메모를 불러오지 못했습니다.</div>'; return; }

  const count = document.getElementById('memo-count');
  count.textContent = data.open;
  // 오늘까지 해야 할 메모가 있으면 빨간 숫자
  count.classList.toggle('upcoming', !data.items.some(m => m.due_date && memoDaysLeft(m.due_date) <= 0));

  list.innerHTML = data.items.length ? '' : '<div class="alerts-empty">적어 둔 메모가 없습니다.</div>';
  for (const m of data.items) {
    const n = m.due_date ? memoDaysLeft(m.due_date) : null;
    const item = document.createElement('div');
    item.className = 'alert-item alert-item--memo';
    item.title = [m.content, m.assignee && `담당자: ${m.assignee}`, m.plant_name && `발전소: ${m.plant_name}`].filter(Boolean).join('\n');
    item.innerHTML = `
      <input type="checkbox" class="memo-check" aria-label="완료" title="완료로 바꾸기" />
      ${memoPriorityTag(m)}
      <span class="alert-item-name">${m.pinned ? '📌 ' : ''}${escHtml(m.content)}</span>
      ${m.due_date ? `<span class="alert-item-date">${escHtml(m.due_date.slice(5))}</span>
      <span class="alert-badge${n <= 0 ? ' alert-badge--overdue-dev' : ''}">${n < 0 ? `D+${-n}` : n === 0 ? 'D-day' : `D-${n}`}</span>` : ''}`;
    item.addEventListener('click', () => openMemoModal(m, memoChanged));
    const check = item.querySelector('.memo-check');
    check.addEventListener('click', e => e.stopPropagation());
    check.addEventListener('change', async () => {
      check.disabled = true;
      try {
        await apiSend(`api/memos/${m.id}/state`, 'POST', { done: true });
        toast('완료로 바꿨습니다.', 'success');
      } catch (e) { toast(e.message, 'error'); }
      memoChanged();
    });
    list.appendChild(item);
  }
}

/* ── 네비게이션 ──────────────────────────────────────────────────────────── */
function navigate(monthDelta) {
  if (state.view === 'monthly') {
    const d = new Date(state.year, state.month + monthDelta, 1);
    state.year  = d.getFullYear();
    state.month = d.getMonth();
  } else {
    state.year += (monthDelta > 0 ? 1 : -1);
  }
  refresh();
}

function goToday() {
  const now = new Date();
  state.year  = now.getFullYear();
  state.month = now.getMonth();
  setView('monthly');
}

function setView(v) {
  state.view = v;
  document.getElementById('btn-monthly').classList.toggle('active', v === 'monthly');
  document.getElementById('btn-yearly').classList.toggle('active',  v === 'yearly');
  document.getElementById('view-monthly').style.display = v === 'monthly' ? '' : 'none';
  document.getElementById('view-yearly').style.display  = v === 'yearly'  ? '' : 'none';
  refresh();
}

/* ── 데이터 로딩 ─────────────────────────────────────────────────────────── */
async function refresh() {
  updateTitle();
  try {
    await loadEvents();
    if (state.view === 'monthly') renderMonthly();
    else renderYearly();
    // 날짜 창이 열려 있으면 그 안의 목록도 새 값으로
    if (openDay && document.getElementById('day-modal').style.display !== 'none') openDayModal(openDay, state.byDate[openDay] || []);
  } catch (e) {
    console.error(e);
  }
}

async function loadEvents() {
  let url;
  if (state.view === 'monthly') {
    url = `api/events?year=${state.year}&month=${state.month + 1}`;
  } else {
    url = `api/events?year=${state.year}`;
  }
  const ym = m => `${state.year}-${String(m).padStart(2, '0')}`;
  const [from, to] = state.view === 'monthly'
    ? [`${ym(state.month + 1)}-01`, `${ym(state.month + 1)}-${new Date(state.year, state.month + 1, 0).getDate()}`]
    : [`${ym(1)}-01`, `${ym(12)}-31`];
  const [plantEvents, memoData] = await Promise.all([
    apiGet(url),
    apiGet(`api/memos?done=all&from=${from}&to=${to}`).catch(() => ({ items: [] })),   // 메모를 못 읽어도 달력은 나오게
  ]);
  const events = [
    // 계획은 업무기한 날, 완료한 메모는 완료일에 표시
    ...memoData.items.map(m => ({ type: 'memo', date: m.done_at ? String(m.done_at).slice(0, 10) : m.due_date, memo: m, isPast: false })),
    ...plantEvents,
  ];
  state.events = events;
  state.byDate = {};
  state.yearlyEventDates = new Map();   // 날짜 → 그날 있는 일정 종류 Set (power-expire / dev-expire)
  for (const ev of events) {
    if (!state.byDate[ev.date]) state.byDate[ev.date] = [];
    state.byDate[ev.date].push(ev);
    if (!state.yearlyEventDates.has(ev.date)) state.yearlyEventDates.set(ev.date, new Set());
    state.yearlyEventDates.get(ev.date).add(ev.type);
  }
}

/* first: 처음 열 때만 볼 탭을 자동으로 고르고, 다시 읽을 때는 보던 탭을 그대로 둠 */
async function loadAlerts(first) {
  const list = document.getElementById('alerts-list');
  try {
    const data = await apiGet('api/alerts');
    alertsData = data;

    const oCnt = data.overdue.length;
    const uCnt = data.upcoming.length;

    document.getElementById('tab-count-overdue').textContent = oCnt;
    document.getElementById('tab-count-upcoming').textContent = uCnt;

    if (first && oCnt === 0 && uCnt > 0) activeAlertTab = 'upcoming';
    setAlertTab(activeAlertTab, false);

    renderAlertItems();
  } catch (e) {
    list.innerHTML = '<div class="alerts-empty">알림을 불러오지 못했습니다.</div>';
  }
}

function setAlertTab(tab, rerender = true) {
  activeAlertTab = tab;
  document.querySelectorAll('.alerts-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  if (rerender) renderAlertItems();
}

function renderAlertItems() {
  const list = document.getElementById('alerts-list');
  list.innerHTML = '';

  const items = activeAlertTab === 'overdue'
    ? alertsData.overdue.map(a => ({ ...a, isOver: true }))
    : alertsData.upcoming.map(a => ({ ...a, isOver: false }));

  if (!items.length) {
    const bothEmpty = !alertsData.overdue.length && !alertsData.upcoming.length;
    if (bothEmpty) {
      list.innerHTML = `<div class="alerts-empty"><span class="alerts-empty-icon">✅</span>이상 없음</div>`;
    } else {
      const msg = activeAlertTab === 'overdue'
        ? '만료 초과 항목이 없습니다.'
        : '만료예정 항목이 없습니다.';
      list.innerHTML = `<div class="alerts-empty">${msg}</div>`;
    }
    return;
  }

  for (const a of items) {
    const isPower   = a.type === 'power-expire';
    const typeMod   = isPower ? 'power' : 'dev';
    const typeLabel = isPower ? '발전' : '개발';
    const badgeMod  = a.isOver
      ? `alert-badge--overdue-${typeMod}`
      : `alert-badge--upcoming-${typeMod}`;
    const badgeText = a.isOver
      ? `D+${a.daysAgo}`
      : (a.daysLeft === 0 ? 'D-day' : `D-${a.daysLeft}`);

    const item = document.createElement('div');
    item.className = `alert-item alert-item--${typeMod}`;
    item.innerHTML = `
      <span class="alert-type-tag alert-type-tag--${typeMod}">${typeLabel}</span>
      <span class="alert-item-name">${escHtml(a.plantName)}</span>
      <span class="alert-item-date">${escHtml(a.date)}</span>
      <span class="alert-badge ${badgeMod}">${escHtml(badgeText)}</span>
    `;
    item.addEventListener('click', () => openPlantModal(a.plantId));
    list.appendChild(item);
  }
}

/* ── 제목 업데이트 ────────────────────────────────────────────────────────── */
function updateTitle() {
  const el = document.getElementById('cal-title');
  if (state.view === 'monthly') {
    el.textContent = `${state.year}년 ${MONTH_KO[state.month]}`;
  } else {
    el.textContent = `${state.year}년`;
  }
}

/* ── 월간 뷰 렌더링 ──────────────────────────────────────────────────────── */
function renderMonthly() {
  const grid  = document.getElementById('cal-grid');
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const firstDay  = new Date(state.year, state.month, 1);
  const lastDay   = new Date(state.year, state.month + 1, 0);
  const startDow  = firstDay.getDay();
  const prevLast  = new Date(state.year, state.month, 0).getDate();

  const cells = [];

  // 이전 달 빈칸
  for (let i = 0; i < startDow; i++) {
    cells.push({ day: prevLast - startDow + i + 1, cur: false, dow: i });
  }

  // 현재 달
  for (let d = 1; d <= lastDay.getDate(); d++) {
    const dow = new Date(state.year, state.month, d).getDay();
    cells.push({ day: d, cur: true, dow });
  }

  // 다음 달 빈칸 — 항상 6주(42칸)로 맞춰서 달마다 날짜 칸 높이가 일정하게 유지
  const remain = 42 - cells.length;
  for (let i = 1; i <= remain; i++) {
    cells.push({ day: i, cur: false, dow: (cells.length % 7) });
  }

  grid.innerHTML = '';

  let curDay = 0;
  for (const c of cells) {
    const cell = document.createElement('div');
    cell.className = 'cal-day';
    if (!c.cur) cell.classList.add('cal-day--other');

    let dateStr = '';
    if (c.cur) {
      curDay = c.day;
      const y = state.year;
      const m = String(state.month + 1).padStart(2, '0');
      const d = String(c.day).padStart(2, '0');
      dateStr = `${y}-${m}-${d}`;
      const cellDate = new Date(dateStr + 'T00:00:00');
      const isToday = cellDate.getTime() === today.getTime();
      if (isToday) cell.classList.add('cal-day--today');
    }

    if (c.dow === 0) cell.classList.add('cal-day--sun');
    if (c.dow === 6) cell.classList.add('cal-day--sat');

    // 날짜 숫자
    const numEl = document.createElement('span');
    numEl.className = 'cal-day-num';
    numEl.textContent = c.day;
    cell.appendChild(numEl);

    // 이벤트
    if (c.cur && dateStr) {
      const dayEvents = state.byDate[dateStr] || [];
      const maxShow   = 3;

      dayEvents.slice(0, maxShow).forEach(ev => {
        const pill = document.createElement('div');
        const memoDone = ev.memo && ev.memo.done_at;   // 완료한 메모도 달력엔 그대로 두고 ✓ 표시만
        pill.className = `cal-event cal-event--${ev.type}${ev.isPast ? ' is-past' : ''}${memoDone ? ' is-done' : ''}`;
        pill.textContent = ev.memo ? (memoDone ? '✓ ' : ev.memo.priority === 1 ? '[높음] ' : '') + ev.memo.content : `${ev.plantName} ${ev.label}`;
        pill.title       = ev.memo ? [ev.memo.content, ev.memo.assignee && `담당자: ${ev.memo.assignee}`].filter(Boolean).join('\n') : `${ev.plantName}: ${ev.label} (${ev.date})`;
        pill.addEventListener('click', e => { e.stopPropagation(); openEventDetail(ev); });
        cell.appendChild(pill);
      });

      if (dayEvents.length > maxShow) {
        const more = document.createElement('div');
        more.className   = 'cal-event-more';
        more.textContent = `+${dayEvents.length - maxShow}개 더`;
        more.addEventListener('click', e => { e.stopPropagation(); openDayModal(dateStr, dayEvents); });
        cell.appendChild(more);
      }

      cell.addEventListener('click', () => {
        openDayModal(dateStr, dayEvents);
      });
    }

    grid.appendChild(cell);
  }
}

/* ── 연간 뷰 렌더링 ──────────────────────────────────────────────────────── */
function renderYearly() {
  const grid  = document.getElementById('yearly-grid');
  const today = new Date();
  grid.innerHTML = '';

  for (let m = 0; m < 12; m++) {
    const mini = document.createElement('div');
    mini.className = 'mini-cal';
    mini.addEventListener('click', () => {
      state.month = m;
      setView('monthly');
    });

    const title = document.createElement('div');
    title.className   = 'mini-cal-title';
    title.textContent = MONTH_KO[m];
    mini.appendChild(title);

    const miniGrid = document.createElement('div');
    miniGrid.className = 'mini-cal-grid';

    // 요일 헤더
    DOW_KO.forEach(d => {
      const wd = document.createElement('div');
      wd.className   = 'mini-cal-weekday';
      wd.textContent = d;
      miniGrid.appendChild(wd);
    });

    const firstDay = new Date(state.year, m, 1);
    const lastDay  = new Date(state.year, m + 1, 0);
    const startDow = firstDay.getDay();

    // 빈칸
    for (let i = 0; i < startDow; i++) {
      const el = document.createElement('div');
      el.className = 'mini-cal-day mini-cal-day--other';
      miniGrid.appendChild(el);
    }

    for (let d = 1; d <= lastDay.getDate(); d++) {
      const el = document.createElement('div');
      el.className = 'mini-cal-day';
      const num = document.createElement('span');
      num.className = 'mini-cal-num';
      num.textContent = d;
      el.appendChild(num);

      const y   = state.year;
      const mStr = String(m + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      const dateStr = `${y}-${mStr}-${dStr}`;

      const isToday = today.getFullYear() === y && today.getMonth() === m && today.getDate() === d;
      if (isToday) el.classList.add('mini-cal-day--today');
      // 일정 있는 날: 종류별 색 점 (발전사업 만료 = 파랑, 개발행위 만료 = 주황, 둘 다면 두 개)
      const types = state.yearlyEventDates.get(dateStr);
      if (types) {
        const dots = document.createElement('span');
        dots.className = 'mini-cal-dots';
        for (const t of ['power-expire', 'dev-expire', 'memo']) {
          if (!types.has(t)) continue;
          const dot = document.createElement('span');
          dot.className = `mini-cal-dot mini-cal-dot--${t}`;
          dots.appendChild(dot);
        }
        el.appendChild(dots);
        el.title = [types.has('power-expire') && '발전사업 만료일', types.has('dev-expire') && '개발행위 만료일', types.has('memo') && '업무 메모'].filter(Boolean).join(' · ');
      }

      miniGrid.appendChild(el);
    }

    // 모든 달을 6주(42칸)로 맞춤 → 12개월 칸 높이가 똑같아짐
    for (let i = startDow + lastDay.getDate(); i < 42; i++) {
      const el = document.createElement('div');
      el.className = 'mini-cal-day mini-cal-day--other';
      miniGrid.appendChild(el);
    }

    mini.appendChild(miniGrid);
    grid.appendChild(mini);
  }
}

/* ── 모달 ────────────────────────────────────────────────────────────────── */
let openDay = '';   // 날짜 창에 보이는 날짜
function openDayModal(dateStr, events) {
  openDay = dateStr;
  const modal   = document.getElementById('day-modal');
  const title   = document.getElementById('day-modal-title');
  const body    = document.getElementById('day-modal-body');

  const d   = new Date(dateStr + 'T00:00:00');
  const dow = DOW_KO[d.getDay()];
  title.textContent = `${dateStr} (${dow})`;

  const list = document.createElement('div');
  list.className = 'modal-event-list';

  for (const ev of events) {
    const item = document.createElement('div');
    item.className = 'modal-event-item';
    item.innerHTML = `
      <div class="modal-event-dot" style="background:${escHtml(EVENT_COLORS[ev.type] || '#888')}"></div>
      <div class="modal-event-info">
        <div class="modal-event-name">${ev.memo && !ev.memo.done_at ? memoPriorityTag(ev.memo) : ''}${escHtml(ev.memo ? ev.memo.content : ev.plantName)}</div>
        <div class="modal-event-label">${escHtml(ev.memo ? ['업무 메모', ev.memo.done_at && '완료', ev.memo.assignee, ev.memo.plant_name].filter(Boolean).join(' · ') : ev.label)}${ev.isPast ? ' <span style="color:#dc2626;font-size:10px">(만료)</span>' : ''}</div>
      </div>
      <div class="modal-event-arrow">›</div>
    `;
    item.addEventListener('click', () => openEventDetail(ev));
    list.appendChild(item);
  }
  if (!events.length) list.innerHTML = '<div class="alerts-empty">이 날은 일정이 없습니다.</div>';

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'btn btn-outline btn-sm memo-add-btn';
  add.textContent = '+ 이 날짜에 메모 적기';
  add.addEventListener('click', () => { closeModal(); openMemoModal({ due_date: dateStr }, memoChanged); });

  body.innerHTML = '';
  body.appendChild(list);
  body.appendChild(add);
  modal.style.display = 'flex';
}

function openEventDetail(ev) {
  if (ev.memo) { closeModal(); openMemoModal(ev.memo, memoChanged); }
  else openPlantModal(ev.plantId);
}

function closeModal() {
  document.getElementById('day-modal').style.display = 'none';
}

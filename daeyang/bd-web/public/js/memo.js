/* 업무 메모 화면 */

document.addEventListener('DOMContentLoaded', async () => {
  const ok = await checkLogin();
  if (!ok) return;
  bindLogout();

  const $ = id => document.getElementById(id);
  const box = $('memo-list');
  const tabs = [...document.querySelectorAll('.quick-btn[data-done]')];
  const groupBtns = [...document.querySelectorAll('.quick-btn[data-group]')];
  let done = 'all';   // 0 할 일, 1 완료한 것, all 둘 다 (처음엔 전체)
  let group = '';      // '' 기한순(업무기한), new 등록일순, prio 중요도별, plant 발전소별, who 담당자별
  let items = [];
  const folded = new Set();   // 접어 둔 묶음 (완료 체크 등으로 목록을 다시 그려도 그대로 접혀 있게)
  let seq = 0;

  // 표의 칸 (순서는 renderItem과 같게)
  const COLUMNS = ['완료', '고정', '중요도', '내용', '발전소', '담당자', '업무기한', '남은 기간', '등록일'];

  function dateText(due) {
    const dow = ['일', '월', '화', '수', '목', '금', '토'][new Date(`${due}T00:00:00`).getDay()];
    return `${due} (${dow})`;
  }

  function leftHtml(m) {
    // 완료한 메모는 기록처럼: 남은 기간 대신 끝낸 날
    if (m.done_at) return `<span class="memo-left memo-left--done">${escHtml(String(m.done_at).slice(5, 10).replace('-', '/'))} 완료</span>`;
    if (!m.due_date) return '';
    const n = memoDaysLeft(m.due_date);
    const text = n < 0 ? `${-n}일 지남` : n === 0 ? '오늘' : n === 1 ? '내일' : `${n}일 남음`;
    return `<span class="memo-left${n < 0 ? ' memo-left--over' : n <= 1 ? ' memo-left--soon' : ''}">${text}</span>`;
  }

  async function setState(m, body, message) {
    try {
      await apiSend(`api/memos/${m.id}/state`, 'POST', body);
      if (message) toast(message, 'success');
    } catch (e) { toast(e.message, 'error'); }
    load();
  }

  function renderItem(m) {
    const over = !m.done_at && m.due_date && memoDaysLeft(m.due_date) < 0;
    const el = document.createElement('div');
    el.className = `memo-item${m.done_at ? ' is-done' : ''}${over ? ' is-over' : ''}`;
    const pin = m.done_at ? '' : `<button type="button" class="memo-pin${m.pinned ? ' is-on' : ''}" aria-pressed="${!!m.pinned}" title="${m.pinned ? '고정 풀기' : '맨 위에 고정'}">📌</button>`;
    el.innerHTML = `
      <div class="memo-c-check"><input type="checkbox" class="memo-check" aria-label="완료"${m.done_at ? ' checked' : ''} title="${m.done_at ? '할 일로 되돌리기' : '완료로 바꾸기'}" /></div>
      <div class="memo-c-pin">${pin}</div>
      <div class="memo-c-prio">${m.done_at ? '' : `<span class="memo-prio memo-prio--${m.priority}">${MEMO_PRIORITY[m.priority]}</span>`}</div>
      <div class="memo-main" tabindex="0" role="button"><div class="memo-text">${escHtml(m.content)}</div></div>
      <div class="memo-c-plant">${m.plant_name ? `<button type="button" class="memo-plant-link" title="${escHtml(m.plant_name)} 정보 보기">${escHtml(m.plant_name)}</button>` : ''}</div>
      <div class="memo-c-who" title="${escHtml(m.assignee)}">${escHtml(m.assignee)}</div>
      <div class="memo-c-date">${m.due_date ? escHtml(dateText(m.due_date)) : ''}</div>
      <div class="memo-c-left">${leftHtml(m)}</div>
      <div class="memo-c-created" title="${escHtml(String(m.created_at).slice(0, 16))}">${escHtml(String(m.created_at).slice(0, 10))}</div>`;
    const open = () => openMemoModal(m, load);
    const main = el.querySelector('.memo-main');
    main.addEventListener('click', () => { if (!String(window.getSelection())) open(); });   // 글자를 끌어 복사하는 중이면 열지 않음
    main.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === main) { e.preventDefault(); open(); } });
    el.querySelector('.memo-plant-link')?.addEventListener('click', () => openPlantModal(m.plant_id));
    el.querySelector('.memo-check').addEventListener('change', e => {
      e.target.disabled = true;
      setState(m, { done: !m.done_at }, m.done_at ? '할 일로 되돌렸습니다.' : '완료로 바꿨습니다.');
    });
    el.querySelector('.memo-pin')?.addEventListener('click', () => setState(m, { pinned: !m.pinned }));
    return el;
  }

  function countText(list) {
    if (done !== 'all') return `${list.length}건`;
    const n = list.filter(m => m.done_at).length;
    return `할 일 ${list.length - n} · 완료 ${n}`;
  }

  // 중요도별: 높음 → 보통 → 낮음 / 발전소별·담당자별: 이름순으로 묶고, 정하지 않은 것은 맨 아래 (묶음 안의 순서는 기한순 보기와 같음)
  function render() {
    box.innerHTML = `<div class="memo-head">${COLUMNS.map(c => `<div>${c}</div>`).join('')}</div>`;
    const grouped = ['prio', 'plant', 'who'].includes(group);
    $('memo-fold-all').hidden = !grouped || !items.length;
    if (!grouped) {
      // 등록일순: 최근에 적은 것부터 (고정한 것은 맨 위, 완료한 것은 아래인 것은 기한순과 같음)
      const list = group === 'new'
        ? [...items].sort((a, b) => !!a.done_at - !!b.done_at || (a.done_at ? 0 : b.pinned - a.pinned) || b.id - a.id)
        : items;
      list.forEach(m => box.appendChild(renderItem(m)));
      return;
    }
    const keyOf = { prio: m => m.priority, plant: m => m.plant_id || '', who: m => m.assignee }[group];
    const nameOf = { prio: m => MEMO_PRIORITY[m.priority], plant: m => m.plant_name || '', who: m => m.assignee }[group];
    const groups = new Map();
    for (const m of items) {
      const key = keyOf(m);
      if (!groups.has(key)) groups.set(key, { id: `${group}:${key}`, key, name: nameOf(m), list: [] });
      groups.get(key).list.push(m);
    }
    const sorted = [...groups.values()].sort((a, b) => (group === 'prio' ? a.key - b.key : 0) || !a.name - !b.name || a.name.localeCompare(b.name, 'ko', { numeric: true }));
    for (const g of sorted) {
      const sec = document.createElement('details');
      sec.open = !folded.has(g.id);
      sec.dataset.id = g.id;
      sec.addEventListener('toggle', () => {
        if (sec.open) folded.delete(g.id); else folded.add(g.id);
        updateFoldAll();
      });
      sec.className = `memo-group memo-group--${group}`;
      sec.innerHTML = `<summary class="memo-group-title${g.name ? '' : ' is-none'}">${
        escHtml(g.name || (group === 'plant' ? '발전소 없음' : '담당자 없음'))} <span>${countText(g.list)}</span></summary>`;
      g.list.forEach(m => sec.appendChild(renderItem(m)));
      box.appendChild(sec);
    }
    updateFoldAll();
  }

  // 하나라도 펼쳐져 있으면 [모두 접기], 다 접혀 있으면 [모두 펼치기]
  const anyOpen = () => [...box.querySelectorAll('.memo-group')].some(s => s.open);
  function updateFoldAll() { $('memo-fold-all').textContent = anyOpen() ? '모두 접기' : '모두 펼치기'; }
  $('memo-fold-all').addEventListener('click', () => {
    const open = !anyOpen();
    box.querySelectorAll('.memo-group').forEach(s => { s.open = open; });
  });

  async function load() {
    const mySeq = ++seq;
    const q = $('memo-q').value.trim();
    try {
      const data = await apiGet(`api/memos?${new URLSearchParams({ done, q })}`);
      if (mySeq !== seq) return;
      $('memo-open').textContent = data.open;
      $('memo-done').textContent = data.done;
      $('memo-all').textContent = data.open + data.done;
      const emptyText = q ? '찾는 메모가 없습니다.' : done === '1' ? '완료한 메모가 없습니다.' : '적어 둔 메모가 없습니다. 위 칸에 적고 Enter를 누르면 저장됩니다.';
      items = data.items;
      render();
      if (!items.length) box.innerHTML = `<div class="hist-empty">${emptyText}</div>`;
    } catch (e) {
      if (mySeq === seq) box.innerHTML = `<div class="hist-empty hist-empty--error">불러오기 실패: ${escHtml(e.message)}</div>`;
    }
  }

  function showTab(v) {
    done = v;
    tabs.forEach(b => b.classList.toggle('active', b.dataset.done === v));
    load();
  }

  // 새 메모
  let saving = false;
  const add = async () => {
    if (saving) return;
    const v = form.read();
    if (!v) return;
    saving = true;
    try {
      const r = await apiSend('api/memos', 'POST', v);
      form.clear();
      toast(memoSavedMessage(r, '메모를 저장했습니다.'), 'success');
      $('memo-q').value = '';
      showTab(done === 'all' ? 'all' : '0');
      form.focus();
    } catch (e) { toast(e.message, 'error'); }
    finally { saving = false; }
  };
  const fieldBox = document.createElement('div');
  fieldBox.className = 'memo-form';
  const form = createMemoForm(fieldBox, {}, { rows: 2, placeholder: '메모 작성 (Enter 저장, Shift+Enter 줄바꿈)', onEnter: add });
  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.className = 'btn btn-primary';
  btn.textContent = '저장';
  fieldBox.querySelector('.memo-fields').appendChild(btn);
  $('memo-add').appendChild(fieldBox);
  $('memo-add').noValidate = true;
  $('memo-add').addEventListener('submit', e => { e.preventDefault(); add(); });

  tabs.forEach(b => b.addEventListener('click', () => showTab(b.dataset.done)));
  groupBtns.forEach(b => b.addEventListener('click', () => {
    group = b.dataset.group;
    groupBtns.forEach(x => x.classList.toggle('active', x === b));
    load();
  }));
  const search = () => { folded.clear(); load(); };   // 찾은 메모가 접힌 묶음에 가려지지 않게 모두 펼침
  $('memo-search').addEventListener('click', search);
  $('memo-q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) search(); });

  load();
  onPlantChanged(load);
});

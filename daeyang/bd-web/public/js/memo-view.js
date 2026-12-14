/* 업무 메모 입력칸·수정 창 — 업무 메모 화면과 캘린더가 함께 사용 (common.js, history-view.js 뒤에 불러옴) */

/* 중요도 (DB 값 → 이름). 보통은 따로 표시하지 않음 */
const MEMO_PRIORITY = { 1: '높음', 2: '보통', 3: '낮음' };
function memoPriorityTag(m) {
  return m.priority === 2 ? '' : `<span class="memo-prio memo-prio--${m.priority}" title="중요도 ${MEMO_PRIORITY[m.priority]}">${MEMO_PRIORITY[m.priority]}</span>`;
}

/* 업무기한까지 남은 일수 (지났으면 음수) */
function memoDaysLeft(due) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${due}T00:00:00`) - today) / 86400000);
}

/* 발전소 목록 (검색해서 고르는 칸). 이름이 같은 발전소는 번호를 붙여 구분 */
let memoPlantsPromise = null;
function memoPlants() {
  if (!memoPlantsPromise) {
    memoPlantsPromise = apiGet('api/plants-list').then(list => {
      const count = {};
      list.forEach(p => { count[p.plant_name] = (count[p.plant_name] || 0) + 1; });
      return list.map(p => ({ id: p.id, label: count[p.plant_name] > 1 ? `${p.plant_name} (번호 ${p.id})` : p.plant_name }));
    }).catch(e => { memoPlantsPromise = null; throw e; });
  }
  return memoPlantsPromise;
}

/* 입력칸 아래에 뜨는 고르기 목록 (발전소 등록 화면의 발전소 선택과 같은 모양).
   getItems: 이름 목록(배열 또는 Promise). strict: 목록에 있는 것만 쓸 수 있는 칸(발전소) — 아니면 직접 적어도 됨(담당자) */
function attachSuggest(input, getItems, { strict, none }) {
  let panel = null, items = [], active = -1, seq = 0;

  function close() {
    seq++;
    if (!panel) return;
    panel.remove();
    panel = null;
    input.classList.remove('is-open');
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
  }
  function place(e) {
    if (!panel || (e && panel.contains(e.target))) return;
    const r = input.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8))}px`;
    panel.style.width = `${Math.max(r.width, 180)}px`;
    const h = panel.offsetHeight;
    const up = r.bottom + 6 + h > window.innerHeight && r.top - 6 - h > 0;   // 아래가 좁으면 위로 펼침
    panel.style.top = `${up ? r.top - 6 - h : r.bottom + 6}px`;
  }
  function setActive(i, scroll) {
    const els = panel.querySelectorAll('.custom-select-item');
    active = els.length ? Math.max(0, Math.min(i, els.length - 1)) : -1;
    els.forEach((el, n) => el.classList.toggle('active', n === active));
    if (scroll && active >= 0) els[active].scrollIntoView({ block: 'nearest' });
  }
  function pick(v) {
    input.value = v;
    close();
  }
  /* typed: 글자를 치는 중이면 걸러서, 칸을 눌러 열었으면 전체를 보여 줌 */
  async function open(typed) {
    const mySeq = ++seq;
    let all;
    try { all = await getItems(); } catch (e) { return; }
    if (mySeq !== seq || document.activeElement !== input) return;
    const q = input.value.trim();
    const low = q.toLowerCase();
    const found = typed && q ? all.filter(v => v.toLowerCase().includes(low)) : all;
    items = (typed && q) || !q ? found : ['', ...found];   // 고른 것이 있으면 맨 위에 [선택 안 함]
    if (!items.length && !strict) { close(); return; }
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'suggest-panel';
      panel.addEventListener('mousedown', e => e.preventDefault());   // 목록을 눌러도 입력칸에서 벗어나지 않게
      document.body.appendChild(panel);
      input.classList.add('is-open');
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
    }
    panel.innerHTML = items.length ? '' : '<div class="custom-select-empty">검색 결과가 없습니다.</div>';
    items.forEach((v, i) => {
      const el = document.createElement('div');
      el.className = `custom-select-item${v && v === q ? ' selected' : ''}${v ? '' : ' is-none'}`;
      el.textContent = v || none;
      el.addEventListener('click', () => pick(v));
      // 가만히 있는 마우스 밑에 목록이 떠도 키보드 선택을 뺏지 않게, 실제로 움직일 때만
      el.addEventListener('mousemove', e => { if ((e.movementX || e.movementY) && active !== i) setActive(i, false); });
      panel.appendChild(el);
    });
    panel.scrollTop = 0;
    place();
    active = -1;
    const now = items.indexOf(q);
    if (q && now >= 0) setActive(now, true);
    else if (strict && typed && q && items.length) setActive(0, true);   // 바로 Enter로 고를 수 있게
  }

  input.addEventListener('focus', () => open(false));
  input.addEventListener('click', () => { if (!panel) open(false); });
  input.addEventListener('input', () => open(true));
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (panel) setActive(active + (e.key === 'ArrowDown' ? 1 : -1), true); else open(false);
    } else if (e.key === 'Enter' && panel && active >= 0) {
      e.preventDefault();
      pick(items[active]);
    } else if (e.key === 'Escape' && panel) {
      e.stopPropagation();
      close();
    }
  });
}

/* 내용·중요도·업무기한·완료일·담당자·발전소 입력칸을 만들고 read()로 값을 돌려줌.
   onEnter를 주면 Enter = 저장, Shift+Enter = 줄바꿈 (업무 메모 화면 위쪽 칸). 안 주면 Enter = 줄바꿈 (창) */
let memoFormSeq = 0;
// 오늘 'YYYY-MM-DD' (이 PC 시각 기준, 완료일 칸의 최대값)
function memoToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createMemoForm(box, memo, { rows, placeholder, onEnter }) {
  const formId = `memo-form-${++memoFormSeq}`;
  box.innerHTML = `
    <textarea class="form-input memo-content" rows="${rows}" maxlength="5000" aria-label="메모 내용" placeholder="${escHtml(placeholder || '')}"></textarea>
    <div class="memo-fields">
      <div class="memo-field" role="radiogroup" aria-label="중요도"><span>중요도</span><span class="memo-prio-pick">${[1, 2, 3].map(v =>
        `<label><input type="radio" name="${formId}-prio" value="${v}"${v === (memo.priority || 2) ? ' checked' : ''} /><span class="p${v}">${MEMO_PRIORITY[v]}</span></label>`).join('')}</span></div>
      <label class="memo-field" title="언제까지 할 일인지 (없으면 비워 둠)"><span>업무기한</span><input type="date" class="form-input memo-due" min="2000-01-01" max="2100-12-31" value="${escHtml(memo.due_date || '')}" /></label>
      <label class="memo-field" title="넣으면 완료한 메모로 저장, 비우면 계획"><span>완료일</span><input type="date" class="form-input memo-done-date" min="2000-01-01" max="${memoToday()}" value="${escHtml(String(memo.done_at || '').slice(0, 10))}" /></label>
      <label class="memo-field memo-field--who"><span>담당자</span><input type="text" class="form-input memo-who" maxlength="50" placeholder="이름" autocomplete="off" value="${escHtml(memo.assignee || '')}" /></label>
      <label class="memo-field memo-field--plant"><span>발전소</span><input type="text" class="form-input memo-plant" placeholder="선택 안 함" autocomplete="off" value="${escHtml(memo.plant_name || '')}" /></label>
    </div>`;
  const content = box.querySelector('.memo-content');
  const due = box.querySelector('.memo-due');
  const doneDate = box.querySelector('.memo-done-date');
  const plant = box.querySelector('.memo-plant');
  const who = box.querySelector('.memo-who');
  content.value = memo.content || '';

  // 전에 쓴 담당자 이름을 고를 수 있게 (칸을 누를 때마다 새로 읽음)
  let names = null;
  who.addEventListener('focus', () => { names = apiGet('api/memos/assignees'); });
  attachSuggest(who, () => names, { strict: false, none: '담당자 없음' });
  attachSuggest(plant, () => memoPlants().then(list => list.map(p => p.label)), { strict: true, none: '선택 안 함' });
  let plants = null;

  memoPlants().then(list => {
    plants = list;
    const now = list.find(p => p.id === memo.plant_id);
    if (now && plant.value === memo.plant_name) plant.value = now.label;
  }).catch(() => {});

  if (onEnter) content.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); onEnter(); }   // 한글 조합 중의 Enter는 무시
  });

  return {
    focus() { content.focus(); },
    clear() { content.value = due.value = doneDate.value = who.value = plant.value = ''; box.querySelector('.memo-prio-pick [value="2"]').checked = true; },
    /* 잘못 적은 칸이 있으면 안내하고 null */
    read() {
      const fail = (el, msg) => { toast(msg, 'error'); el.focus(); return null; };
      if (!content.value.trim()) return fail(content, '메모 내용을 입력해 주세요.');
      if (!due.checkValidity()) return fail(due, '업무기한을 다시 확인해 주세요.');
      if (!doneDate.checkValidity()) return fail(doneDate, '완료일은 오늘이나 그 전 날짜로 넣어 주세요.');
      const name = plant.value.trim();
      let plantId = null;
      if (name) {
        const hit = plants && plants.find(p => p.label.trim() === name);
        if (hit) plantId = hit.id;
        else if (memo.plant_id && name === memo.plant_name.trim()) plantId = memo.plant_id;
        else return fail(plant, '발전소는 목록에 나온 이름으로 골라 주세요.');
      }
      return { content: content.value, due_date: due.value, done_date: doneDate.value, assignee: who.value, priority: Number(box.querySelector('.memo-prio-pick input:checked').value), plant_id: plantId };
    },
  };
}

/* 메모 창: 새로 적기(memo.id 없음) 또는 고치기 */
function openMemoModal(memo, onChanged) {
  if (document.querySelector('.memo-modal')) return;
  const { box, body, close } = openHistOverlay(memo.id ? '업무 메모' : '업무 메모 적기', 'memo-modal');
  const formBox = document.createElement('div');
  formBox.className = 'memo-form';
  body.appendChild(formBox);

  const footer = document.createElement('div');
  footer.className = 'plant-modal-footer';
  footer.innerHTML = `
    ${memo.id ? `<button type="button" class="btn btn-danger-soft" data-delete>삭제</button>
    <button type="button" class="btn btn-outline" data-done>${memo.done_at ? '할 일로 되돌리기' : '완료로 바꾸기'}</button>` : ''}
    <span class="memo-footer-gap"></span>
    <button type="button" class="btn btn-outline" data-close>닫기</button>
    <button type="button" class="btn btn-primary" data-save>저장</button>`;
  box.appendChild(footer);

  let busy = false;
  const run = async (fn, message) => {
    if (busy) return;
    busy = true;
    try {
      const r = await fn();
      toast(typeof message === 'function' ? message(r) : message, 'success');
      close();
      onChanged();
    } catch (e) { toast(e.message, 'error'); }
    finally { busy = false; }
  };
  const save = () => {
    if (busy) return;
    const v = form.read();
    if (!v) return;
    run(() => (memo.id
      ? apiSend(`api/memos/${memo.id}`, 'PUT', { ...v, old_content: memo.content })
      : apiSend('api/memos', 'POST', v)), r => memoSavedMessage(r, '저장했습니다.'));
  };
  const form = createMemoForm(formBox, memo, { rows: 6, placeholder: '메모 작성' });

  footer.querySelector('[data-close]').addEventListener('click', close);
  footer.querySelector('[data-save]').addEventListener('click', save);
  if (memo.id) {
    footer.querySelector('[data-done]').addEventListener('click', () =>
      run(() => apiSend(`api/memos/${memo.id}/state`, 'POST', { done: !memo.done_at }),
        memo.done_at ? '할 일로 되돌렸습니다.' : '완료로 바꿨습니다.'));
    footer.querySelector('[data-delete]').addEventListener('click', async () => {
      if (await confirmDialog('이 메모를 삭제할까요?\n끝난 일이라면 삭제하지 말고 완료로 바꾸면 나중에 다시 볼 수 있습니다.', '메모 삭제')) {
        run(() => apiSend(`api/memos/${memo.id}`, 'DELETE'), '삭제했습니다.');
      }
    });
  }
  form.focus();
}

// 메모 저장 뒤 안내: 내용을 보고 서버가 자동으로 정한 것(날짜·발전소·완료)을 알려 줌
function memoSavedMessage(r, base) {
  const f = (r && r.filled) || {};
  const auto = [f.due && `업무기한(${f.due})`, f.doneDate && `완료일(${f.doneDate})`, f.plant && '발전소'].filter(Boolean);
  const parts = [];
  if (auto.length) parts.push(`내용에서 ${auto.join('·')}을 찾아 넣었습니다`);
  if (r && r.done) parts.push("'완료'가 있어 완료로 바꿨습니다");
  return parts.length ? `${base} ${parts.join(', ')}.` : base;
}

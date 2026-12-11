/* 변경 이력 표시·되돌리기 — 변경 이력 화면과 발전소별 이력 창이 함께 사용 (common.js 뒤에 불러옴) */

/* 화면의 구분은 등록·수정·삭제 세 가지로만 보여 줌 (DB에는 세부 작업이 그대로 남음).
   삭제는 발전소를 지운 것만 — 첨부파일 삭제·NAS 폴더·되돌리기는 그 발전소의 '수정' */
const HIST_KIND = {
  create:  { label: '등록', cls: 'create' },
  restore: { label: '등록', cls: 'create' },
  update:  { label: '수정', cls: 'update' },
  nas:     { label: '수정', cls: 'update' },
  file:    { label: '수정', cls: 'update' },
  revert:  { label: '수정', cls: 'update' },
  delete:  { label: '삭제', cls: 'delete' },
};

function histValueHtml(field, v, cls) {
  let text = v;
  if (field === 'dev_permit_status' && !v) text = '해당';
  return text
    ? `<span class="hist-val ${cls}${text.length <= 14 ? ' hist-val--short' : ''}">${escHtml(text)}</span>`
    : '<span class="hist-val hist-val--empty">(빈칸)</span>';
}

/* 목록에 보일 줄: 바뀐 칸 하나가 한 줄. 등록·복구·삭제는 사업자·용량·주소만 한 줄로 (전체는 줄을 눌러서 봄) */
const HIST_WHOLE = { create: '발전소 등록', restore: '발전소 복구', delete: '발전소 삭제' };

function histRows(h) {
  if (HIST_WHOLE[h.action]) {
    const key = h.action === 'delete' ? 'old' : 'new';
    const text = ['owner_name', 'capacity', 'address']
      .map(f => h.changes.find(c => c.field === f)?.[key]).filter(Boolean).join(' · ');
    const brief = `<span title="${escHtml(text)}">${escHtml(text)}</span>`;
    return [h.action === 'delete'
      ? { label: HIST_WHOLE.delete, old: brief, new: '<span class="hist-gone">삭제</span>' }
      : { label: HIST_WHOLE[h.action], old: '<span class="hist-val--empty">없음</span>', new: brief }];
  }
  const val = (c, key) => `<span title="${escHtml(c[key] || '')}">${histValueHtml(c.field, c[key], `hist-val--${key}`)}</span>`;
  return h.changes.map(c => ({
    label: c.label,
    old: val(c, 'old'),
    new: h.action === 'file' ? '<span class="hist-gone">삭제</span>' : val(c, 'new'),
  }));
}

/* 작업자(h.username)는 DB에 계속 남지만, 계정이 하나뿐이라 화면에는 표시하지 않음 (2026-12-11) */
/* 이력 한 건 = tbody 하나, 바뀐 칸마다 한 줄(줄 높이 모두 같음). 구분·발전소·시간은 첫 줄에만 표시. showPlant: 발전소 칸 표시(전체 이력 화면), onChanged: 되돌린 뒤 할 일 */
function renderHistItem(h, { showPlant, onChanged }) {
  const kind = HIST_KIND[h.action] || HIST_KIND.update;

  let plant = '';
  if (showPlant) {
    const sub = !h.plant_exists ? '(삭제됨)' : h.current_name !== h.plant_name ? '(이름 바뀜)' : '';
    const tip = sub === '(이름 바뀜)' ? ` title="지금 이름: ${escHtml(h.current_name)}"` : '';
    plant = `<td class="hist-td-plant"><span class="hist-plant">${escHtml(h.plant_name)}</span>${sub ? ` <span class="hist-sub"${tip}>${sub}</span>` : ''}</td>`;
  }

  const el = document.createElement('tbody');
  el.className = 'hist-item';
  el.tabIndex = 0;
  el.innerHTML = histRows(h).map((r, i) => `
    <tr>
      ${i ? `<td class="hist-td-blank" colspan="${showPlant ? 3 : 2}"></td>` : `
      <td class="hist-td-kind">
        <span class="hist-badge hist-badge--${kind.cls}">${kind.label}</span>${h.source === 'excel' ? ' <span class="hist-sub">엑셀</span>' : ''}
      </td>
      ${plant}
      <td class="hist-td-time">${escHtml(String(h.created_at).slice(0, 16))}</td>`}
      <td class="hist-td-field">${escHtml(r.label)}</td>
      <td class="hist-td-old">${r.old}</td>
      <td class="hist-td-new">${r.new}</td>
      <td class="hist-td-act">${i ? '' : '<span class="hist-go" aria-hidden="true">›</span>'}</td>
    </tr>`).join('');

  // 줄을 누르면: 되돌릴 수 있는 수정 → 값 고르는 창, 나머지 → 전체 내용 창(삭제한 발전소는 거기서 복구)
  const open = () => (h.can_revert ? openRevertModal(h.id, onChanged) : openDetailModal(h, onChanged));
  el.addEventListener('click', () => {
    if (!String(window.getSelection())) open();   // 글자를 끌어서 복사하는 중이면 열지 않음
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); open(); }
  });
  return el;
}

async function histPost(url, body) {
  const r = await fetch(url, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => ({}));
  if (r.ok) tellOtherWindows();
  return { ok: r.ok, status: r.status, data };
}

/* 이력 창·되돌리기 창의 공통 틀. Esc는 맨 위에 있는 창 하나만 닫음 */
function openHistOverlay(title, cls) {
  const overlay = document.createElement('div');
  overlay.className = `plant-modal-overlay ${cls}`;
  overlay.innerHTML = `
    <div class="plant-modal-box" role="dialog" aria-modal="true">
      <div class="plant-modal-header">
        <h3 class="plant-modal-title">${escHtml(title)}</h3>
        <button type="button" class="plant-modal-close" aria-label="닫기">✕</button>
      </div>
      <div class="plant-modal-body"></div>
    </div>`;
  document.body.appendChild(overlay);
  const onKey = e => {
    if (document.querySelector('.suggest-panel')) return;   // 고르기 목록이 열려 있으면 그것만 닫힘 (memo-view.js)
    if (e.key !== 'Escape' || [...document.querySelectorAll('.plant-modal-overlay')].pop() !== overlay) return;
    e.stopImmediatePropagation();
    const confirmOpen = [...document.querySelectorAll('.modal-overlay')].some(m => m.getClientRects().length);
    if (!confirmOpen) close();
  };
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
  document.addEventListener('keydown', onKey, true);
  overlay.querySelector('.plant-modal-close').addEventListener('click', close);
  return { overlay, box: overlay.querySelector('.plant-modal-box'), body: overlay.querySelector('.plant-modal-body'), close };
}

const REVERT_DATE_FIELDS = new Set([
  'power_biz_permit_scheduled', 'power_biz_permit_date', 'power_biz_permit_expire',
  'dev_permit_date', 'dev_permit_expire', 'ppa_receive_date',
  'dev_completion_date', 'commercial_operation_date',
]);

function revertInputHtml(c) {
  const attr = `class="form-input rv-input" aria-label="${escHtml(c.label)} 직접 입력"`;
  if (c.field === 'dev_permit_status') {
    return `<select ${attr}>${['', '미대상', '면제대상'].map(v =>
      `<option value="${v}"${v === c.current ? ' selected' : ''}>${v || '해당'}</option>`).join('')}</select>`;
  }
  if (c.field === 'memo') return `<textarea ${attr} rows="3">${escHtml(c.current)}</textarea>`;
  return `<input type="${REVERT_DATE_FIELDS.has(c.field) ? 'date' : 'text'}" ${attr} value="${escHtml(c.current)}" />`;
}

/* 되돌리기 창: 칸마다 변경 전 / 변경 후 / 직접 입력 중에서 골라 저장 */
let revertLoading = false;
async function openRevertModal(historyId, onChanged) {
  // 더블클릭해도 창이 하나만 뜨게 함
  if (revertLoading || document.querySelector('.revert-modal')) return;
  revertLoading = true;
  let info;
  try { info = await apiGet(`api/history/${historyId}/revert`); }
  catch (e) { toast(e.message, 'error'); return; }
  finally { revertLoading = false; }

  const { box, body, close } = openHistOverlay(`${info.plant_name} — 되돌리기`, 'revert-modal');
  const nowTag = '<span class="rv-now">지금 값</span>';

  body.innerHTML = `<p class="rv-guide">${info.changes.every(c => c.field === 'nas_folder')
    ? '사용할 폴더를 골라 주세요. 다른 폴더는 발전소 등록 화면의 [서류 확인]에서 연결할 수 있습니다.'
    : '칸마다 사용할 값을 골라 주세요. 둘 다 아니면 직접 입력할 수 있습니다.'}</p>` +
    info.changes.map((c, i) => {
      // 이 수정 뒤에 또 바뀐 칸은 지금 값도 보기로 주고, 실수로 덮어쓰지 않게 그것을 기본으로 고름
      const changedLater = c.current !== c.old && c.current !== c.new;
      const opt = (kind, title, inner, checked) => `
        <label class="rv-opt">
          <input type="radio" name="rv_${i}" value="${kind}"${checked ? ' checked' : ''} />
          <span class="rv-opt-body"><span class="rv-opt-title">${title}</span>${inner}</span>
        </label>`;
      return `
        <div class="rv-field" data-i="${i}">
          <div class="rv-label">${escHtml(c.label)}</div>
          <div class="rv-opts">
            ${opt('old', `변경 전${c.old === c.current ? nowTag : ''}`, histValueHtml(c.field, c.old, ''), !changedLater)}
            ${opt('new', `변경 후${c.new === c.current ? nowTag : ''}`, histValueHtml(c.field, c.new, ''), false)}
            ${changedLater ? opt('current', `그 뒤에 또 바뀜${nowTag}`, histValueHtml(c.field, c.current, ''), true) : ''}
            ${c.field === 'nas_folder' ? '' : opt('custom', '직접 입력', revertInputHtml(c), false)}
          </div>
        </div>`;
    }).join('') + '<p class="rv-note" hidden>개발행위가 미대상·면제대상이면 허가일과 만료일은 빈칸으로 저장됩니다.</p>';

  const footer = document.createElement('div');
  footer.className = 'plant-modal-footer';
  footer.innerHTML = `
    <span class="rv-summary" aria-live="polite"></span>
    <button type="button" class="btn btn-outline" data-close>닫기</button>
    <button type="button" class="btn btn-primary" data-save>저장</button>`;
  box.appendChild(footer);
  const saveBtn = footer.querySelector('[data-save]');
  footer.querySelector('[data-close]').addEventListener('click', close);

  const fieldEl = i => body.querySelector(`.rv-field[data-i="${i}"]`);
  const picked = (c, i) => {
    const kind = fieldEl(i).querySelector('input[type="radio"]:checked').value;
    return kind === 'custom' ? fieldEl(i).querySelector('.rv-input').value.trim() : c[kind];
  };

  function refresh() {
    const si = info.changes.findIndex(c => c.field === 'dev_permit_status');
    const status = si >= 0 ? picked(info.changes[si], si) : info.dev_permit_status;
    const isDevDate = c => c.field === 'dev_permit_date' || c.field === 'dev_permit_expire';
    info.changes.forEach((c, i) => {
      if (isDevDate(c)) fieldEl(i).classList.toggle('is-off', !!status);
    });
    body.querySelector('.rv-note').hidden = !(status && (si >= 0 || info.changes.some(isDevDate)));
    const n = info.changes.filter((c, i) => (isDevDate(c) && status ? '' : picked(c, i)) !== c.current).length;
    footer.querySelector('.rv-summary').textContent = n ? `${n}개 칸이 바뀝니다.` : '지금 값과 같습니다.';
    saveBtn.disabled = !n;
  }
  // 입력칸을 누르거나 값을 넣으면 [직접 입력]이 저절로 선택됨
  const onEdit = e => {
    if (e.target.classList.contains('rv-input')) {
      e.target.closest('.rv-opt').querySelector('input[type="radio"]').checked = true;
    }
    refresh();
  };
  ['focusin', 'input', 'change'].forEach(t => body.addEventListener(t, onEdit));
  refresh();

  saveBtn.addEventListener('click', async () => {
    // 날짜를 덜 입력하면 브라우저가 빈 값으로 주므로, 빈칸으로 저장되지 않게 막음
    for (let i = 0; i < info.changes.length; i++) {
      const input = fieldEl(i).querySelector('.rv-input');
      const custom = fieldEl(i).querySelector('input[value="custom"]')?.checked;
      if (custom && !fieldEl(i).classList.contains('is-off') && input.validity.badInput) {
        toast(`${info.changes[i].label} 날짜를 다시 확인해 주세요.`, 'error');
        input.focus();
        return;
      }
    }
    const values = {}, expected = {};
    info.changes.forEach((c, i) => {
      const v = picked(c, i);
      expected[c.field] = c.current;
      values[c.field] = v;
    });
    saveBtn.disabled = true;
    const r = await histPost(`api/history/${historyId}/revert`, { values, expected })
      .catch(() => ({ ok: false, data: { error: '서버에 연결하지 못했습니다.' } }));
    if (r.ok) {
      toast('저장했습니다.', 'success');
      close();
      onChanged();
      return;
    }
    toast(r.data.error || '저장하지 못했습니다.', 'error');
    if (r.status === 409) { close(); openRevertModal(historyId, onChanged); }   // 새 값으로 다시 보여 줌
    else saveBtn.disabled = false;
  });
}

/* 전체 내용 창: 변경 전 → 변경 후. 삭제한 발전소는 여기서 복구함 */
function openDetailModal(h, onChanged) {
  if (document.querySelector('.revert-modal')) return;
  const hasFile = h.changes.some(c => c.field === 'file');
  let guide = '';
  if (h.can_restore) guide = `복구하면 발전소가 변경 전 내용 그대로 돌아옵니다.${hasFile ? ' 단, 예전에 올린 첨부파일은 복구되지 않습니다.' : ''}`;
  else if (h.action === 'delete') guide = h.plant_exists ? '이미 복구된 발전소입니다.' : '더 최근에 다시 삭제된 발전소입니다. 가장 최근 삭제 이력에서 복구할 수 있습니다.';
  else if (h.action === 'file') guide = '삭제한 첨부파일은 복구되지 않습니다.';
  else if (!HIST_WHOLE[h.action]) guide = '삭제된 발전소라 값을 되돌릴 수 없습니다. 삭제 이력에서 먼저 복구해 주세요.';

  const { box, body, close } = openHistOverlay(`${h.plant_name} — ${HIST_WHOLE[h.action] || '변경 내용'}`, 'revert-modal');
  const values = key => `<dl class="rv-values">${h.changes.map(c =>
    `<dt>${escHtml(c.label)}</dt><dd>${histValueHtml(c.field, c[key], '')}</dd>`).join('')}</dl>`;
  const before = h.action === 'create' || h.action === 'restore' ? '<div class="rv-none">없음</div>' : values('old');
  const after  = h.action === 'delete' || h.action === 'file' ? '<div class="rv-deleted">삭제</div>' : values('new');
  body.innerHTML = `
    ${guide ? `<p class="rv-guide">${guide}</p>` : ''}
    <div class="rv-compare">
      <div class="rv-side"><div class="rv-side-title">변경 전</div>${before}</div>
      <div class="rv-compare-arrow" aria-hidden="true">→</div>
      <div class="rv-side"><div class="rv-side-title">변경 후</div>${after}</div>
    </div>`;

  const footer = document.createElement('div');
  footer.className = 'plant-modal-footer';
  footer.innerHTML = `
    <button type="button" class="btn btn-outline" data-close>닫기</button>
    ${h.can_restore ? '<button type="button" class="btn btn-primary" data-restore>복구하기</button>' : ''}`;
  box.appendChild(footer);
  footer.querySelector('[data-close]').addEventListener('click', close);
  const btn = footer.querySelector('[data-restore]');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const r = await histPost(`api/history/${h.id}/restore`)
      .catch(() => ({ ok: false, data: { error: '서버에 연결하지 못했습니다.' } }));
    if (!r.ok) {
      toast(r.data.error || '복구하지 못했습니다.', 'error');
      btn.disabled = false;
      return;
    }
    toast('발전소를 복구했습니다.', 'success');
    close();
    onChanged();
  });
}

/* 목록 + [더 보기]. params: 조회 조건, opts: renderHistItem 옵션 + onTotal */
function createHistList(box, opts) {
  let params = {};
  let seq = 0;

  async function load(before) {
    const mySeq = ++seq;
    if (!before) box.innerHTML = '<div class="hist-empty">불러오는 중...</div>';
    try {
      const qs = new URLSearchParams(params);
      if (before) qs.set('before', before);
      const data = await apiGet(`api/history?${qs}`);
      if (mySeq !== seq) return;   // 그 사이 다른 조건으로 다시 조회함
      box.querySelector('.hist-load-more')?.remove();
      if (opts.onTotal) opts.onTotal(data.total);
      if (!before && !data.items.length) {
        box.innerHTML = `<div class="hist-empty">${escHtml(opts.emptyText || '변경 이력이 없습니다.')}</div>`;
        return;
      }
      if (!before) {
        box.innerHTML = `
          <table class="hist-table">
            <thead><tr>
              <th>구분</th>${opts.showPlant ? '<th>발전소</th>' : ''}<th>변경시간</th><th>바뀐 칸</th><th class="hist-th-val">변경 전</th><th class="hist-th-val">변경 후</th><th></th>
            </tr></thead>
          </table>`;
      }
      const table = box.querySelector('table');
      for (const h of data.items) table.appendChild(renderHistItem(h, opts));
      if (data.more) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline hist-load-more';
        btn.textContent = '더 보기';
        btn.addEventListener('click', () => { btn.disabled = true; load(data.items[data.items.length - 1].id); });
        box.appendChild(btn);
      }
    } catch (e) {
      if (mySeq !== seq) return;
      if (before) {
        toast(e.message, 'error');
        const btn = box.querySelector('.hist-load-more');
        if (btn) btn.disabled = false;
      } else {
        box.innerHTML = `<div class="hist-empty hist-empty--error">불러오기 실패: ${escHtml(e.message)}</div>`;
      }
    }
  }
  return { search(p) { params = p; return load(); }, reload() { return load(); } };
}

/* 발전소 한 곳의 이력 창 */
function openPlantHistoryModal(plantId, plantName, onChanged) {
  const { overlay, body, close } = openHistOverlay(`${plantName} — 변경 이력`, 'hist-modal');
  body.classList.add('hist-list');
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

  const list = createHistList(body, {
    showPlant: false,
    emptyText: '아직 변경 이력이 없습니다. 이 기능을 적용한 뒤에 수정한 내용부터 남습니다.',
    onChanged: () => { list.reload(); if (onChanged) onChanged(); },
  });
  list.search({ plant_id: plantId });
}

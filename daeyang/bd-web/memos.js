// 업무 메모 — 로그인한 사람 모두가 함께 보는 할 일·일정 메모. 날짜를 넣은 메모는 캘린더에도 표시됨
const { HttpError } = require('./history');

const MAX_CONTENT = 5000;

async function initTable(db) {
  await db.execute(`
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
      COMMENT='업무 메모 (bd-web)'
  `);
}

const isYmd = v => {
  const d = new Date(`${v}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(d) && d.toISOString().slice(0, 10) === v && v >= '2000-01-01' && v <= '2100-12-31';
};

function clean(body) {
  const b = body || {};
  const content = String(b.content ?? '').replace(/\r\n?/g, '\n').trim();
  if (!content) throw new HttpError(400, '메모 내용을 입력해 주세요.');
  if (content.length > MAX_CONTENT) throw new HttpError(400, `메모는 ${MAX_CONTENT}자까지 쓸 수 있습니다.`);
  const due = String(b.due_date || '');
  if (due && !isYmd(due)) throw new HttpError(400, '업무기한을 다시 확인해 주세요.');
  const assignee = String(b.assignee ?? '').replace(/\s+/g, ' ').trim();
  if (assignee.length > 50) throw new HttpError(400, '담당자는 50자까지 쓸 수 있습니다.');
  const priority = b.priority === undefined ? 2 : Number(b.priority);
  if (![1, 2, 3].includes(priority)) throw new HttpError(400, '중요도를 다시 골라 주세요.');
  // 완료일: undefined = 안 보냄(그대로), '' = 비움(계획), 'YYYY-MM-DD' = 그날 완료
  let doneDate;
  if (b.done_date !== undefined) {
    doneDate = String(b.done_date || '');
    if (doneDate && !isYmd(doneDate)) throw new HttpError(400, '완료일을 다시 확인해 주세요.');
    if (doneDate > ymdToday()) throw new HttpError(400, '완료일은 오늘이나 그 전 날짜로 넣어 주세요.');
  }
  return { content, due: due || null, plantId: parseInt(b.plant_id) || null, assignee, priority, doneDate };
}

async function checkPlant(db, id) {
  if (!id) return;
  const [rows] = await db.execute('SELECT id FROM bdm_plants WHERE id = ?', [id]);
  if (!rows.length) throw new HttpError(400, '발전소를 찾을 수 없습니다. 다시 골라 주세요.');
}

// show: 'open' 할 일 / 'done' 완료한 것 / 'all' 둘 다, q: 내용·담당자·발전소 이름 검색
// from~to(캘린더): 계획은 업무기한, 완료한 것은 완료일이 그 사이인 것
async function list(db, { show, q, from, to }) {
  const wheres = ['m.deleted_at IS NULL'];
  if (show !== 'all') wheres.push(`m.done_at IS ${show === 'done' ? 'NOT NULL' : 'NULL'}`);
  const params = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    wheres.push('(m.content LIKE ? OR m.assignee LIKE ? OR p.plant_name LIKE ?)');
    params.push(like, like, like);
  }
  if (isYmd(from) && isYmd(to)) {
    wheres.push('(CASE WHEN m.done_at IS NULL THEN m.due_date ELSE DATE(m.done_at) END) BETWEEN ? AND ?');
    params.push(from, to);
  }
  // 할 일이 먼저, 완료한 것은 그 아래
  // 할 일: 고정 → 날짜 빠른 순(지난 것이 먼저) → 날짜 없는 것은 최근에 적은 순 / 완료: 최근에 완료한 순
  const order = `m.done_at IS NOT NULL, m.done_at DESC, m.pinned DESC, m.due_date IS NULL, m.due_date, m.id DESC`;
  const [items] = await db.execute(
    `SELECT m.id, m.content, m.due_date, m.assignee, m.priority, m.pinned, m.done_at, m.created_at, p.id AS plant_id, p.plant_name
     FROM bdm_memos m LEFT JOIN bdm_plants p ON p.id = m.plant_id
     WHERE ${wheres.join(' AND ')} ORDER BY ${order} LIMIT 500`, params);
  const [[c]] = await db.query(
    'SELECT COUNT(*) AS total, COUNT(done_at) AS done FROM bdm_memos WHERE deleted_at IS NULL');
  return { items, open: Number(c.total) - Number(c.done), done: Number(c.done) };
}

// 담당자 칸에서 고를 이름: 지금까지 쓴 이름을 최근에 쓴 순으로
async function assignees(db) {
  const [rows] = await db.query(
    "SELECT assignee FROM bdm_memos WHERE assignee <> '' AND deleted_at IS NULL GROUP BY assignee ORDER BY MAX(id) DESC LIMIT 50");
  return rows.map(r => r.assignee);
}

// 내용 속 날짜 찾기 → 'YYYY-MM-DD' (처음 나온 것, 없으면 null)
//  연도 있음: 26.12.11 / 2026.12.11 / 2026-12-11 / 26/12/11
//  연도 없음(올해로 봄): 12/14, 12월 14일, (12.14) — '1.5MW' 같은 숫자를 날짜로 잘못 읽지 않게 점(.)은 괄호 안일 때만
function findDate(text) {
  const year = String(new Date().getFullYear());
  const pats = [
    [/(?<![\d.\-/])(\d{4}|\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})(?![\d.\-/])/g, m => [m[1].length === 2 ? `20${m[1]}` : m[1], m[2], m[3]]],
    [/(?<![\d.\-/])(\d{1,2})\/(\d{1,2})(?![\d.\-/])/g, m => [year, m[1], m[2]]],
    [/(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, m => [year, m[1], m[2]]],
    [/\(\s*(\d{1,2})\.(\d{1,2})\s*\)/g, m => [year, m[1], m[2]]],
  ];
  let best = null;
  for (const [re, parts] of pats) {
    for (const m of text.matchAll(re)) {
      const [y, mo, d] = parts(m);
      const v = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
      if (isYmd(v) && (!best || m.index < best.at)) best = { at: m.index, v };
      if (isYmd(v)) break;
    }
  }
  return best ? best.v : null;
}

// 내용 속 발전소 이름 찾기: 띄어쓰기를 빼고 비교해, 내용에 이름이 통째로 들어 있는 발전소가 딱 하나일 때만 (애매하면 null)
async function findPlant(db, text) {
  const t = text.replace(/\s+/g, '');
  const [rows] = await db.query('SELECT id, plant_name FROM bdm_plants');
  const hits = rows.filter(r => {
    const n = String(r.plant_name || '').replace(/\s+/g, '');
    return n.length >= 2 && t.includes(n);
  });
  // '정일1호'와 '정일1호태양광'처럼 짧은 이름이 긴 이름 안에 든 경우엔 긴 쪽 하나로 봄
  const top = hits.filter(a => !hits.some(b => b !== a && b.plant_name.replace(/\s+/g, '').includes(a.plant_name.replace(/\s+/g, ''))));
  return top.length === 1 ? top[0].id : null;
}

// 내용을 보고 빈 칸을 채움(m을 고침). 채운 것을 돌려줌
//  내용에 적힌 날짜: '완료'로 완료 처리되는 메모면 완료일로(오늘이나 그 전일 때만), 아니면 업무기한 칸이 빈 경우 업무기한으로
//  발전소: 칸이 비어 있으면 내용에 적힌 발전소 이름으로
async function autoFill(db, m, autoDone) {
  const filled = {};
  const found = findDate(m.content);
  if (found && autoDone) { if (found <= ymdToday()) { m.doneDate = found; filled.doneDate = found; } }
  else if (found && !m.due) { m.due = found; filled.due = found; }
  if (!m.plantId) { m.plantId = await findPlant(db, m.content); if (m.plantId) filled.plant = true; }
  return filled;
}

// 새 메모: 완료일을 넣었거나 내용에 '완료'가 있으면 처음부터 완료한 메모로(끝난 일을 기록해 두는 경우)
async function create(db, body, username) {
  const m = clean(body);
  const autoDone = !m.doneDate && m.content.includes('완료');
  const filled = await autoFill(db, m, autoDone);
  await checkPlant(db, m.plantId);
  const params = [m.content, m.due, m.plantId, m.assignee, m.priority, username];
  let doneAt = 'NULL';
  if (m.doneDate) { params.push(m.doneDate); doneAt = `CONCAT(?, ' ', CURTIME())`; }
  else if (autoDone) doneAt = 'NOW()';
  const [r] = await db.execute(
    `INSERT INTO bdm_memos (content, due_date, plant_id, assignee, priority, username, done_at) VALUES (?, ?, ?, ?, ?, ?, ${doneAt})`,
    params);
  return { id: r.insertId, done: autoDone, filled };
}

function ymdToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const GONE = '이미 삭제된 메모입니다.';

async function update(db, id, body) {
  const m = clean(body);
  const [rows] = await db.execute('SELECT content, plant_id, done_at FROM bdm_memos WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!rows.length) throw new HttpError(404, GONE);
  // 같이 쓰는 메모라, 창을 열어 둔 사이 다른 사람이 고친 내용을 덮어쓰지 않게 함
  if (body.old_content !== undefined && rows[0].content !== body.old_content) {
    throw new HttpError(409, '그 사이 다른 곳에서 내용이 바뀌었습니다. 새로고침한 뒤 다시 열어 주세요.');
  }
  // 내용을 바꿨을 때만 자동으로 정함 (내용은 그대로 두고 일부러 비운 칸은 다시 채우지 않음)
  const old = rows[0];
  const changed = m.content !== old.content;
  const oldDate = old.done_at ? String(old.done_at).slice(0, 10) : '';
  // 새로 '완료'를 써 넣었고 아직 계획이면 완료로 (전에도 '완료'가 있었는데 계획으로 되돌린 메모는 그대로)
  const autoDone = changed && !old.done_at && !m.doneDate && m.content.includes('완료') && !old.content.includes('완료');
  const filled = changed ? await autoFill(db, m, autoDone) : {};
  if (m.plantId !== old.plant_id) await checkPlant(db, m.plantId);
  const params = [m.content, m.due, m.plantId, m.assignee, m.priority];
  let doneSet = '';
  if (m.doneDate) {
    // 완료일을 넣었거나 바꿈 (같은 날 그대로면 손대지 않음)
    if (m.doneDate !== oldDate) { params.push(m.doneDate); doneSet = `, done_at = CONCAT(?, ' ', CURTIME())`; }
  } else if (autoDone) {
    doneSet = ', done_at = NOW()';
  } else if (m.doneDate === '' && old.done_at) {
    doneSet = ', done_at = NULL';   // 완료일 칸을 비움 → 계획으로
  }
  params.push(id);
  await db.execute(`UPDATE bdm_memos SET content = ?, due_date = ?, plant_id = ?, assignee = ?, priority = ?${doneSet} WHERE id = ?`, params);
  return { done: autoDone, filled };
}

// body: { done: true/false } 또는 { pinned: true/false }
async function setState(db, id, body) {
  const b = body || {};
  const sets = [];
  if (typeof b.done === 'boolean') sets.push(b.done ? 'done_at = NOW()' : 'done_at = NULL');
  if (typeof b.pinned === 'boolean') sets.push(`pinned = ${b.pinned ? 1 : 0}`);
  if (!sets.length) throw new HttpError(400, '바꿀 내용이 없습니다.');
  const [r] = await db.execute(`UPDATE bdm_memos SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`, [id]);
  if (!r.affectedRows) throw new HttpError(404, GONE);
}

async function remove(db, id) {
  await db.execute('UPDATE bdm_memos SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL', [id]);
}

module.exports = { initTable, list, assignees, create, update, setState, remove };

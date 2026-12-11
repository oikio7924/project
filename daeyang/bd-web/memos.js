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
  if (due && !isYmd(due)) throw new HttpError(400, '날짜를 다시 확인해 주세요.');
  const assignee = String(b.assignee ?? '').replace(/\s+/g, ' ').trim();
  if (assignee.length > 50) throw new HttpError(400, '담당자는 50자까지 쓸 수 있습니다.');
  const priority = b.priority === undefined ? 2 : Number(b.priority);
  if (![1, 2, 3].includes(priority)) throw new HttpError(400, '중요도를 다시 골라 주세요.');
  return { content, due: due || null, plantId: parseInt(b.plant_id) || null, assignee, priority };
}

async function checkPlant(db, id) {
  if (!id) return;
  const [rows] = await db.execute('SELECT id FROM bdm_plants WHERE id = ?', [id]);
  if (!rows.length) throw new HttpError(400, '발전소를 찾을 수 없습니다. 다시 골라 주세요.');
}

// show: 'open' 할 일 / 'done' 완료한 것 / 'all' 둘 다, q: 내용·담당자·발전소 이름 검색, from~to: 날짜가 그 사이인 것(캘린더)
async function list(db, { show, q, from, to }) {
  const wheres = ['m.deleted_at IS NULL'];
  if (show !== 'all') wheres.push(`m.done_at IS ${show === 'done' ? 'NOT NULL' : 'NULL'}`);
  const params = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    wheres.push('(m.content LIKE ? OR m.assignee LIKE ? OR p.plant_name LIKE ?)');
    params.push(like, like, like);
  }
  if (isYmd(from) && isYmd(to)) { wheres.push('m.due_date BETWEEN ? AND ?'); params.push(from, to); }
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

async function create(db, body, username) {
  const m = clean(body);
  await checkPlant(db, m.plantId);
  const [r] = await db.execute(
    'INSERT INTO bdm_memos (content, due_date, plant_id, assignee, priority, username) VALUES (?, ?, ?, ?, ?, ?)',
    [m.content, m.due, m.plantId, m.assignee, m.priority, username]);
  return r.insertId;
}

const GONE = '이미 삭제된 메모입니다.';

async function update(db, id, body) {
  const m = clean(body);
  const [rows] = await db.execute('SELECT content, plant_id FROM bdm_memos WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!rows.length) throw new HttpError(404, GONE);
  // 같이 쓰는 메모라, 창을 열어 둔 사이 다른 사람이 고친 내용을 덮어쓰지 않게 함
  if (body.old_content !== undefined && rows[0].content !== body.old_content) {
    throw new HttpError(409, '그 사이 다른 곳에서 내용이 바뀌었습니다. 새로고침한 뒤 다시 열어 주세요.');
  }
  if (m.plantId !== rows[0].plant_id) await checkPlant(db, m.plantId);
  await db.execute('UPDATE bdm_memos SET content = ?, due_date = ?, plant_id = ?, assignee = ?, priority = ? WHERE id = ?', [m.content, m.due, m.plantId, m.assignee, m.priority, id]);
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

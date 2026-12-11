// 발전소 변경 이력 — 누가·언제·어느 발전소의 어떤 칸을 어떻게 바꿨는지 남기고, 되돌리기에 사용
// 발전소 정보를 바꾸는 곳은 모두 이 파일의 함수를 거쳐야 이력이 빠지지 않는다.
// 값 변경과 이력 기록은 한 트랜잭션이라, 이력을 못 남기면 변경도 저장되지 않는다.

const FIELD_LABELS = {
  plant_name: '발전소 명',
  owner_name: '사업자 명',
  contact: '연락처',
  address: '주소',
  capacity: '용량',
  install_type: '설치형태',
  memo: '메모',
  power_biz_permit_scheduled: '발전사업허가예정일',
  power_biz_permit_date: '발전사업허가일',
  power_biz_permit_expire: '발전사업만료일',
  dev_permit_status: '개발행위 구분',
  dev_permit_date: '개발행위허가일',
  dev_permit_expire: '개발행위만료일',
  ppa_receive_date: 'PPA 접수일',
  ppa_receive_capacity: 'PPA 접수용량',
  dev_completion_date: '개발행위준공일',
  commercial_operation_date: '상업운전개시일',
  nas_folder: 'NAS 서류 폴더',
};
const TRACK_FIELDS = Object.keys(FIELD_LABELS);

const DATE_FIELDS = new Set([
  'power_biz_permit_scheduled', 'power_biz_permit_date', 'power_biz_permit_expire',
  'dev_permit_date', 'dev_permit_expire', 'ppa_receive_date',
  'dev_completion_date', 'commercial_operation_date',
]);
// 빈 값을 NULL 로 넣는 칸 (나머지 글자 칸은 NOT NULL DEFAULT '' 라서 빈 문자열)
const NULLABLE = new Set([...DATE_FIELDS, 'memo', 'nas_folder']);

const DEV_STATUSES = new Set(['', '미대상', '면제대상']);

// 화면의 구분(등록·수정·삭제)에 들어가는 작업 (history-view.js 의 HIST_KIND 와 같은 기준)
const KIND_ACTIONS = {
  create: ['create', 'restore'],
  update: ['update', 'nas', 'file', 'revert'],
  delete: ['delete'],
};

const REVERTABLE = new Set(['update', 'nas', 'revert']);

async function initTable(db) {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS bdm_plant_history (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY COMMENT '이력 ID',
      plant_id INT UNSIGNED NOT NULL COMMENT 'bdm_plants.id (삭제된 발전소의 번호도 그대로 남음)',
      plant_name VARCHAR(255) NOT NULL DEFAULT '' COMMENT '변경 당시 발전소 명',
      action VARCHAR(20) NOT NULL COMMENT 'create=등록, update=수정, delete=삭제, nas=NAS 폴더 연결·변경·해제, file=첨부파일 삭제, revert=되돌리기, restore=삭제한 발전소 복구',
      source VARCHAR(20) NOT NULL DEFAULT 'web' COMMENT 'web=화면에서 입력, excel=엑셀 등록, auto=서류 폴더 자동 연결',
      username VARCHAR(100) NOT NULL DEFAULT '' COMMENT '작업한 로그인 아이디 (bdm_users.username)',
      changes LONGTEXT NOT NULL COMMENT '바뀐 칸 목록 JSON [{field, old, new}], 빈 값은 빈 문자열',
      ref_id INT UNSIGNED NULL DEFAULT NULL COMMENT 'revert·restore일 때 대상이 된 이력 ID, 그 외 NULL',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '작업 일시',
      INDEX idx_bdm_history_plant (plant_id, id),
      INDEX idx_bdm_history_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      COMMENT='발전소 정보 변경 이력 (bd-web)'
  `);
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function withTx(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

// 비교·기록용 값: 빈 값은 '', 날짜는 YYYY-MM-DD, 줄바꿈과 앞뒤 공백 차이는 무시
function norm(field, v) {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/\r\n?/g, '\n').trim();
  if (!DATE_FIELDS.has(field)) return s;
  const d = s.slice(0, 10);
  return d === '0000-00-00' ? '' : d;
}

function dbValue(field, v) {
  const empty = v === null || v === undefined || v === '';
  if (empty) return NULLABLE.has(field) ? null : '';
  return v;
}

function diff(oldRow, newRow, fields) {
  return fields
    .map(f => ({ field: f, old: norm(f, oldRow[f]), new: norm(f, newRow[f]) }))
    .filter(c => c.old !== c.new);
}

async function addHistory(conn, { plantId, plantName, action, changes, meta, refId }) {
  await conn.execute(
    `INSERT INTO bdm_plant_history (plant_id, plant_name, action, source, username, changes, ref_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [plantId, plantName || '', action, meta.source || 'web', meta.username || '', JSON.stringify(changes), refId || null]
  );
}

async function lockPlant(conn, id) {
  const [rows] = await conn.execute('SELECT * FROM bdm_plants WHERE id = ? FOR UPDATE', [id]);
  return rows[0] || null;
}

async function writePlant(conn, id, data) {
  const fields = Object.keys(data).filter(f => TRACK_FIELDS.includes(f));
  if (!fields.length) return;
  await conn.execute(
    `UPDATE bdm_plants SET ${fields.map(f => `${f} = ?`).join(', ')} WHERE id = ?`,
    [...fields.map(f => dbValue(f, data[f])), id]
  );
}

async function createPlant(pool, data, meta) {
  return withTx(pool, async conn => {
    const fields = Object.keys(data).filter(f => TRACK_FIELDS.includes(f));
    const [r] = await conn.execute(
      `INSERT INTO bdm_plants (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
      fields.map(f => dbValue(f, data[f]))
    );
    await addHistory(conn, {
      plantId: r.insertId, plantName: data.plant_name, action: 'create', changes: diff({}, data, fields), meta,
    });
    return r.insertId;
  });
}

// data 에 있는 칸만 고치고, 실제로 바뀐 칸만 이력에 남긴다.
// 발전소가 없거나 when(현재 행)이 false 면 아무것도 하지 않고 false
async function updatePlant(pool, id, data, meta, { action = 'update', when } = {}) {
  return withTx(pool, async conn => {
    const row = await lockPlant(conn, id);
    if (!row || (when && !when(row))) return false;
    const changes = diff(row, data, Object.keys(data).filter(f => TRACK_FIELDS.includes(f)));
    await writePlant(conn, id, data);
    if (changes.length) {
      await addHistory(conn, { plantId: id, plantName: data.plant_name || row.plant_name, action, changes, meta });
    }
    return true;
  });
}

// 지운 발전소 행 목록을 돌려줌 (디스크의 첨부파일은 호출한 쪽에서 지움)
async function deletePlants(pool, ids, meta) {
  return withTx(pool, async conn => {
    const deleted = [];
    for (const id of new Set(ids.map(Number))) {
      const row = await lockPlant(conn, id);
      if (!row) continue;
      const [files] = await conn.execute('SELECT original_filename FROM bdm_plant_files WHERE plant_id = ? ORDER BY id', [id]);
      const changes = [
        ...diff(row, {}, TRACK_FIELDS),
        ...files.map(f => ({ field: 'file', old: f.original_filename, new: '' })),
      ];
      await conn.execute('DELETE FROM bdm_plant_files WHERE plant_id = ?', [id]);
      await conn.execute('DELETE FROM bdm_plants WHERE id = ?', [id]);
      await addHistory(conn, { plantId: id, plantName: row.plant_name, action: 'delete', changes, meta });
      deleted.push(row);
    }
    return deleted;
  });
}

// 지운 첨부파일 행 목록을 돌려줌
async function deleteFiles(pool, plantId, fileIds, meta) {
  return withTx(pool, async conn => {
    const marks = fileIds.map(() => '?').join(',');
    const [rows] = await conn.execute(
      `SELECT id, original_filename FROM bdm_plant_files WHERE plant_id = ? AND id IN (${marks}) FOR UPDATE`,
      [plantId, ...fileIds]
    );
    if (!rows.length) return rows;
    await conn.execute(`DELETE FROM bdm_plant_files WHERE plant_id = ? AND id IN (${marks})`, [plantId, ...fileIds]);
    const [p] = await conn.execute('SELECT plant_name FROM bdm_plants WHERE id = ?', [plantId]);
    await addHistory(conn, {
      plantId, plantName: p.length ? p[0].plant_name : '', action: 'file',
      changes: rows.map(r => ({ field: 'file', old: r.original_filename, new: '' })), meta,
    });
    return rows;
  });
}

async function listHistory(pool, { plantId, q, from, to, type, before, limit }) {
  const wheres = [];
  const params = [];
  if (plantId) { wheres.push('h.plant_id = ?'); params.push(plantId); }
  if (q) {
    // 이름을 바꾼 발전소는 예전 이름·지금 이름 어느 쪽으로도 찾을 수 있게
    wheres.push('(p.plant_name LIKE ? OR h.plant_id IN (SELECT plant_id FROM bdm_plant_history WHERE plant_name LIKE ?))');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (from) { wheres.push('h.created_at >= ?'); params.push(`${from} 00:00:00`); }
  if (to)   { wheres.push('h.created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
  if (KIND_ACTIONS[type]) {
    wheres.push(`h.action IN (${KIND_ACTIONS[type].map(() => '?').join(',')})`);
    params.push(...KIND_ACTIONS[type]);
  }

  const join = 'FROM bdm_plant_history h LEFT JOIN bdm_plants p ON p.id = h.plant_id';
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${join} ${where}`, params);

  const pageWhere = before ? `${where ? where + ' AND' : 'WHERE'} h.id < ?` : where;
  const [rows] = await pool.execute(
    `SELECT h.*, p.id AS alive_id, p.plant_name AS current_name,
            (SELECT MAX(x.id) FROM bdm_plant_history x WHERE x.plant_id = h.plant_id AND x.action = 'delete') AS last_delete_id
     ${join} ${pageWhere} ORDER BY h.id DESC LIMIT ${limit + 1}`,
    before ? [...params, before] : params
  );
  const items = rows.slice(0, limit).map(r => {
    const exists = r.alive_id !== null;
    return {
      id: r.id,
      plant_id: r.plant_id,
      plant_name: r.plant_name,
      current_name: r.current_name,
      plant_exists: exists,
      action: r.action,
      source: r.source,
      username: r.username,
      created_at: r.created_at,
      ref_id: r.ref_id,
      can_revert: exists && REVERTABLE.has(r.action),
      can_restore: !exists && r.id === r.last_delete_id,   // 여러 번 지웠으면 마지막 삭제만
      changes: JSON.parse(r.changes).map(c => ({ ...c, label: FIELD_LABELS[c.field] || '첨부파일' })),
    };
  });
  return { total: Number(total), items, more: rows.length > limit };
}

async function getEntry(conn, id) {
  const [rows] = await conn.execute('SELECT * FROM bdm_plant_history WHERE id = ?', [id]);
  if (!rows.length) throw new HttpError(404, '이력을 찾을 수 없습니다.');
  return { ...rows[0], changes: JSON.parse(rows[0].changes) };
}

async function getRevertable(conn, id) {
  const h = await getEntry(conn, id);
  if (!REVERTABLE.has(h.action)) throw new HttpError(400, '되돌릴 수 없는 이력입니다.');
  h.changes = h.changes.filter(c => FIELD_LABELS[c.field]);
  return h;
}

const GONE = '삭제된 발전소입니다. 삭제 이력에서 먼저 복구해 주세요.';

// 되돌리기 창에 보여 줄 값: 칸마다 변경 전(old)·변경 후(new)·지금 값(current)
async function revertInfo(pool, id) {
  const h = await getRevertable(pool, id);
  const [rows] = await pool.execute('SELECT * FROM bdm_plants WHERE id = ?', [h.plant_id]);
  if (!rows.length) throw new HttpError(404, GONE);
  return {
    id: h.id,
    plant_name: rows[0].plant_name,
    dev_permit_status: norm('dev_permit_status', rows[0].dev_permit_status),
    changes: h.changes.map(c => ({ ...c, label: FIELD_LABELS[c.field], current: norm(c.field, rows[0][c.field]) })),
  };
}

function checkValue(field, v, isAllowedFolder) {
  const label = FIELD_LABELS[field];
  if (field === 'plant_name' && !v) throw new HttpError(400, '발전소 명은 비울 수 없습니다.');
  if (field === 'dev_permit_status' && !DEV_STATUSES.has(v)) throw new HttpError(400, `${label} 값이 올바르지 않습니다.`);
  if (field === 'nas_folder' && v && !isAllowedFolder(v)) throw new HttpError(400, '지금 연결할 수 없는 NAS 폴더입니다.');
  if (DATE_FIELDS.has(field) && v) {
    const d = new Date(`${v}T00:00:00Z`);
    const real = /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(d) && d.toISOString().slice(0, 10) === v;
    if (!real || v < '1900-01-01' || v > '2100-12-31') throw new HttpError(400, `${label} 날짜를 다시 확인해 주세요.`);
  }
}

// 이력에 있는 칸을 values 의 값으로 바꿈 (변경 전 값이거나 직접 입력한 값).
// expected: 창에 보여 준 지금 값 — 그 사이 값이 또 바뀌었으면 덮어쓰지 않고 409
async function revert(pool, id, { values, expected, isAllowedFolder }, meta) {
  return withTx(pool, async conn => {
    const h = await getRevertable(conn, id);
    const data = {};
    for (const c of h.changes) {
      if (!Object.prototype.hasOwnProperty.call(values || {}, c.field)) continue;
      // 글 앞뒤 공백만 정리하고, 날짜는 자르지 않고 그대로 검사
      const v = values[c.field];
      data[c.field] = v === null || v === undefined ? '' : String(v).replace(/\r\n?/g, '\n').trim();
      checkValue(c.field, data[c.field], isAllowedFolder);
    }
    if (!Object.keys(data).length) throw new HttpError(400, '바꿀 칸이 없습니다.');

    const row = await lockPlant(conn, h.plant_id);
    if (!row) throw new HttpError(404, GONE);
    if (Object.keys(data).some(f => norm(f, row[f]) !== norm(f, (expected || {})[f]))) {
      throw new HttpError(409, '그 사이 값이 또 바뀌었습니다. 다시 확인해 주세요.');
    }
    // 개발행위가 미대상/면제대상이면 날짜는 비움 (등록 화면과 같은 규칙)
    const status = 'dev_permit_status' in data ? data.dev_permit_status : norm('dev_permit_status', row.dev_permit_status);
    if (status && ['dev_permit_status', 'dev_permit_date', 'dev_permit_expire'].some(f => f in data)) {
      data.dev_permit_date = '';
      data.dev_permit_expire = '';
    }
    const done = diff(row, data, Object.keys(data));
    if (!done.length) throw new HttpError(400, '지금 값과 같아서 바뀌는 것이 없습니다.');
    await writePlant(conn, h.plant_id, data);
    await addHistory(conn, {
      plantId: h.plant_id, plantName: data.plant_name || row.plant_name, action: 'revert', changes: done, meta, refId: h.id,
    });
    return { plant_id: h.plant_id, reverted: done.length };
  });
}

// 삭제한 발전소를 원래 번호로 복구 (첨부파일은 이미 지워져 복구하지 못함)
async function restore(pool, id, { isAllowedFolder }, meta) {
  return withTx(pool, async conn => {
    const h = await getEntry(conn, id);
    if (h.action !== 'delete') throw new HttpError(400, '삭제 이력만 복구할 수 있습니다.');
    if (await lockPlant(conn, h.plant_id)) throw new HttpError(400, '이미 복구한 발전소입니다.');
    const [[last]] = await conn.execute(
      "SELECT MAX(id) AS id FROM bdm_plant_history WHERE plant_id = ? AND action = 'delete'", [h.plant_id]);
    if (last.id !== h.id) throw new HttpError(400, '예전 삭제 이력입니다. 가장 최근 삭제 이력에서 복구해 주세요.');
    const data = {};
    for (const c of h.changes) if (FIELD_LABELS[c.field]) data[c.field] = c.old;
    if (data.nas_folder && !isAllowedFolder(data.nas_folder)) delete data.nas_folder;

    const fields = Object.keys(data);
    await conn.execute(
      `INSERT INTO bdm_plants (id, ${fields.join(',')}) VALUES (?, ${fields.map(() => '?').join(',')})`,
      [h.plant_id, ...fields.map(f => dbValue(f, data[f]))]
    );
    await addHistory(conn, {
      plantId: h.plant_id, plantName: data.plant_name, action: 'restore', changes: diff({}, data, fields), meta, refId: h.id,
    });
    return { plant_id: h.plant_id };
  });
}

module.exports = {
  HttpError, initTable, createPlant, updatePlant, deletePlants, deleteFiles, listHistory, revertInfo, revert, restore,
};

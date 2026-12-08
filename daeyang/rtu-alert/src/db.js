'use strict';
// 모니터링 DB 읽기 (rtualert 계정은 SELECT만 가능)

const mysql = require('mysql2/promise');

let pool = null;
function getPool(cfg) {
  if (!pool) {
    pool = mysql.createPool({ ...cfg, waitForConnections: true, connectionLimit: 2, connectTimeout: 10000, dateStrings: false, timezone: 'local' });
  }
  return pool;
}

// 운영 중(DPP_STATUS='Y') 발전소별 최신 메인 행 (어제~오늘) + 인버터별 최신 행(오늘)
async function loadSnapshot(cfg) {
  const db = getPool(cfg);
  const [plants] = await db.query(
    `SELECT b.DPP_KEYNO AS keyno, b.DPP_NAME AS name, a.DDM_STATUS AS ddmStatus, a.DDM_DATE AS lastDate,
            b.DPP_X_LOCATION AS lat, b.DPP_Y_LOCATION AS lng
       FROM dy_power_plant b
       LEFT JOIN (
         SELECT DDM_DPP_KEYNO, MAX(DDM_DATE) AS max_dt
           FROM dy_inverter_data_main
          WHERE DDM_DATE >= CURDATE() - INTERVAL 1 DAY
          GROUP BY DDM_DPP_KEYNO
       ) x ON x.DDM_DPP_KEYNO = b.DPP_KEYNO
       LEFT JOIN dy_inverter_data_main a
         ON a.DDM_DPP_KEYNO = x.DDM_DPP_KEYNO AND a.DDM_DATE = x.max_dt
      WHERE b.DPP_STATUS = 'Y'`);

  // 같은 시각에 메인 행이 2개 이상이면 하나만
  const byKey = new Map();
  for (const p of plants) if (!byKey.has(String(p.keyno))) byKey.set(String(p.keyno), { ...p, inverters: [] });

  const [inv] = await db.query(
    `SELECT d.DP_KEYNO AS keyno, d.DI_NAME AS name, d.Work_Mode AS workMode, d.DSP_Error_Code AS error,
            d.Phase_voltage_of_phase_A AS va, d.Phase_voltage_of_phase_B AS vb, d.Phase_voltage_of_phase_C AS vc,
            d.Conn_date AS connDate
       FROM dy_inverter_data d
       JOIN (
         SELECT DP_KEYNO, DI_NAME, MAX(Conn_date) AS max_dt
           FROM dy_inverter_data
          WHERE Conn_date >= CURDATE()
          GROUP BY DP_KEYNO, DI_NAME
       ) y ON y.DP_KEYNO = d.DP_KEYNO AND y.DI_NAME = d.DI_NAME AND y.max_dt = d.Conn_date`);
  const seen = new Set();
  for (const r of inv) {
    const k = String(r.keyno);
    const id = k + '|' + r.name;
    if (seen.has(id) || !byKey.has(k)) continue;
    seen.add(id);
    byKey.get(k).inverters.push(r);
  }
  return [...byKey.values()];
}

async function close() { if (pool) { await pool.end(); pool = null; } }

module.exports = { loadSnapshot, close };

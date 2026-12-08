'use strict';
// 일출·일몰 시각 계산 (NOAA 간이식, 오차 1~2분) — 해 질 무렵 인버터가 꺼지며 생기는 가짜 장애·통신값 없음을 피하려고
// 기본 위치: 광주 (위도 35.16, 경도 126.85)

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// date 의 그 날(로컬) 일출·일몰을 Date 로. 극지방처럼 해가 안 지거나 안 뜨면 null
function sunTimes(date, lat = 35.16, lon = 126.85) {
  const y = date.getFullYear();
  const start = new Date(y, 0, 1);
  const n = Math.floor((new Date(y, date.getMonth(), date.getDate()) - start) / 86400000) + 1;   // 연중 날짜
  const g = ((2 * Math.PI) / 365) * (n - 1);                                                      // 연중 각도(정오 기준 근사)
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));                                   // 균시차(분)
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);       // 적위(rad)
  const cosH = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosH < -1 || cosH > 1) return null;
  const ha = deg(Math.acos(cosH));
  const tz = -new Date(y, date.getMonth(), date.getDate(), 12).getTimezoneOffset();             // 로컬 UTC 차(분), KST=540
  const noon = 720 - 4 * lon - eqt + tz;                                                          // 남중 시각(로컬 분)
  const at = (min) => new Date(y, date.getMonth(), date.getDate(), 0, Math.round(min));
  return { sunrise: at(noon - 4 * ha), sunset: at(noon + 4 * ha) };
}

module.exports = { sunTimes };

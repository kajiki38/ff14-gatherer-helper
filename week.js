// 週間リセットの計算。DOMに依存しない純粋関数のみ。
// FF14の週間リセットは毎週火曜 08:00 UTC(日本時間 火曜17:00)。

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// 最初の基準点: 1970-01-06(火) 08:00 UTC
const WEEK_ANCHOR_MS = (5 * 24 + 8) * 60 * 60 * 1000;

/** その時刻が属する「リセット週」の通し番号。リセットをまたぐと1増える */
function weekIndex(realMs) {
  return Math.floor((realMs - WEEK_ANCHOR_MS) / WEEK_MS);
}

/** 次の週間リセットの時刻(エポックms)。ちょうどリセット時刻なら翌週を返す */
function nextResetMs(realMs) {
  return WEEK_ANCHOR_MS + (weekIndex(realMs) + 1) * WEEK_MS;
}

/** 残り時間の表示: 「3日 04:05:06」/ 1日未満は「04:05:06」 */
function fmtCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const p = (n) => String(n).padStart(2, "0");
  const hms = `${p(Math.floor((s % 86400) / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  return d > 0 ? `${d}日 ${hms}` : hms;
}

if (typeof module !== "undefined") {
  module.exports = { weekIndex, nextResetMs, fmtCountdown, WEEK_MS };
}

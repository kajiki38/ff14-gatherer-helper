// エオルゼア時間(ET)の計算。DOMに依存しない純粋関数のみ。
// ETは現実時間の 3600/175 倍速 (ET1時間 = 現実2分55秒, ET1日 = 現実70分)。

const ET_RATE = 3600 / 175;
const ET_DAY_MIN = 24 * 60;
const REAL_SEC_PER_ET_MIN = 175 / 60;

/** 現実のエポックms(+ETオフセット分) → ETの「1日の中の分」(0 <= x < 1440, 小数あり) */
function etMinuteOfDay(realMs, offsetEtMin = 0) {
  const etMin = (realMs * ET_RATE) / 60000 + offsetEtMin;
  return ((etMin % ET_DAY_MIN) + ET_DAY_MIN) % ET_DAY_MIN;
}

/** 手動設定: 今のETを targetMin (0-1439) にするためのオフセット(ET分) */
function offsetForTarget(realMs, targetMin) {
  return targetMin - etMinuteOfDay(realMs, 0);
}

/**
 * アイテムの状態を返す。
 * active=true : 採集可能。remain = 終了までのET分
 * active=false: 待ち。    remain = 次の出現までのET分
 * start は該当ウィンドウの開始ET(時)
 */
function itemStatus(times, durationHours, nowMin) {
  const dur = durationHours * 60;
  let best = null;
  for (const h of times) {
    const start = (h % 24) * 60;
    const since = (nowMin - start + ET_DAY_MIN) % ET_DAY_MIN; // 開始からの経過
    if (since < dur) return { active: true, remain: dur - since, start: h % 24 };
    const until = ET_DAY_MIN - since;
    if (!best || until < best.remain) best = { active: false, remain: until, start: h % 24 };
  }
  return best;
}

function etMinToRealSec(etMin) {
  return etMin * REAL_SEC_PER_ET_MIN;
}

function fmtEt(min) {
  const m = Math.floor(min);
  return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

function fmtReal(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}分${String(s % 60).padStart(2, "0")}秒` : `${s}秒`;
}

if (typeof module !== "undefined") {
  module.exports = { etMinuteOfDay, offsetForTarget, itemStatus, etMinToRealSec, fmtEt, fmtReal, ET_DAY_MIN };
}

// 作りたいものリスト(アイテム検索のページにある)へ、ほかのページから足すためのボタン。
// wishBtn([[アイテムid, クラス, 個数], ...]) がボタンの HTML を返す。クリックはここでまとめて受ける。
// 保存先はアイテム検索と同じ。足したアイテムは added に書いておき、アイテム検索を開いたときに素材と工程のチェックを外してもらう。
(() => {
  const KEY = "ff14-gatherer-helper:list:v1", MAX_ENTRIES = 100, MAX_QTY = 999;
  /** qtyFrom: 個数を読む入力欄の id(省略時は entries の個数) */
  window.wishBtn = (entries, qtyFrom) =>
    `<span class="wl-ext"><button type="button" class="ghost" data-wish="${entries.map((e) => e.join(":")).join(",")}"${qtyFrom ? ` data-wish-qty="${qtyFrom}"` : ""} title="アイテム検索の「作りたいものリスト」に追加">リストに追加</button><a class="wl-link" href="search.html#list">リストを見る</a><span class="wl-msg sub" aria-live="polite"></span></span>`;

  function add(entries) {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { s = null; }
    if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
    if (!Array.isArray(s.items)) s.items = [];
    if (!Array.isArray(s.added)) s.added = [];
    let ok = 0, full = 0;
    for (const [id, craft, n] of entries) {
      let e = s.items.find((x) => x && x.id === id);
      if (e) e.n = Math.min(MAX_QTY, (Number.isInteger(e.n) ? e.n : 1) + n);
      else if (s.items.length >= MAX_ENTRIES) { full++; continue; }
      else s.items.push({ id, craft, n: Math.min(MAX_QTY, n) });
      if (!s.added.includes(id)) s.added.push(id);
      ok++;
    }
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { return { ok: 0, full, fail: true }; }
    return { ok, full };
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("button[data-wish]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const q = b.dataset.wishQty && document.getElementById(b.dataset.wishQty);
    const qn = q ? Math.floor(Number(q.value)) : NaN;
    const entries = b.dataset.wish.split(",").map((x) => x.split(":").map(Number))
      .map(([id, craft, n]) => [id, craft, Number.isInteger(qn) && qn >= 1 ? Math.min(MAX_QTY, qn) : n]);
    const r = add(entries);
    const msg = b.parentNode.querySelector(".wl-msg");
    if (!msg) return;
    msg.textContent = r.fail ? "保存できませんでした" : r.full && !r.ok ? `リストがいっぱいです(${MAX_ENTRIES}件まで)`
      : `追加しました${r.full ? `(${r.full}件は入りきりませんでした)` : ""}`;
    clearTimeout(b._t);
    b._t = setTimeout(() => { msg.textContent = ""; }, 2500);
  }, true);
})();

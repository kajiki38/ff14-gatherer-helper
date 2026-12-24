(() => {
  const STORE_KEY = "ff14-gatherer-helper:tribe:v1";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cp = (s) => (typeof cpBtn === "function" ? cpBtn(s) : "");
  const IDS = new Set(CL_TRIBES.flatMap((t) => t.quests.map((q) => q.id)));
  const KINDS = [["all", "すべて"], ["c", "クラフター"], ["g", "ギャザラー"]];
  const isKind = (t, k) => k === "all" || t.kind.includes(k === "c" ? "クラフター" : "ギャザラー");

  // ---- 状態 ---- done: 完了済みのクエスト
  const state = { kind: "all", hideDone: false, done: new Set() };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (s) {
      if (KINDS.some(([k]) => k === s.kind)) state.kind = s.kind;
      state.hideDone = !!s.hideDone;
      if (Array.isArray(s.done)) state.done = new Set(s.done.filter((id) => IDS.has(id)));
    }
  } catch (_) { /* 保存データが壊れていたら既定値 */ }
  const save = () => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ kind: state.kind, hideDone: state.hideDone, done: [...state.done] })); } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  // 二者択一のクエスト(組 alt が同じもの)は、どちらか一方が済めばその組は完了
  function count(t) {
    const groups = new Map();
    let n = 0, d = 0;
    for (const q of t.quests) {
      if (q.alt) groups.set(q.alt, groups.get(q.alt) || state.done.has(q.id));
      else { n++; if (state.done.has(q.id)) d++; }
    }
    for (const v of groups.values()) { n++; if (v) d++; }
    return { n, d };
  }

  function render() {
    const ts = CL_TRIBES.filter((t) => isKind(t, state.kind));
    const cs = ts.map(count);
    $("count").textContent = `完了 ${cs.reduce((a, c) => a + c.d, 0)}/${cs.reduce((a, c) => a + c.n, 0)}`;
    $("list").innerHTML = ts.map((t, i) => {
      const all = cs[i].d === cs[i].n;
      const rows = t.quests.filter((q) => !(state.hideDone && state.done.has(q.id))).map((q) => {
        const done = state.done.has(q.id);
        return `<div class="q-item${done ? " done" : ""}">
          <div class="cl-item t-row">
            <span class="cl-item-name"><span class="q-lv">${q.rank ? "友好度 " + esc(q.rank) : "開始"}</span> ${esc(q.name)}${cp(q.name)}</span>
            <span class="cl-item-meta"><span>依頼人 ${esc(q.issuer)} ・ ${esc(q.place)}</span>${q.alt ? '<span class="q-badge sp" title="2つのうち、選んだ一方だけを進めるクエストです">どちらか一方</span>' : ""}</span>
          </div>
          <button type="button" class="q-done" data-done="${q.id}" aria-pressed="${done}" title="完了済みにする / 戻す">済</button>
        </div>`;
      }).join("");
      return `<section class="t-card">
        <div class="t-head${all ? " all-done" : ""}">
          <b>${esc(t.name)}${all ? " ✓" : ""}</b> <span class="t-count">${cs[i].d}/${cs[i].n}</span>
          <div class="t-sub">${esc(t.group)} ・ ${esc(t.exp)}</div>
          <div class="t-sub">${esc(t.kind)} Lv${t.lv}〜 ・ ${esc(t.place)}</div>
          ${t.pre.length ? `<div class="t-sub">開始の前提: ${t.pre.map((p) => "「" + esc(p) + "」").join(" ")}</div>` : ""}
        </div>
        ${rows || '<p class="t-none">すべて完了済みです。</p>'}
      </section>`;
    }).join("");
  }

  const kf = $("kindFilter");
  kf.innerHTML = KINDS.map(([k, label]) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${k === state.kind}">${label}</button>`).join("");
  kf.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-kind]");
    if (!b) return;
    state.kind = b.dataset.kind;
    for (const o of kf.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
    save();
    render();
  });
  $("hideDone").setAttribute("aria-pressed", state.hideDone);
  $("hideDone").addEventListener("click", () => {
    state.hideDone = !state.hideDone;
    $("hideDone").setAttribute("aria-pressed", state.hideDone);
    save();
    render();
  });
  $("list").addEventListener("click", (e) => {
    const d = e.target.closest("button[data-done]");
    if (!d) return;
    const id = Number(d.dataset.done);
    state.done.has(id) ? state.done.delete(id) : state.done.add(id);
    save();
    render();
  });

  render();
})();

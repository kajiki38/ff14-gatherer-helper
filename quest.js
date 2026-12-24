(() => {
  const STORE_KEY = "ff14-gatherer-helper:quest:v1";
  const $ = (id) => document.getElementById(id);
  // 採集クラス(納品物は作らずに採る)。クラス → 先に見せる入手方法
  const GATHER = { MIN: "g", BTN: "g", FSH: "f" };
  const gatherKind = (q) => GATHER[CL_CRAFTS[q.craft].key] || null;
  // Lv61以降のクラフタークエストの納品物はクエスト専用の製作品。素材の合計と製作の順番には入れない
  const special = (q) => !gatherKind(q) && q.lv > 60 && q.items.length > 0;
  const SPECIAL_NOTE = "クエスト専用の製作品のため、素材の合計と製作の順番には入れていません";
  // 同じものを複数個納品するクラフタークエスト。NQ と HQ は別のスタックになるので、全部 NQ か全部 HQ でそろえる必要がある
  // (HQ 指定のクエストはもともと全部 HQ なので、印は HQ だけにする)
  const sameQ = (q) => !gatherKind(q) && !q.hq && q.items.some((g) => g.n > 1);
  const SAMEQ_NOTE = "NQとHQは別のスタックになるので、納品する個数ぶんを全部NQか全部HQでそろえます";
  const sameQBadge = (q) => (sameQ(q) ? `<span class="q-badge sq" title="${SAMEQ_NOTE}">品質をそろえる</span>` : "");
  const QUESTS = new Map(CL_QUESTS.map((q) => [q.id, q]));
  // 友好部族クエスト(一度きりのもの)。完了の記録だけで、素材の合計には関わらない
  const TRIBES = typeof CL_TRIBES !== "undefined" ? CL_TRIBES : [];
  const TRIBE_Q = new Set(TRIBES.flatMap((t) => t.quests.map((q) => q.id)));
  // 蒼天までに追加された部族
  const TRIBE_OLD = new Set(["新生エオルゼア", "蒼天のイシュガルド"]);

  // ---- 状態 ----
  // sel: 素材を合算するクエスト / done: 完了済み / buy: 作らずに調達する中間素材
  const state = { craft: 0, tribe: false, hideDone: false, sel: new Set(), done: new Set(), buy: new Set(), have: new Set(), made: new Set(), foldSum: false, openInv: false }; // have: もう足りている素材
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (s) {
      if (Number.isInteger(s.craft) && CL_CRAFTS[s.craft]) state.craft = s.craft;
      state.tribe = !!s.tribe && TRIBES.length > 0;
      state.hideDone = !!s.hideDone;
      const ids = (a) => (Array.isArray(a) ? a.filter((id) => QUESTS.has(id)) : []);
      state.done = new Set(Array.isArray(s.done) ? s.done.filter((id) => QUESTS.has(id) || TRIBE_Q.has(id)) : []);
      state.sel = new Set(ids(s.sel).filter((id) => QUESTS.get(id).items.length && !state.done.has(id)));
      if (Array.isArray(s.buy)) state.buy = new Set(s.buy.filter((id) => CL_ITEMS.has(id)));
      if (Array.isArray(s.have)) state.have = new Set(s.have.filter((id) => CL_ITEMS.has(id)));
      state.foldSum = !!s.foldSum;
      state.openInv = !!s.openInv;
      if (Array.isArray(s.made)) state.made = new Set(s.made.filter((k) => typeof k === "string" && /^\d+-\d+$/.test(k)));
    }
  } catch (_) { /* 保存データが壊れていたら既定値 */ }

  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        craft: state.craft, tribe: state.tribe, hideDone: state.hideDone, sel: [...state.sel], done: [...state.done], buy: [...state.buy], have: [...state.have], made: [...state.made], foldSum: state.foldSum, openInv: state.openInv,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  /** 選択中のクエスト(クラス順 → レベル順。CL_QUESTS がその順) */
  const selected = () => CL_QUESTS.filter((q) => state.sel.has(q.id));

  // 採掘・園芸・漁師クエストの納品物は、店で買えるものでも採集場所・釣り場を先に見せる
  const gatherRoots = new Map(CL_QUESTS.filter(gatherKind).flatMap((q) => q.items.map((g) => [g.id, gatherKind(q)])));
  const closed = new Set();
  const tree = CLTree({
    // レシピが複数クラスにある素材は、選んだクエストのクラスを優先する
    crafts: () => [...new Set([...selected().map((q) => q.craft), state.craft])],
    buy: state.buy, have: state.have, made: state.made, folded: () => state.foldSum, invOpen: () => state.openInv, closed,
    firstKind: (item) => gatherRoots.get(item.id) || null,
  });
  const { esc, num } = tree;

  // ---- 表示の部品 ----
  const itemsText = (q) => q.items.map((g) => `${esc(CL_ITEMS.get(g.id).name)} ×${g.n}`).join("、");
  const badges = (q) => `${q.hq ? '<span class="q-badge hq">HQ</span>' : ""}${sameQBadge(q)}${
    q.materia ? `<span class="q-badge mat">${esc(q.materia)}</span>` : ""}`;

  // マテリア指定は最後の納品物にかかる(ジャーナルの「◯◯のついた◯◯」の並び)
  const materiaTarget = (q) => CL_ITEMS.get(q.items[q.items.length - 1].id).name;

  // ---- 一覧 ----
  // クラスのタブ: 全クエストが完了済みのクラスに印を付ける
  function renderTabs() {
    for (const b of $("craftFilter").querySelectorAll("button[data-craft]")) {
      const i = Number(b.dataset.craft), k = CL_CRAFTS[i];
      const all = CL_QUESTS.filter((q) => q.craft === i);
      const done = all.length > 0 && all.every((q) => state.done.has(q.id));
      // 紅蓮で追加されたぶん(Lv60の2本目〜Lv70)は除く。Lv60の2本目はIDで見分ける
      const to60 = all.filter((q) => q.lv < 60 || (q.lv === 60 && q.id < 67900));
      const done60 = !done && to60.length > 0 && to60.every((q) => state.done.has(q.id));
      b.classList.toggle("all-done", done);
      b.classList.toggle("done-60", done60);
      b.textContent = done ? `${k.short} ✓` : done60 ? `${k.short} ✓60` : k.short;
      b.title = done ? `${k.label}(クラスクエストはすべて完了)`
        : done60 ? `${k.label}(Lv60(蒼天)までのクラスクエストは完了)` : k.label;
    }
    const b = $("craftFilter").querySelector("button[data-tribe]");
    if (!b) return;
    const done = TRIBES.every(tribeDone);
    const old = TRIBES.filter((t) => TRIBE_OLD.has(t.exp));
    const doneOld = !done && old.length > 0 && old.every(tribeDone);
    b.classList.toggle("all-done", done);
    b.classList.toggle("done-60", doneOld);
    b.textContent = done ? "友好部族 ✓" : doneOld ? "友好部族 ✓蒼天" : "友好部族";
    b.title = done ? "友好部族クエスト(すべて完了)" : doneOld ? "友好部族クエスト(蒼天までの部族は完了)" : "友好部族クエスト";
  }

  // 二者択一のクエスト(組 alt が同じもの)は、どちらか一方が済めばその組は完了
  function tribeCount(t) {
    const groups = new Map();
    let n = 0, d = 0;
    for (const q of t.quests) {
      if (q.alt) groups.set(q.alt, groups.get(q.alt) || state.done.has(q.id));
      else { n++; if (state.done.has(q.id)) d++; }
    }
    for (const v of groups.values()) { n++; if (v) d++; }
    return { n, d };
  }
  function tribeDone(t) { const c = tribeCount(t); return c.n > 0 && c.d === c.n; }

  function renderTribeList() {
    const cs = TRIBES.map(tribeCount);
    $("listCount").textContent = `完了 ${cs.reduce((a, c) => a + c.d, 0)}/${cs.reduce((a, c) => a + c.n, 0)}`;
    $("list").innerHTML = TRIBES.map((t, i) => {
      const all = cs[i].d === cs[i].n;
      const rows = t.quests.filter((q) => !(state.hideDone && state.done.has(q.id))).map((q) => {
        const done = state.done.has(q.id);
        return `<div class="q-item${done ? " done" : ""}">
          <div class="cl-item t-row">
            <span class="cl-item-name"><span class="q-lv">${q.rank ? "友好度 " + esc(q.rank) : "開始"}</span> ${esc(q.name)}</span>
            <span class="cl-item-meta"><span>依頼人 ${esc(q.issuer)} ・ ${esc(q.place)}</span>${q.alt ? '<span class="q-badge sp" title="2つのうち、選んだ一方だけを進めるクエストです">どちらか一方</span>' : ""}</span>
          </div>
          <button type="button" class="q-done" data-done="${q.id}" aria-pressed="${done}" title="完了済みにする / 戻す">済</button>
        </div>`;
      }).join("");
      return `<div class="t-head${all ? " all-done" : ""}">
        <b>${esc(t.name)}${all ? " ✓" : ""}</b> <span class="t-count">${cs[i].d}/${cs[i].n}</span>
        <div class="t-sub">${esc(t.group)} ・ ${esc(t.exp)} ・ ${esc(t.kind)} Lv${t.lv}〜 ・ ${esc(t.place)}</div>
        ${t.pre.length ? `<div class="t-sub">開始の前提: ${t.pre.map((p) => "「" + esc(p) + "」").join(" ")}</div>` : ""}
      </div>${rows}`;
    }).join("");
  }

  function renderList() {
    renderTabs();
    document.querySelector(".q-tools").hidden = state.tribe;
    $("listHint").textContent = state.tribe ? "完了の記録だけ" : "選ぶと右に素材が出ます(複数可)";
    if (state.tribe) { renderTribeList(); return; }
    const all = CL_QUESTS.filter((q) => q.craft === state.craft);
    const doneN = all.filter((q) => state.done.has(q.id)).length;
    const list = all.filter((q) => !(state.hideDone && state.done.has(q.id)));
    $("listCount").textContent = `完了 ${doneN}/${all.length}`;
    $("list").innerHTML = list.length ? list.map((q) => {
      const done = state.done.has(q.id), has = q.items.length > 0;
      return `<div class="q-item${done ? " done" : ""}">
        <button type="button" class="cl-item q-pick" data-id="${q.id}" aria-pressed="${state.sel.has(q.id)}" ${has && !done ? "" : "disabled"}>
          <span class="cl-item-name"><span class="q-lv">Lv${q.lv}</span> ${esc(q.name)}</span>
          <span class="cl-item-meta">${has ? `<span>${itemsText(q)}</span>${badges(q)}${special(q) ? '<span class="q-badge sp" title="' + SPECIAL_NOTE + '">合計の対象外</span>' : ""}` : "<span>納品なし(会話など)</span>"}</span>
        </button>
        <button type="button" class="q-done" data-done="${q.id}" aria-pressed="${done}" title="完了済みにする / 戻す">済</button>
      </div>`;
    }).join("") : '<p class="empty">このクラスのクエストはすべて完了済みです。</p>';
  }

  // ---- 詳細 ----
  function questCard(q) {
    const c = CL_CRAFTS[q.craft];
    const notes = [];
    if (q.hq) notes.push("HQ品を納品");
    if (sameQ(q)) notes.push(q.items.filter((g) => g.n > 1).map((g) => `${CL_ITEMS.get(g.id).name} ×${g.n}`).join("、") + " は全部NQか全部HQでそろえて納品");
    if (q.materia) notes.push(`${materiaTarget(q)}に${q.materia}を装着して納品`);
    return `<article class="q-card">
      <div class="q-card-head">
        <div>
          <h3><span class="q-lv">${esc(c.short)} Lv${q.lv}</span> ${esc(q.name)} ${badges(q)}</h3>
          <div class="sub">依頼人 ${esc(q.issuer)} ・ ${esc(q.place)}${notes.length ? ` ・ ${notes.map(esc).join(" ・ ")}` : ""}</div>
        </div>
        <span class="q-card-btns">
          <button type="button" class="ghost" data-act="finish" data-id="${q.id}" title="完了済みにして選択から外す">完了にする</button>
          <button type="button" class="ghost" data-act="drop" data-id="${q.id}" title="選択から外す">外す</button>
        </span>
      </div>
      ${special(q) ? `<p class="q-note sp">${itemsText(q)} ・ ${SPECIAL_NOTE}</p>`
        : `<ul class="tree root">${q.items.map((g) => tree.nodeHtml(g.id, g.n, true, q.craft)).join("")}</ul>`}
    </article>`;
  }

  function renderDetail() {
    const qs = selected();
    if (!qs.length) {
      $("detail").innerHTML = `<p class="empty cl-placeholder">左の一覧からクエストを選ぶと、納品物のレシピと素材の入手方法を表示します。
        複数選ぶと、必要な素材とクリスタルの合計が出ます。「済」を押すと完了済みとして記録します。</p>`;
      return;
    }
    // 同じ納品物が複数のクエストにあれば合算される(tree.totals 側)
    const roots = qs.filter((q) => !special(q)).flatMap((q) => q.items.map((g) => ({ id: g.id, n: g.n, craft: q.craft, hq: q.hq, sq: sameQ(q) && g.n > 1 })));
    const spN = qs.filter(special).length, total = qs.reduce((a, q) => a + q.items.reduce((b, g) => b + g.n, 0), 0);
    const mats = new Map();
    for (const q of qs) if (q.materia) mats.set(q.materia, (mats.get(q.materia) || 0) + 1);
    const classes = [...new Set(qs.map((q) => CL_CRAFTS[q.craft].short))];
    $("detail").innerHTML = `
      <div class="cl-head">
        <div>
          <h2>選択中のクエスト ${qs.length}件</h2>
          <div class="sub">${classes.map(esc).join("・")} ・ 納品物 ${num(total)}個</div>
        </div>
        <button type="button" class="ghost" data-act="clear">すべての選択を解除</button>
      </div>
      <h3 class="cl-h3">必要素材の合計 <span class="hint">選択中の${qs.length - spN}件ぶん ・ 入手方法ごと</span></h3>
      ${mats.size ? `<p class="q-note">ほかに装着用のマテリアが必要: ${[...mats].map(([m, n]) => `${esc(m)} ×${n}`).join("、")}</p>` : ""}
      ${spN ? `<p class="q-note sp">Lv61以降のクエスト ${spN}件は${SPECIAL_NOTE}</p>` : ""}
      ${roots.length ? tree.summaryHtml(roots) : ""}
      <h3 class="cl-h3">クエストごとのレシピ <span class="hint">中間素材は「作る / 調達」を切り替えられます。個数はその枝だけの数で、合計は上が正確です</span></h3>
      ${qs.map(questCard).join("")}`;
  }

  function render() {
    renderList();
    renderDetail();
  }

  // ---- 操作 ----
  // チェック(足りている素材・作成済み)はアイテムごとに持っている。クエストを選び足すと必要数が増え、
  // 完了にすると作ったものを納品して手元からなくなるので、そのクエストで使うぶんのチェックは外す
  function uncheckFor(q) {
    if (special(q) || !q.items.length) return;
    const t = tree.totals(q.items.map((g) => ({ id: g.id, n: g.n, craft: q.craft })));
    for (const x of [...t.leaves, ...t.crystals]) state.have.delete(x.item.id);
    const ids = new Set(t.crafts.map((x) => x.item.id));
    for (const k of [...state.made]) if (ids.has(Number(k.split("-")[0]))) state.made.delete(k);
  }
  const setDone = (id, done) => {
    if (done) { if (state.sel.has(id)) uncheckFor(QUESTS.get(id)); state.done.add(id); state.sel.delete(id); } else state.done.delete(id);
  };

  const cf = $("craftFilter");
  cf.innerHTML = CL_CRAFTS.map((k, i) =>
    `<button type="button" class="chip" data-craft="${i}" aria-pressed="${!state.tribe && i === state.craft}" title="${esc(k.label)}">${esc(k.short)}</button>`).join("")
    + (TRIBES.length ? `<button type="button" class="chip" data-tribe="1" aria-pressed="${state.tribe}">友好部族</button>` : "");
  cf.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-craft], button[data-tribe]");
    if (!b) return;
    state.tribe = !!b.dataset.tribe;
    if (!state.tribe) state.craft = Number(b.dataset.craft);
    for (const o of cf.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
    save();
    renderList();
  });

  $("hideDone").setAttribute("aria-pressed", state.hideDone);
  $("hideDone").addEventListener("click", () => {
    state.hideDone = !state.hideDone;
    $("hideDone").setAttribute("aria-pressed", state.hideDone);
    save();
    renderList();
  });

  $("selAll").addEventListener("click", () => {
    for (const q of CL_QUESTS) if (q.craft === state.craft && q.items.length && !state.done.has(q.id) && !state.sel.has(q.id)) { uncheckFor(q); state.sel.add(q.id); }
    save();
    render();
  });
  $("selNone").addEventListener("click", () => {
    for (const q of CL_QUESTS) if (q.craft === state.craft) state.sel.delete(q.id);
    save();
    render();
  });

  $("list").addEventListener("click", (e) => {
    const d = e.target.closest("button[data-done]");
    if (d) {
      const id = Number(d.dataset.done);
      setDone(id, !state.done.has(id));
      save();
      render();
      return;
    }
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const id = Number(b.dataset.id), q = QUESTS.get(id);
    if (!q || !q.items.length || state.done.has(id)) return;
    if (state.sel.has(id)) state.sel.delete(id); else { uncheckFor(q); state.sel.add(id); }
    save();
    render();
  });

  $("detail").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const act = b.dataset.act, id = Number(b.dataset.id);
    if (act === "have-clear") { state.have.clear(); save(); renderDetail(); return; }
    if (act === "made-clear") { state.made.clear(); save(); renderDetail(); return; }
    if (act === "buy") {
      e.preventDefault(); // summary の中にあるので、開閉はさせない
      b.dataset.v === "1" ? state.buy.add(id) : state.buy.delete(id);
      save();
      renderDetail();
      return;
    }
    if (act === "finish") setDone(id, true);
    else if (act === "drop") state.sel.delete(id);
    else if (act === "clear") state.sel.clear();
    else return;
    save();
    render();
  });

  $("detail").addEventListener("change", (e) => {
    if (e.target.dataset && e.target.dataset.made) {
      e.target.checked ? state.made.add(e.target.dataset.made) : state.made.delete(e.target.dataset.made);
      save();
      renderDetail();
      return;
    }
    if (e.target.dataset && e.target.dataset.have) {
      const id = Number(e.target.dataset.have);
      e.target.checked ? state.have.add(id) : state.have.delete(id);
      save();
      renderDetail();
      return;
    }
  });

  // toggle はバブリングしないのでキャプチャで拾う
  $("detail").addEventListener("toggle", (e) => {
    const d = e.target;
    if (d.dataset && d.dataset.fold === "inv") { state.openInv = d.open; save(); return; }
    if (d.dataset && d.dataset.fold === "sum") { state.foldSum = !d.open; save(); return; }
    if (!d.dataset || !d.dataset.id) return;
    d.open ? closed.delete(Number(d.dataset.id)) : closed.add(Number(d.dataset.id));
  }, true);

  // フィルタ欄は折り返すと高さが変わる。一覧を貼り付ける位置をそれに合わせる
  const filters = document.querySelector(".filters");
  const fitSticky = () => document.documentElement.style.setProperty("--filters-h", `${filters.offsetHeight}px`);
  window.addEventListener("resize", fitSticky);

  fitSticky();
  render();
})();

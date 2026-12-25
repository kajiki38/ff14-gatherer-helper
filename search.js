(() => {
  const STORE_KEY = "ff14-gatherer-helper:search:v1";
  const MAX_QTY = 999, MAX_HITS = 60, MAX_USED = 40;
  const $ = (id) => document.getElementById(id);

  // ---- 状態 ----
  // q: 検索語 / selected: 選んだアイテム / craft: 作るクラス(レシピが複数クラスにあるとき) / buy: 作らずに調達する中間素材
  // view: 右側に出すもの("item" = 選んだアイテム / "list" = 作りたいものリスト)
  const state = { view: "item", q: "", selected: null, craft: null, qty: 1, buy: new Set(), have: new Set(), made: new Set(), foldSum: false, openInv: false };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (s) {
      if (s.view === "list") state.view = "list";
      if (typeof s.q === "string") state.q = s.q.slice(0, 40);
      if (CL_ITEMS.has(s.selected)) state.selected = s.selected;
      if (Number.isInteger(s.craft) && CL_CRAFTS[s.craft]) state.craft = s.craft;
      if (Number.isInteger(s.qty) && s.qty >= 1 && s.qty <= MAX_QTY) state.qty = s.qty;
      if (Array.isArray(s.buy)) state.buy = new Set(s.buy.filter((id) => CL_ITEMS.has(id)));
      if (Array.isArray(s.have)) state.have = new Set(s.have.filter((id) => CL_ITEMS.has(id)));
      if (Array.isArray(s.made)) state.made = new Set(s.made.filter((k) => typeof k === "string" && /^\d+-\d+$/.test(k)));
      state.foldSum = !!s.foldSum;
      state.openInv = !!s.openInv;
    }
  } catch (_) { /* 保存データが壊れていたら既定値 */ }
  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        view: state.view, q: state.q, selected: state.selected, craft: state.craft, qty: state.qty,
        buy: [...state.buy], have: [...state.have], made: [...state.made], foldSum: state.foldSum, openInv: state.openInv,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  // ---- 作りたいものリスト ----
  // チェック(have / made)や「作る / 調達」は、1つのアイテムを見る画面とは別に持つ(互いに影響させない)
  const LIST_KEY = "ff14-gatherer-helper:list:v1", MAX_ENTRIES = 100;
  const craftsOf = (it) => [...new Set(it.recipes.map((r) => r.craft))];
  const L = { items: [], buy: new Set(), have: new Set(), made: new Set(), foldSum: false, openInv: false };
  try {
    const s = JSON.parse(localStorage.getItem(LIST_KEY) || "null");
    if (s) {
      const seen = new Set();
      for (const e of Array.isArray(s.items) ? s.items : []) {
        const it = e && CL_ITEMS.get(e.id);
        if (!it || !it.recipes.length || seen.has(it.id) || L.items.length >= MAX_ENTRIES) continue;
        seen.add(it.id);
        const cs = craftsOf(it);
        L.items.push({ id: it.id, craft: cs.includes(e.craft) ? e.craft : cs[0], n: Number.isInteger(e.n) && e.n >= 1 && e.n <= MAX_QTY ? e.n : 1 });
      }
      if (Array.isArray(s.buy)) L.buy = new Set(s.buy.filter((id) => CL_ITEMS.has(id)));
      if (Array.isArray(s.have)) L.have = new Set(s.have.filter((id) => CL_ITEMS.has(id)));
      if (Array.isArray(s.made)) L.made = new Set(s.made.filter((k) => typeof k === "string" && /^\d+-\d+$/.test(k)));
      L.foldSum = !!s.foldSum;
      L.openInv = !!s.openInv;
    }
  } catch (_) { /* 保存データが壊れていたら空のリスト */ }
  const saveL = () => {
    try {
      localStorage.setItem(LIST_KEY, JSON.stringify({
        items: L.items, buy: [...L.buy], have: [...L.have], made: [...L.made], foldSum: L.foldSum, openInv: L.openInv,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };
  const closedL = new Set();
  const ltree = CLTree({
    // レシピが複数クラスにある中間素材は、リストで使っているクラスを優先する
    crafts: () => [...new Set(L.items.map((e) => e.craft))],
    buy: L.buy, have: L.have, made: L.made, folded: () => L.foldSum, invOpen: () => L.openInv, closed: closedL,
  });
  // 必要数が増えるとき(追加・個数を増やす)は、そのアイテムで使う素材と工程のチェックを外す
  // ほかのページ(wish.js)から足されたぶんは added に入っている。ここで同じようにチェックを外す
  function takeAdded() {
    let ids = [];
    try { const s = JSON.parse(localStorage.getItem(LIST_KEY) || "null"); if (s && Array.isArray(s.added)) ids = s.added; } catch (_) { ids = []; }
    if (!ids.length) return;
    for (const id of ids) { const e = L.items.find((x) => x.id === id); if (e) uncheckL(e); }
    saveL();
  }
  function uncheckL(e) {
    const t = ltree.totals([{ id: e.id, n: 1, craft: e.craft }]);
    for (const x of t.leaves) L.have.delete(x.item.id);
    const ids = new Set(t.crafts.map((x) => x.item.id));
    for (const k of [...L.made]) if (ids.has(Number(k.split("-")[0]))) L.made.delete(k);
  }
  /** リストに足す。すでにあれば個数を足す。入らなかったら false */
  function addToList(id, craft, n) {
    let e = L.items.find((x) => x.id === id);
    if (e) e.n = Math.min(MAX_QTY, e.n + n);
    else {
      if (L.items.length >= MAX_ENTRIES) return false;
      e = { id, craft, n: Math.min(MAX_QTY, n) };
      L.items.push(e);
    }
    uncheckL(e);
    saveL();
    return true;
  }

  const closed = new Set();
  const tree = CLTree({
    crafts: () => (state.craft == null ? [] : [state.craft]),
    buy: state.buy, have: state.have, made: state.made, folded: () => state.foldSum, invOpen: () => state.openInv, closed,
  });
  const { esc, num } = tree;

  // ---- 検索 ----
  // ひらがな・カタカナ、全角・半角、大文字・小文字の違いは無視する
  const norm = (s) => s.normalize("NFKC").toLowerCase().replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/[\s・･=＝]/g, "");
  const INDEX = [...CL_ITEMS.values()].filter((it) => !it.crystal).map((it) => ({ it, key: norm(it.name) }));
  function search(q) {
    const words = q.split(/[\s　]+/).map(norm).filter(Boolean);
    if (!words.length) return { hits: [], total: 0 };
    const hits = [];
    for (const e of INDEX) {
      if (!words.every((w) => e.key.includes(w))) continue;
      // 完全一致 → 前方一致 → 部分一致。同じなら短い名前、作れるものを先に
      const w = words[0], rank = e.key === w ? 0 : e.key.startsWith(w) ? 1 : 2;
      hits.push({ it: e.it, rank, len: e.key.length });
    }
    hits.sort((a, b) => a.rank - b.rank || a.len - b.len || !a.it.recipes.length - !b.it.recipes.length || a.it.id - b.it.id);
    return { hits: hits.slice(0, MAX_HITS).map((h) => h.it), total: hits.length };
  }

  // この素材を使うレシピ(逆引き)。最初に必要になったときに作る
  let usedIn = null;
  function usedBy(id) {
    if (!usedIn) {
      usedIn = new Map();
      for (const it of CL_ITEMS.values()) for (const r of it.recipes) for (const g of r.ings) {
        if (!usedIn.has(g.id)) usedIn.set(g.id, new Set());
        usedIn.get(g.id).add(it.id);
      }
    }
    return [...(usedIn.get(id) || [])].map((x) => CL_ITEMS.get(x));
  }

  const metaText = (it) => {
    if (!it.recipes.length) return "素材";
    const cs = craftsOf(it), r = it.recipes[0];
    return `${cs.length >= 8 ? "全クラス" : cs.map((c) => CL_CRAFTS[c].short).join("・")} Lv${r.lv}${"★".repeat(r.stars)}`;
  };

  // ---- 描画 ----
  function renderList() {
    const { hits, total } = search(state.q);
    $("listCount").textContent = state.q.trim() ? (total > hits.length ? `${total}件中 ${hits.length}件を表示` : `${total}件`) : "";
    $("list").innerHTML = hits.length ? hits.map((it) =>
      `<button type="button" class="cl-item" data-id="${it.id}" aria-pressed="${state.view === "item" && it.id === state.selected}">
        <span class="cl-item-name">${esc(it.name)}</span>
        <span class="cl-item-meta"><span>${esc(metaText(it))}</span></span>
      </button>`).join("")
      : `<p class="empty">${state.q.trim() ? "見つかりませんでした。名前の一部だけで試してください(ひらがな・カタカナはどちらでも可)。" : "上の欄にアイテム名の一部を入れてください。例: インゴット、原木、ポーション"}</p>`;
  }

  const qtyHtml = (n, attrs, label) => `<span class="qty">
      <button type="button" class="ghost" data-act="${attrs.act}" data-id="${attrs.id}" data-d="-1" aria-label="1つ減らす">−</button>
      <input type="number" class="wl-n" data-eq="${attrs.id}" min="1" max="${MAX_QTY}" value="${n}" inputmode="numeric" aria-label="${esc(label)}の個数">
      <button type="button" class="ghost" data-act="${attrs.act}" data-id="${attrs.id}" data-d="1" aria-label="1つ増やす">＋</button>
    </span>`;

  function renderWish() {
    $("listBtn").setAttribute("aria-pressed", state.view === "list");
    $("listBtn").textContent = `作りたいものリスト(${L.items.length})`;
    if (!L.items.length) {
      $("detail").innerHTML = `<div class="cl-head"><div><h2>作りたいものリスト</h2></div></div>
        <p class="empty cl-placeholder">まだ何も入っていません。左で検索してアイテムを選び、「リストに追加」を押してください。
        入れたものすべてに必要な素材の合計と、製作の順番をここに表示します。</p>`;
      return;
    }
    const roots = L.items.map((e) => ({ id: e.id, n: e.n, craft: e.craft }));
    const rows = L.items.map((e) => {
      const it = CL_ITEMS.get(e.id), cs = craftsOf(it), r = it.recipes.find((x) => x.craft === e.craft);
      return `<div class="wl-row">
        <div class="wl-main">
          <button type="button" class="wl-name" data-act="l-open" data-id="${e.id}" title="このアイテムを開く">${esc(it.name)}</button>${typeof cpBtn === "function" ? cpBtn(it.name) : ""}
          <span class="sub">${esc(CL_CRAFTS[e.craft].short)} Lv${r.lv}${"★".repeat(r.stars)}${r.yield > 1 ? ` ・ 1回${r.yield}個` : ""}</span>
        </div>
        ${cs.length > 1 ? `<div class="chips">${cs.map((c) =>
          `<button type="button" class="chip" data-act="l-craft" data-id="${e.id}" data-craft="${c}" aria-pressed="${c === e.craft}" title="${esc(CL_CRAFTS[c].label)}">${esc(CL_CRAFTS[c].short)}</button>`).join("")}</div>` : ""}
        ${qtyHtml(e.n, { act: "l-qty", id: e.id }, it.name)}
        <button type="button" class="ghost wl-del" data-act="l-del" data-id="${e.id}" title="リストから外す">外す</button>
      </div>`;
    }).join("");
    $("detail").innerHTML = `
      <div class="cl-head">
        <div>
          <h2>作りたいものリスト ${L.items.length}件</h2>
          <div class="sub">合計 ${num(L.items.reduce((a, e) => a + e.n, 0))}個 ・ 名前を押すとそのアイテムを開きます</div>
        </div>
        <button type="button" class="ghost" data-act="l-clear">リストを空にする</button>
      </div>
      <div class="wl">${rows}</div>
      <h3 class="cl-h3">必要素材の合計 <span class="hint">リストの${L.items.length}件ぶん ・ 入手方法ごと</span></h3>
      ${ltree.summaryHtml(roots)}
      <h3 class="cl-h3">アイテムごとのレシピ <span class="hint">中間素材は「作る / 調達」を切り替えられます。個数はその枝だけの数で、合計は上が正確です</span></h3>
      ${L.items.map((e) => `<article class="q-card"><ul class="tree root">${ltree.nodeHtml(e.id, e.n, true, e.craft)}</ul></article>`).join("")}`;
  }

  function renderDetail() {
    if (state.view === "list") { renderWish(); return; }
    $("listBtn").setAttribute("aria-pressed", "false");
    $("listBtn").textContent = `作りたいものリスト(${L.items.length})`;
    const item = CL_ITEMS.get(state.selected);
    if (!item) {
      $("detail").innerHTML = `<p class="empty cl-placeholder">アイテム名で検索して左の一覧から選ぶと、レシピと素材の入手方法をさかのぼって表示します。
        製作できるアイテム ${num(INDEX.filter((e) => e.it.recipes.length).length)}種と、その素材が対象です。</p>`;
      return;
    }
    const cs = craftsOf(item);
    const craft = cs.includes(state.craft) ? state.craft : cs.length ? cs[0] : null;
    const r = item.recipes.find((x) => x.craft === craft);
    const used = usedBy(item.id).sort((a, b) => a.name.localeCompare(b.name, "ja"));
    const classPick = cs.length > 1
      ? `<div class="s-class"><span class="filter-label">作るクラス</span><div class="chips">${cs.map((c) =>
        `<button type="button" class="chip" data-act="craft" data-craft="${c}" aria-pressed="${c === craft}" title="${esc(CL_CRAFTS[c].label)}">${esc(CL_CRAFTS[c].short)}</button>`).join("")}</div></div>` : "";
    const roots = [{ id: item.id, n: state.qty, craft }];
    $("detail").innerHTML = `
      <div class="cl-head">
        <div>
          <h2>${esc(item.name)}${typeof cpBtn === "function" ? cpBtn(item.name) : ""}</h2>
          <div class="sub">${r ? `${esc(CL_CRAFTS[craft].label)} ・ レシピ Lv${r.lv}${"★".repeat(r.stars)}${r.yield > 1 ? ` ・ 1回の製作で${r.yield}個` : ""}` : "製作レシピのない素材"}</div>
        </div>
        <div class="qty">
          <label for="qty" class="filter-label">${r ? "作る数" : "必要な数"}</label>
          <button type="button" class="ghost" data-act="qty" data-d="-1" aria-label="1つ減らす">−</button>
          <input type="number" id="qty" min="1" max="${MAX_QTY}" value="${state.qty}" inputmode="numeric">
          <button type="button" class="ghost" data-act="qty" data-d="1" aria-label="1つ増やす">＋</button>
        </div>
      </div>
      ${classPick}
      ${r ? `<div class="wl-add"><button type="button" data-act="l-add">リストに追加</button> <span class="sub">${(() => { const e = L.items.find((x) => x.id === item.id); return e ? `作りたいものリストに ×${num(e.n)} 入っています` : "作りたいものリストに、いまの個数で入れます"; })()}</span></div>` : ""}
      <h3 class="cl-h3">${r ? "レシピツリー" : "入手方法"} <span class="hint">${r ? "中間素材は「作る / 調達」を切り替えられます。同じ素材が複数の枝に出るときの合計は下のまとめが正確です" : ""}</span></h3>
      <ul class="tree root">${tree.nodeHtml(item.id, state.qty, true, craft)}</ul>
      ${r ? `<h3 class="cl-h3">必要素材まとめ <span class="hint">${state.qty}個ぶん ・ 入手方法ごと</span></h3>
      ${tree.summaryHtml(roots)}` : ""}
      ${used.length ? `<h3 class="cl-h3">この素材を使うレシピ <span class="hint">${used.length}種${used.length > MAX_USED ? ` ・ ${MAX_USED}種まで表示` : ""} ・ 押すとそのアイテムへ移ります</span></h3>
      <div class="s-used">${used.slice(0, MAX_USED).map((u) => `<button type="button" class="chip" data-act="go" data-id="${u.id}">${esc(u.name)}</button>`).join("")}</div>` : ""}`;
  }

  function render() {
    renderList();
    renderDetail();
  }

  // ---- 操作 ----
  const input = $("q");
  input.value = state.q;
  let timer = 0;
  input.addEventListener("input", () => {
    state.q = input.value.slice(0, 40);
    clearTimeout(timer);
    timer = setTimeout(() => { save(); renderList(); }, 120);
  });
  $("listBtn").addEventListener("click", () => {
    state.view = state.view === "list" ? "item" : "list";
    save();
    render();
    if (state.view === "list" && window.matchMedia && window.matchMedia("(max-width: 900px)").matches) {
      $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  $("qClear").addEventListener("click", () => { input.value = ""; state.q = ""; save(); renderList(); input.focus(); });

  function select(id) {
    if (!CL_ITEMS.has(id)) return;
    state.view = "item";
    state.selected = id;
    state.qty = 1;
    closed.clear();
    save();
    render();
  }
  $("list").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    select(Number(b.dataset.id));
    // 1カラム表示のときは詳細が一覧の下に来るので、そこまで送る
    if (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) {
      $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  const setQty = (v) => {
    const n = Math.max(1, Math.min(MAX_QTY, Math.round(Number(v)) || 1));
    if (n === state.qty) return false;
    state.qty = n;
    save();
    return true;
  };

  /** リストの個数を変える。増えたときは、そのアイテムぶんのチェックを外す */
  function setListQty(id, v) {
    const en = L.items.find((x) => x.id === id);
    if (!en) return false;
    const n = Math.max(1, Math.min(MAX_QTY, Math.round(Number(v)) || 1));
    if (n === en.n) return false;
    if (n > en.n) uncheckL(en);
    en.n = n;
    saveL();
    return true;
  }

  $("detail").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    // チェックと「作る / 調達」は、見ている画面のもの(アイテム / リスト)を書き換える
    const inList = state.view === "list", V = inList ? L : state, saveV = inList ? saveL : save;
    if (act === "have-clear") { V.have.clear(); saveV(); renderDetail(); return; }
    if (act === "made-clear") { V.made.clear(); saveV(); renderDetail(); return; }
    if (act === "buy") {
      e.preventDefault(); // summary の中にあるので、開閉はさせない
      const id = Number(b.dataset.id);
      b.dataset.v === "1" ? V.buy.add(id) : V.buy.delete(id);
      saveV();
      renderDetail();
    } else if (act === "l-add") {
      const item = CL_ITEMS.get(state.selected), cs = item ? craftsOf(item) : [];
      if (!cs.length) return;
      if (!addToList(item.id, cs.includes(state.craft) ? state.craft : cs[0], state.qty)) { alert(`リストに入れられるのは${MAX_ENTRIES}件までです。`); return; }
      renderDetail();
    } else if (act === "l-clear") {
      if (!confirm("作りたいものリストを空にします。リストのチェックも消えます。よろしいですか?")) return;
      L.items.length = 0; L.have.clear(); L.made.clear(); closedL.clear();
      saveL();
      renderDetail();
    } else if (act === "l-del") {
      const i = L.items.findIndex((x) => x.id === Number(b.dataset.id));
      if (i >= 0) L.items.splice(i, 1);
      saveL();
      renderDetail();
    } else if (act === "l-qty") {
      if (setListQty(Number(b.dataset.id), (L.items.find((x) => x.id === Number(b.dataset.id)) || {}).n + Number(b.dataset.d))) renderDetail();
    } else if (act === "l-craft") {
      const en = L.items.find((x) => x.id === Number(b.dataset.id)), c = Number(b.dataset.craft);
      if (!en || en.craft === c || !craftsOf(CL_ITEMS.get(en.id)).includes(c)) return;
      en.craft = c;
      uncheckL(en); // レシピが変わるので、素材と工程のチェックは付け直してもらう
      saveL();
      renderDetail();
    } else if (act === "l-open") {
      const en = L.items.find((x) => x.id === Number(b.dataset.id));
      select(Number(b.dataset.id));
      if (en) { state.craft = en.craft; save(); renderDetail(); }
    } else if (act === "qty") {
      if (setQty(state.qty + Number(b.dataset.d))) renderDetail();
    } else if (act === "craft") {
      state.craft = Number(b.dataset.craft);
      save();
      renderDetail();
    } else if (act === "go") {
      select(Number(b.dataset.id));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
  $("detail").addEventListener("change", (e) => {
    const inList = state.view === "list", V = inList ? L : state, saveV = inList ? saveL : save;
    if (e.target.dataset && e.target.dataset.made) {
      e.target.checked ? V.made.add(e.target.dataset.made) : V.made.delete(e.target.dataset.made);
      saveV();
      renderDetail();
      return;
    }
    if (e.target.dataset && e.target.dataset.have) {
      const id = Number(e.target.dataset.have);
      e.target.checked ? V.have.add(id) : V.have.delete(id);
      saveV();
      renderDetail();
      return;
    }
    if (e.target.dataset && e.target.dataset.eq) {
      setListQty(Number(e.target.dataset.eq), e.target.value);
      renderDetail();
      return;
    }
    if (e.target.id !== "qty") return;
    setQty(e.target.value);
    renderDetail();
  });

  // toggle はバブリングしないのでキャプチャで拾う
  $("detail").addEventListener("toggle", (e) => {
    const d = e.target;
    const inList = state.view === "list", V = inList ? L : state, saveV = inList ? saveL : save, cl = inList ? closedL : closed;
    if (d.dataset && d.dataset.fold === "inv") { V.openInv = d.open; saveV(); return; }
    if (d.dataset && d.dataset.fold === "sum") { V.foldSum = !d.open; saveV(); return; }
    if (!d.dataset || !d.dataset.id) return;
    d.open ? cl.delete(Number(d.dataset.id)) : cl.add(Number(d.dataset.id));
  }, true);

  // 検索欄は折り返すと高さが変わる。一覧を貼り付ける位置をそれに合わせる
  const filters = document.querySelector(".filters");
  const fitSticky = () => document.documentElement.style.setProperty("--filters-h", `${filters.offsetHeight}px`);
  window.addEventListener("resize", fitSticky);

  takeAdded();
  // ほかのページの「リストを見る」から来たときは、リストの画面で開く
  if (location.hash === "#list") { state.view = "list"; save(); }
  fitSticky();
  render();
})();

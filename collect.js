(() => {
  const STORE_KEY = "ff14-gatherer-helper:collect:v1";
  const MAX_QTY = 99;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (n) => n.toLocaleString("ja-JP");

  const bandOf = (c) => Math.max(60, Math.ceil(c.lvMax / 10) * 10); // Lv60-62 -> 70 (Lv61-70帯), Lv50 -> 60
  const BANDS = [...new Set(CL_COLLECTABLES.map(bandOf))].sort((a, b) => b - a);
  const bandLabel = (b) => (b === 60 ? "Lv50-60" : `Lv${b - 9}-${b}`);

  // ---- 状態 ----
  // buy: 製作できるが「作らずに調達する」と決めた中間素材の id
  const state = { craft: 0, band: BANDS[0], easySort: false, selected: null, qty: 1, buy: new Set(), have: new Set(), made: new Set(), foldSum: false, openInv: false }; // have: もう足りている素材
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (s) {
      if (Number.isInteger(s.craft) && CL_CRAFTS[s.craft]) state.craft = s.craft;
      // レベル帯は1つだけ選ぶ。以前は複数選べたので、その保存データからはいちばん上の帯を引き継ぐ
      if (BANDS.includes(s.band)) state.band = s.band;
      else if (Array.isArray(s.bands)) { const old = BANDS.find((b) => s.bands.includes(b)); if (old) state.band = old; }
      state.easySort = !!s.easySort;
      if (CL_COLLECTABLES.some((c) => c.id === s.selected)) state.selected = s.selected;
      if (Number.isInteger(s.qty) && s.qty >= 1 && s.qty <= MAX_QTY) state.qty = s.qty;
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
        craft: state.craft, band: state.band, easySort: state.easySort, selected: state.selected, qty: state.qty, buy: [...state.buy], have: [...state.have], made: [...state.made], foldSum: state.foldSum, openInv: state.openInv,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  // ツリーの描画と集計は tree.js(クラスクエストのページと共用)
  // 利用者が閉じた枝。作る数を変えるたびに描き直すので、覚えておかないと全部開き直ってしまう
  const closed = new Set();
  const tree = CLTree({ crafts: () => [state.craft], buy: state.buy, have: state.have, made: state.made, folded: () => state.foldSum, invOpen: () => state.openInv, closed });
  const nodeHtml = tree.nodeHtml;
  const summaryHtml = (rootId) => tree.summaryHtml([{ id: rootId, n: state.qty }]);

  // ---- 描画 ----
  const scripHtml = (c) => `<span class="scrip ${c.scrip}">${CL_SCRIPS[c.scrip].label} ${c.amounts.join("/")}</span>`;
  const lvText = (c) => (c.lvMin === c.lvMax ? `Lv${c.lvMin}` : `Lv${c.lvMin}-${c.lvMax}`);
  const shown = () => CL_COLLECTABLES.filter((c) => c.craft === state.craft && bandOf(c) === state.band);

  // ---- 作りやすさ ----
  // 1個作るのに要る素材(中間素材はすべて自分で作る前提)を、手間のかかる入手方法ごとに数える。
  // 店で買えるものと、いつでも採れる採集場所があるものは数えない
  let easeCraft = 0;
  const plain = CLTree({ crafts: () => [easeCraft], buy: new Set(), have: new Set(), made: new Set(), closed: new Set() });
  const easeCache = new Map();
  function ease(c) {
    if (easeCache.has(c.id)) return easeCache.get(c.id);
    easeCraft = c.craft;
    const t = plain.totals([{ id: c.id, n: 1, craft: c.craft }]);
    const e = { timed: [], mob: [], fish: [], other: [], mats: t.leaves.length, steps: t.crafts.length };
    for (const { item } of t.leaves) {
      const s = item.src || {};
      if (s.v) continue;
      if (s.g) { if (s.g.slice(1).every((id) => CL_NODES.get(id).timed)) e.timed.push(item.name); continue; }
      if (s.t) continue;
      if (s.f) e.fish.push(item.name);
      else if (s.d) e.mob.push(item.name);
      else e.other.push(item.name);
    }
    e.hard = e.timed.length + e.mob.length + e.fish.length + e.other.length;
    easeCache.set(c.id, e);
    return e;
  }
  const EASE_KINDS = [["timed", "時限"], ["mob", "敵"], ["fish", "釣り"], ["other", "その他"]];
  const easeHtml = (c) => {
    const e = ease(c);
    const hard = EASE_KINDS.filter(([k]) => e[k].length).map(([k, label]) =>
      `<span class="q-badge hard" title="${esc(e[k].join("、"))}">${label} ${e[k].length}</span>`).join("");
    return `${hard || '<span class="q-badge easy" title="時限の採集・敵のドロップ・釣りなどでしか手に入らない素材がありません">作りやすい</span>'}<span>素材${e.mats}種 ・ ${e.steps}工程</span>`;
  };

  function renderList() {
    const list = shown().sort((a, b) => b.lvMin - a.lvMin);
    if (state.easySort) list.sort((a, b) => { const x = ease(a), y = ease(b); return x.hard - y.hard || x.steps - y.steps || x.mats - y.mats || b.lvMin - a.lvMin; });
    $("listCount").textContent = list.length ? `${list.length}件` : "";
    $("list").innerHTML = list.length ? list.map((c) =>
      `<button type="button" class="cl-item" data-id="${c.id}" aria-pressed="${c.id === state.selected}">
        <span class="cl-item-name">${esc(c.name)}</span>
        <span class="cl-item-meta"><span>${lvText(c)}</span>${scripHtml(c)}</span>
        <span class="cl-item-meta ease">${easeHtml(c)}</span>
      </button>`).join("")
      : '<p class="empty">このクラス・レベル帯の収集品はありません。</p>';
  }

  function renderDetail() {
    const c = CL_COLLECTABLES.find((x) => x.id === state.selected);
    if (!c) {
      $("detail").innerHTML = '<p class="empty cl-placeholder">左の一覧から収集品を選ぶと、レシピと素材の入手方法をさかのぼって表示します。</p>';
      return;
    }
    const item = CL_ITEMS.get(c.id), r = item.recipes[0];
    const tiers = ["低", "中", "高"].map((label, j) =>
      `<div class="tier t${j}"><small>収集価値(${label})</small><b>${c.coll[j]}〜</b><span class="scrip ${c.scrip}">${c.amounts[j]}枚</span></div>`).join("");
    $("detail").innerHTML = `
      <div class="cl-head">
        <div>
          <h2>${esc(c.name)}${typeof cpBtn === "function" ? cpBtn(c.name) : ""}</h2>
          <div class="sub">${esc(CL_CRAFTS[c.craft].label)} ・ 納品 ${lvText(c)} ・ レシピ Lv${r.lv}${"★".repeat(r.stars)} ・ ${CL_SCRIPS[c.scrip].label}</div>
        </div>
        <div class="qty">
          <label for="qty" class="filter-label">作る数</label>
          <button type="button" class="ghost" data-act="qty" data-d="-1" aria-label="1つ減らす">−</button>
          <input type="number" id="qty" min="1" max="${MAX_QTY}" value="${state.qty}" inputmode="numeric">
          <button type="button" class="ghost" data-act="qty" data-d="1" aria-label="1つ増やす">＋</button>
        </div>
      </div>
      ${typeof wishBtn === "function" ? `<div class="wl-add">${wishBtn([[c.id, c.craft, state.qty]], "qty")} <span class="sub">作りたいものリスト(アイテム検索)に、いまの個数で入れます</span></div>` : ""}
      <div class="tiers">${tiers}
        <div class="tier total"><small>${state.qty}個を最高評価で納品</small><b class="scrip ${c.scrip}">${num(c.amounts[2] * state.qty)}枚</b></div>
      </div>
      <h3 class="cl-h3">レシピツリー <span class="hint">中間素材は「作る / 調達」を切り替えられます。同じ素材が複数の枝に出るときの合計は下のまとめが正確です</span></h3>
      <ul class="tree root">${nodeHtml(c.id, state.qty, true)}</ul>
      <h3 class="cl-h3">必要素材まとめ <span class="hint">${state.qty}個ぶん ・ 入手方法ごと</span></h3>
      ${summaryHtml(c.id)}`;
  }

  function render() {
    renderList();
    renderDetail();
  }

  // ---- 操作 ----
  function initFilters() {
    const cf = $("craftFilter");
    cf.innerHTML = CL_CRAFTS.map((k, i) =>
      `<button type="button" class="chip" data-craft="${i}" aria-pressed="${i === state.craft}" title="${esc(k.label)}">${esc(k.short)}</button>`).join("");
    cf.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-craft]");
      if (!b) return;
      state.craft = Number(b.dataset.craft);
      for (const o of cf.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
      // クラスを変えたら、同じレベルの収集品があればそちらへ移る
      const cur = CL_COLLECTABLES.find((x) => x.id === state.selected);
      const same = cur && CL_COLLECTABLES.find((x) => x.craft === state.craft && x.lvMin === cur.lvMin && x.lvMax === cur.lvMax);
      state.selected = same ? same.id : null;
      save();
      render();
    });

    const bf = $("bandFilter");
    bf.innerHTML = BANDS.map((b) =>
      `<button type="button" class="chip" data-band="${b}" aria-pressed="${b === state.band}">${bandLabel(b)}</button>`).join("");
    bf.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-band]");
      if (!b) return;
      state.band = Number(b.dataset.band);
      for (const o of bf.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
      save();
      renderList();
    });

    const es = $("easySort");
    es.setAttribute("aria-pressed", state.easySort);
    es.addEventListener("click", () => {
      state.easySort = !state.easySort;
      es.setAttribute("aria-pressed", state.easySort);
      save();
      renderList();
    });
  }

  $("list").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    state.selected = Number(b.dataset.id);
    save();
    render();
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

  $("detail").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    if (b.dataset.act === "have-clear") { state.have.clear(); save(); renderDetail(); return; }
    if (b.dataset.act === "made-clear") { state.made.clear(); save(); renderDetail(); return; }
    if (b.dataset.act === "buy") {
      e.preventDefault(); // summary の中にあるので、開閉はさせない
      const id = Number(b.dataset.id);
      b.dataset.v === "1" ? state.buy.add(id) : state.buy.delete(id);
      save();
      renderDetail();
    } else if (b.dataset.act === "qty") {
      if (setQty(state.qty + Number(b.dataset.d))) renderDetail();
    }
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
    if (e.target.id !== "qty") return;
    setQty(e.target.value);
    renderDetail();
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

  initFilters();
  fitSticky();
  render();
})();

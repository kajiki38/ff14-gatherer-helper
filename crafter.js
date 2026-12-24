(() => {
  // 満足度ランクと今週の納品回数はギャザラーの納品と共通なので、custom.js と同じキーを読み書きする。
  // custom.js は自分の知っている項目だけで丸ごと書き直すため、このページ専用の状態は別キーに置く。
  const SHARED_KEY = "ff14-gatherer-helper:custom:v1";
  const STORE_KEY = "ff14-gatherer-helper:crafter:v1";
  const $ = (id) => document.getElementById(id);
  const cp = (s) => (typeof cpBtn === "function" ? cpBtn(s) : ""); // コピーボタン(copy.js)
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const gil = (n) => n.toLocaleString("ja-JP");
  const readJson = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; }
  };

  // ---- 状態 ----
  // ranks / counts : custom.js と共有(依頼人ごとの満足度ランク、今週の納品回数)
  // picks          : ランク5の今週の依頼品(クラフター側)。ギャザラー側の選択とは別に持つ
  const state = {
    craft: CR_CRAFTS[0].key, hideDone: false, hideLocked: false,
    ranks: {}, week: weekIndex(Date.now()), counts: {}, picks: {},
  };

  function loadShared() {
    const s = readJson(SHARED_KEY);
    state.counts = {};
    for (const c of CD_CLIENTS) {
      const r = s && s.ranks && s.ranks[c.id];
      state.ranks[c.id] = Number.isInteger(r) && r >= 0 && r <= CD_MAX_RANK ? r : CD_MAX_RANK;
      if (!s || s.week !== state.week) continue; // 先週の記録は引き継がない
      const n = s.counts && s.counts[c.id];
      if (Number.isInteger(n) && n > 0 && n <= CD_PER_CLIENT) state.counts[c.id] = n;
    }
  }

  function loadOwn() {
    const s = readJson(STORE_KEY);
    if (!s) return;
    if (CR_CRAFTS.some((k) => k.key === s.craft)) state.craft = s.craft;
    state.hideDone = !!s.hideDone;
    state.hideLocked = !!s.hideLocked;
    if (s.week !== state.week) return;
    for (const c of CR_CLIENTS) {
      const p = s.picks && s.picks[c.id];
      if (Number.isInteger(p) && p >= 0 && p < c.items.length) state.picks[c.id] = p;
    }
  }

  /** 共有キーは読んでから ranks / counts / week だけ差し替える(ギャザラー側の設定を消さない) */
  function saveShared() {
    try {
      const s = readJson(SHARED_KEY) || {};
      if (s.week !== state.week) delete s.picks; // 先週のギャザラー側の選択は無効
      s.ranks = state.ranks;
      s.counts = state.counts;
      s.week = state.week;
      localStorage.setItem(SHARED_KEY, JSON.stringify(s));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  }

  function saveOwn() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        craft: state.craft, hideDone: state.hideDone, hideLocked: state.hideLocked,
        week: state.week, picks: state.picks,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  }

  // ---- 集計 ----
  const countOf = (c) => state.counts[c.id] || 0;
  const total = () => CD_CLIENTS.reduce((n, c) => n + countOf(c), 0);
  const craft = () => CR_CRAFTS.find((k) => k.key === state.craft);
  const remainOf = (c) => Math.min(CD_PER_CLIENT - countOf(c), CD_WEEKLY_TOTAL - total());

  /** いま依頼されている納品物。未解放、またはランク5で未選択なら null */
  function currentItem(c) {
    const r = state.ranks[c.id], items = CR_CLIENTS[c.id].items;
    if (r === 0) return null;
    if (r < CD_MAX_RANK) return items[r - 1];
    return state.picks[c.id] == null ? null : items[state.picks[c.id]];
  }

  // ---- 部品 ----
  const pips = (done, max) =>
    Array.from({ length: max }, (_, k) => `<i class="${k < done ? "on" : ""}"></i>`).join("");

  const vendorHtml = (v) =>
    `<span class="vendor">${esc(v.npc)} <span class="sub">${esc(v.zone)}</span> <span class="xy">X:${v.x} Y:${v.y}</span></span>`;

  function itemHtml(c, item) {
    const star = item.star ? '<span class="star">★</span>' : "";
    const k = craft();
    const coll = ["低", "中", "高"].map((label, j) =>
      `<span class="coll t${j}"><small>${label}</small>${item.coll[j]}<small>〜</small></span>`).join("");
    const crystals = k.crystals.map((name, j) => `${esc(name)} ×${CR_CRYSTAL_AMOUNTS[j]}`).join(" ・ ");
    return `<div class="item">
      <h4>${esc(item.name)}${star}${cp(item.name)} <span class="lv">レシピLv${item.lv}</span></h4>
      <dl class="recipe">
        <dt>収集価値</dt><dd class="colls">${coll}</dd>
        <dt>レシピ</dt><dd>工数 ${item.difficulty} ・ 品質 ${item.quality} ・ 耐久 ${item.durability}</dd>
        <dt>素材</dt><dd><b>${esc(item.mat.name)}</b>${cp(item.mat.name)} ×${item.mat.n} <span class="sub">${gil(item.mat.price * item.mat.n)}ギル</span></dd>
        <dt>${esc(k.short)}</dt><dd>${crystals}</dd>
        <dt>購入</dt><dd>${CR_CLIENTS[c.id].vendors.map(vendorHtml).join("<br>")}</dd>
      </dl>
    </div>`;
  }

  function clientHtml(c) {
    const rank = state.ranks[c.id], n = countOf(c), left = remainOf(c);
    const done = rank > 0 && n >= CD_PER_CLIENT;
    const items = CR_CLIENTS[c.id].items;

    const rankBtns = Array.from({ length: CD_MAX_RANK + 1 }, (_, r) =>
      `<button type="button" data-act="rank" data-rank="${r}" aria-pressed="${r === rank}"
        title="${r ? `満足度ランク${r}` : "まだ解放していない"}">${r || "未"}</button>`).join("");

    let body;
    if (rank === 0) {
      body = `<p class="locked">未解放 ・ クエスト「${esc(c.quest)}」<br>ギャザラー / クラフター Lv${c.lv}〜</p>`;
    } else {
      const counter = `<div class="deliver">
        <div class="pips" role="group" aria-label="今週の納品回数">${Array.from({ length: CD_PER_CLIENT }, (_, k) => {
          const on = k < n;
          const blocked = !on && k >= n + left; // 週合計の上限でこれ以上は納品できない
          return `<button type="button" class="pip ${on ? "on" : ""}" data-act="count" data-n="${k + 1}"
            ${blocked ? "disabled" : ""} aria-pressed="${on}" aria-label="${k + 1}回目"></button>`;
        }).join("")}</div>
        <span class="deliver-num"><b>${n}</b>/${CD_PER_CLIENT}</span>
        ${done ? '<span class="done-tag">今週は完了</span>'
          : left === 0 ? '<span class="done-tag muted">週の上限に到達</span>' : ""}
      </div>`;

      let request;
      if (rank < CD_MAX_RANK) {
        request = itemHtml(c, items[rank - 1]);
      } else {
        const pick = state.picks[c.id];
        const options = items.map((it, k) =>
          `<button type="button" class="chip" data-act="pick" data-k="${k}" aria-pressed="${k === pick}"
            title="抽選確率 ${CD_POOL_PERCENT[k]}%">${esc(it.name)}</button>`).join("");
        request = `<div class="pick"><span class="filter-label">今週の依頼品(週替わり)</span><div class="chips">${options}</div></div>
          ${pick == null ? '<p class="empty small">ゲーム内で今週の依頼品を確認して選んでください。</p>' : itemHtml(c, items[pick])}`;
      }
      body = counter + request;
    }

    return `<article class="client ${done ? "done" : ""} ${rank === 0 ? "is-locked" : ""}" data-id="${c.id}">
      <div class="client-head">
        <div>
          <h3>${esc(c.name)}</h3>
          <div class="sub">${esc(c.zone)} <span class="xy">X:${c.x} Y:${c.y}</span> ・ Lv${c.lv}〜</div>
        </div>
        <div class="rank">
          <span class="filter-label">満足度</span>
          <div class="seg small">${rankBtns}</div>
        </div>
      </div>
      ${body}
    </article>`;
  }

  // ---- 今週の買い物リスト ----
  function renderShopping() {
    const open = CD_CLIENTS.filter((c) => state.ranks[c.id] > 0 && remainOf(c) > 0);
    const ready = open.filter((c) => currentItem(c));
    const unpicked = open.filter((c) => !currentItem(c));
    const note = unpicked.length
      ? `<p class="route-note">依頼品が未選択: ${unpicked.map((c) => esc(c.name)).join("、")}</p>` : "";

    if (!ready.length) {
      const msg = total() >= CD_WEEKLY_TOTAL ? "今週の納品はすべて完了しました。おつかれさまでした。"
        : open.length ? "ランク5の依頼人は、今週の依頼品を選ぶとここに必要な素材が並びます。"
        : "納品できる依頼人がいません。";
      $("shopping").innerHTML = `<p class="empty">${msg}</p>${note}`;
      return;
    }

    // 週の残り回数は全依頼人で共有。並んでいる依頼人の残り回数を足すと枠を超えることがある
    const weekLeft = CD_WEEKLY_TOTAL - total();
    const wanted = ready.reduce((n, c) => n + remainOf(c), 0);

    // 同じNPC(エリア+NPC名)で買える素材をまとめる
    const shops = new Map();
    let crafts = 0, cost = 0;
    for (const c of ready) {
      const item = currentItem(c), times = remainOf(c);
      const v = CR_CLIENTS[c.id].vendors[0];
      const key = `${v.zone}:${v.npc}`;
      if (!shops.has(key)) shops.set(key, { vendors: CR_CLIENTS[c.id].vendors, rows: [] });
      const n = item.mat.n * times, sum = n * item.mat.price;
      shops.get(key).rows.push({ c, item, times, n, sum });
      crafts += times;
      cost += sum;
    }

    const html = [...shops.values()].map(({ vendors, rows }) => `<div class="route-zone">
      <h3 class="slot-head">${esc(vendors[0].zone)} <span>${vendors.map((v) => `${esc(v.npc)} X:${v.x} Y:${v.y}`).join(" / ")}</span></h3>
      ${rows.map((r) => `<div class="route-row shop-row">
        <div><b>${esc(r.item.mat.name)}</b>${cp(r.item.mat.name)} ×${r.n} <span class="sub">${gil(r.sum)}ギル</span></div>
        <div class="sub">${esc(r.item.name)} ×${r.times} ・ ${esc(r.c.name)}</div>
      </div>`).join("")}
    </div>`).join("");

    const k = craft();
    const crystals = k.crystals.map((name, j) => `${esc(name)} <b>×${CR_CRYSTAL_AMOUNTS[j] * crafts}</b>`).join(" ・ ");
    const over = wanted > weekLeft
      ? `<p class="route-note">週の残りは${weekLeft}回です。上の数は依頼人ごとの残り回数ぶんなので、合計(${wanted}回ぶん)は実際に納品できる数より多くなっています。</p>` : "";
    $("shopping").innerHTML = `<div class="route">${html}
      <div class="route-zone shop-total">
        <div>${esc(k.label)}で${crafts}回製作: ${crystals}</div>
        <div>素材代 合計 <b>${gil(cost)}ギル</b></div>
      </div>
    </div>${over}${note}`;
  }

  // ---- 描画 ----
  function renderHeader() {
    const now = Date.now();
    const t = total();
    $("totalDone").textContent = t;
    $("totalMax").textContent = CD_WEEKLY_TOTAL;
    $("totalPips").innerHTML = pips(t, CD_WEEKLY_TOTAL);
    const next = nextResetMs(now);
    $("resetIn").textContent = fmtCountdown(next - now);
    $("resetAt").textContent = `(${new Date(next).toLocaleString("ja-JP", {
      month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit",
    })})`;
  }

  function render() {
    renderHeader();
    renderShopping();
    const list = CD_CLIENTS.filter((c) => {
      const rank = state.ranks[c.id];
      if (state.hideLocked && rank === 0) return false;
      if (state.hideDone && rank > 0 && countOf(c) >= CD_PER_CLIENT) return false;
      return true;
    });
    const unlocked = CD_CLIENTS.filter((c) => state.ranks[c.id] > 0).length;
    $("clientCount").textContent = `${unlocked}人 解放済み`;
    $("clients").innerHTML = list.length
      ? list.map(clientHtml).join("")
      : '<p class="empty">表示できる依頼人がいません。フィルタを見直してください。</p>';
  }

  // ---- 操作 ----
  function initFilters() {
    const box = $("craftFilter");
    box.innerHTML = CR_CRAFTS.map((k) =>
      `<button type="button" class="chip" data-craft="${k.key}" aria-pressed="${k.key === state.craft}"
        title="${esc(k.label)}">${esc(k.short)}</button>`).join("");
    box.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-craft]");
      if (!b) return;
      state.craft = b.dataset.craft;
      for (const o of box.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
      saveOwn();
      render();
    });
    for (const key of ["hideDone", "hideLocked"]) {
      $(key).setAttribute("aria-pressed", state[key]);
      $(key).addEventListener("click", () => {
        state[key] = !state[key];
        $(key).setAttribute("aria-pressed", state[key]);
        saveOwn();
        render();
      });
    }
    $("resetWeek").addEventListener("click", () => {
      if (!total() && !Object.keys(state.picks).length) return;
      if (!confirm("今週の納品回数(ギャザラーの納品と共通)と、このページの依頼品の選択をクリアします。満足度ランクは残ります。")) return;
      state.counts = {};
      state.picks = {};
      saveShared();
      saveOwn();
      render();
    });
  }

  $("clients").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const c = CD_CLIENTS[Number(b.closest(".client").dataset.id)];
    if (b.dataset.act === "rank") {
      state.ranks[c.id] = Number(b.dataset.rank);
      if (state.ranks[c.id] === 0) delete state.counts[c.id];
      saveShared();
    } else if (b.dataset.act === "pick") {
      const k = Number(b.dataset.k);
      if (state.picks[c.id] === k) delete state.picks[c.id]; else state.picks[c.id] = k;
      saveOwn();
    } else if (b.dataset.act === "count") {
      // n回目の丸を押すと n 回に。いちばん右の点灯中の丸を押すと1回減らす
      const n = Number(b.dataset.n), cur = countOf(c);
      const want = n === cur ? n - 1 : n;
      const max = cur + remainOf(c);
      const next = Math.max(0, Math.min(want, max));
      if (next) state.counts[c.id] = next; else delete state.counts[c.id];
      saveShared();
    }
    render();
  });

  // 別タブの「お得意様(ギャザラー)」ページで記録が変わったら追従する
  // 戻るボタンで復元されたときも同じ(古い状態のまま保存すると向こうの記録を上書きしてしまう)
  const reload = () => { loadShared(); render(); };
  window.addEventListener("storage", (e) => { if (e.key === SHARED_KEY) reload(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) reload(); });

  // 1秒ごとにカウントダウン更新。リセットをまたいだら今週の記録を破棄
  function tick() {
    const w = weekIndex(Date.now());
    if (w !== state.week) {
      state.week = w;
      state.counts = {};
      state.picks = {};
      saveShared();
      saveOwn();
      render();
    } else {
      renderHeader();
    }
  }

  loadShared();
  loadOwn();
  initFilters();
  render();
  setInterval(tick, 1000);
})();

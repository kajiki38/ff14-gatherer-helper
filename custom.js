(() => {
  // app.js とは別キー(app.js は自分のキーを丸ごと上書きするため)
  const STORE_KEY = "ff14-gatherer-helper:custom:v1";
  const $ = (id) => document.getElementById(id);
  const cp = (s) => (typeof cpBtn === "function" ? cpBtn(s) : ""); // コピーボタン(copy.js)
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const JOB_KEYS = ["MIN", "BTN"];

  // ---- 状態 ----
  // ranks : 依頼人ごとの満足度ランク (0 = 未解放, 1-5)。週をまたいでも保持
  // counts: 今週の納品回数 / picks: ランク5の今週の依頼品(items の添字)。週が変わったら破棄
  const state = {
    job: "ALL", hideDone: false, hideLocked: false,
    ranks: {}, week: weekIndex(Date.now()), counts: {}, picks: {},
  };
  // 満足度ランクと納品回数は crafter.js(クラフターの納品)も同じキーに書くので、読み直せるよう関数にしておく
  function load() {
    state.counts = {};
    state.picks = {};
    for (const c of CD_CLIENTS) state.ranks[c.id] = CD_MAX_RANK;
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s) {
        if (["ALL", ...JOB_KEYS].includes(s.job)) state.job = s.job;
        state.hideDone = !!s.hideDone;
        state.hideLocked = !!s.hideLocked;
        for (const c of CD_CLIENTS) {
          const r = s.ranks && s.ranks[c.id];
          if (Number.isInteger(r) && r >= 0 && r <= CD_MAX_RANK) state.ranks[c.id] = r;
          if (s.week !== state.week) continue; // 先週の記録は引き継がない
          const n = s.counts && s.counts[c.id];
          if (Number.isInteger(n) && n > 0 && n <= CD_PER_CLIENT) state.counts[c.id] = n;
          const p = s.picks && s.picks[c.id];
          if (Number.isInteger(p) && p >= 0 && p < c.items.length) state.picks[c.id] = p;
        }
      }
    } catch (_) { /* 保存データが壊れていたら既定値 */ }
  }
  load();

  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        job: state.job, hideDone: state.hideDone, hideLocked: state.hideLocked,
        ranks: state.ranks, week: state.week, counts: state.counts, picks: state.picks,
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  // ---- 集計 ----
  const countOf = (c) => state.counts[c.id] || 0;
  const total = () => CD_CLIENTS.reduce((n, c) => n + countOf(c), 0);
  const jobsShown = () => (state.job === "ALL" ? JOB_KEYS : [state.job]);

  /** いま依頼されている納品物。未解放、またはランク5で未選択なら null */
  function currentItem(c) {
    const r = state.ranks[c.id];
    if (r === 0) return null;
    if (r < CD_MAX_RANK) return c.items[r - 1];
    return state.picks[c.id] == null ? null : c.items[state.picks[c.id]];
  }

  /** この依頼人にあと何回納品できるか(1人あたり上限と週合計の残りの小さい方) */
  const remainOf = (c) => Math.min(CD_PER_CLIENT - countOf(c), CD_WEEKLY_TOTAL - total());

  // ---- 部品 ----
  const pips = (done, max, cls) =>
    Array.from({ length: max }, (_, k) => `<i class="${k < done ? "on" : ""} ${cls || ""}"></i>`).join("");

  function pointHtml(p) {
    return `<div class="pt ${p.job.toLowerCase()}">
      <span class="job">${CD_JOBS[p.job].short}</span>
      <div>
        <div class="place">${esc(p.zone)} <span class="xy">X:${p.x} Y:${p.y}</span></div>
        <div class="sub">${esc(p.place)} ・ ${esc(p.kind)} Lv${p.nodeLv} ・ ${esc(p.aetheryte)}</div>
      </div>
    </div>`;
  }

  function itemHtml(item) {
    const star = item.star ? '<span class="star">★</span>' : "";
    return `<div class="item">
      <h4>${esc(item.name)}${star}${cp(item.name)} <span class="lv">Lv${item.lv}</span></h4>
      ${jobsShown().map((j) => pointHtml(item.points[j])).join("")}
    </div>`;
  }

  function clientHtml(c) {
    const rank = state.ranks[c.id], n = countOf(c), left = remainOf(c);
    const done = rank > 0 && n >= CD_PER_CLIENT;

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
        request = itemHtml(c.items[rank - 1]);
      } else {
        const pick = state.picks[c.id];
        const options = c.items.map((it, k) =>
          `<button type="button" class="chip" data-act="pick" data-k="${k}" aria-pressed="${k === pick}"
            title="抽選確率 ${CD_POOL_PERCENT[k]}%">${esc(it.name)}</button>`).join("");
        request = `<div class="pick"><span class="filter-label">今週の依頼品(週替わり)</span><div class="chips">${options}</div></div>
          ${pick == null ? '<p class="empty small">ゲーム内で今週の依頼品を確認して選んでください。</p>' : itemHtml(c.items[pick])}`;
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

  // ---- 今週の採集リスト ----
  function renderRoute() {
    const open = CD_CLIENTS.filter((c) => state.ranks[c.id] > 0 && remainOf(c) > 0);
    const ready = open.filter((c) => currentItem(c));
    const unpicked = open.filter((c) => !currentItem(c));
    const note = unpicked.length
      ? `<p class="route-note">依頼品が未選択: ${unpicked.map((c) => esc(c.name)).join("、")}</p>` : "";

    if (!ready.length) {
      const msg = total() >= CD_WEEKLY_TOTAL ? "今週の納品はすべて完了しました。おつかれさまでした。"
        : open.length ? "ランク5の依頼人は、今週の依頼品を選ぶとここに採集場所が並びます。"
        : "納品できる依頼人がいません。";
      $("route").innerHTML = `<p class="empty">${msg}</p>${note}`;
      return;
    }

    const spotHtml = (p, withZone) => `<div class="route-spot ${p.job.toLowerCase()}">
      <span class="job">${CD_JOBS[p.job].short}</span>
      ${withZone ? `<span>${esc(p.zone)}</span>` : ""}
      <span class="xy">X:${p.x} Y:${p.y}</span>
      <span class="sub">${esc(p.place)} ・ ${esc(p.kind)} Lv${p.nodeLv} ・ ${esc(p.aetheryte)}</span>
    </div>`;

    // クラスが「両方」: 採掘と園芸で行き先のエリアが違うことがあるので、納品物ごとに2つの候補を並べる
    if (state.job === "ALL") {
      const rows = ready.map((c) => {
        const item = currentItem(c);
        return `<div class="route-row by-item">
          <ul class="route-wants"><li><b>${esc(item.name)}</b>${cp(item.name)} ×${remainOf(c)} <span class="sub">${esc(c.name)}</span></li></ul>
          <div>${JOB_KEYS.map((j) => spotHtml(item.points[j], true)).join("")}</div>
        </div>`;
      }).join("");
      $("route").innerHTML = `<div class="route flat">${rows}</div>
        <p class="route-note">採掘師・園芸師どちらか片方で採集すればOKです。クラスを絞るとエリアごとにまとまります。</p>${note}`;
      return;
    }

    // クラス指定あり: 同じ採集場所(エリア+座標)に行く納品物をまとめる
    const zones = new Map();
    for (const c of ready) {
      const item = currentItem(c);
      for (const j of jobsShown()) {
        const p = item.points[j];
        if (!zones.has(p.zone)) zones.set(p.zone, new Map());
        const spots = zones.get(p.zone);
        const key = `${j}:${p.x}:${p.y}`;
        if (!spots.has(key)) spots.set(key, { p, wants: [] });
        spots.get(key).wants.push({ c, item, n: remainOf(c) });
      }
    }
    const html = [...zones].map(([zone, spots]) => `<div class="route-zone">
      <h3 class="slot-head">${esc(zone)}</h3>
      ${[...spots.values()].map(({ p, wants }) => `<div class="route-row">
        ${spotHtml(p, false)}
        <ul class="route-wants">${wants.map((w) =>
          `<li><b>${esc(w.item.name)}</b>${cp(w.item.name)} ×${w.n} <span class="sub">${esc(w.c.name)}</span></li>`).join("")}</ul>
      </div>`).join("")}
    </div>`).join("");
    $("route").innerHTML = `<div class="route">${html}</div>${note}`;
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
    renderRoute();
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
    for (const b of $("jobFilter").querySelectorAll("button")) {
      b.setAttribute("aria-pressed", b.dataset.job === state.job);
      b.addEventListener("click", () => {
        state.job = b.dataset.job;
        for (const o of $("jobFilter").querySelectorAll("button")) o.setAttribute("aria-pressed", o === b);
        save();
        render();
      });
    }
    for (const [id, key] of [["hideDone", "hideDone"], ["hideLocked", "hideLocked"]]) {
      $(id).setAttribute("aria-pressed", state[key]);
      $(id).addEventListener("click", () => {
        state[key] = !state[key];
        $(id).setAttribute("aria-pressed", state[key]);
        save();
        render();
      });
    }
    $("resetWeek").addEventListener("click", () => {
      if (!total() && !Object.keys(state.picks).length) return;
      if (!confirm("今週の納品回数(クラフターの納品と共通)と依頼品の選択をクリアします。満足度ランクは残ります。")) return;
      state.counts = {};
      state.picks = {};
      save();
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
    } else if (b.dataset.act === "pick") {
      const k = Number(b.dataset.k);
      if (state.picks[c.id] === k) delete state.picks[c.id]; else state.picks[c.id] = k;
    } else if (b.dataset.act === "count") {
      // n回目の丸を押すと n 回に。いちばん右の点灯中の丸を押すと1回減らす
      const n = Number(b.dataset.n), cur = countOf(c);
      const want = n === cur ? n - 1 : n;
      const max = cur + remainOf(c);
      const next = Math.max(0, Math.min(want, max));
      if (next) state.counts[c.id] = next; else delete state.counts[c.id];
    }
    save();
    render();
  });

  // 別タブの「お得意様(クラフター)」ページで記録が変わったとき、戻るボタンで復元されたときは読み直す
  // (古い状態のまま保存すると、向こうで付けた納品回数を上書きしてしまう)
  function reload() {
    load();
    for (const b of $("jobFilter").querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.job === state.job);
    $("hideDone").setAttribute("aria-pressed", state.hideDone);
    $("hideLocked").setAttribute("aria-pressed", state.hideLocked);
    render();
  }
  window.addEventListener("storage", (e) => { if (e.key === STORE_KEY) reload(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) reload(); });

  // 1秒ごとにカウントダウン更新。リセットをまたいだら今週の記録を破棄
  function tick() {
    const w = weekIndex(Date.now());
    if (w !== state.week) {
      state.week = w;
      state.counts = {};
      state.picks = {};
      save();
      render();
    } else {
      renderHeader();
    }
  }

  initFilters();
  render();
  setInterval(tick, 1000);
})();

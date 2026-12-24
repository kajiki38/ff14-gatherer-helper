(() => {
  const STORE_KEY = "ff14-gatherer-helper:v1";
  const NEXT_SLOTS = 3;
  const $ = (id) => document.getElementById(id);

  const bandOf = (lv) => Math.ceil(lv / 10) * 10; // 93 -> 100 (Lv91-100帯)
  const BANDS = [...new Set(ITEMS.map((i) => bandOf(i.lv)))].sort((a, b) => b - a);
  const bandLabel = (b) => `Lv${b - 9}-${b}`;

  // ---- 状態 ----
  const state = {
    job: "ALL",
    bands: new Set(BANDS),
    scrips: new Set(Object.keys(SCRIPS)),
    offset: 0, // 手動設定時のETオフセット(ET分)
    manual: false,
  };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (s) {
      if (["ALL", "MIN", "BTN"].includes(s.job)) state.job = s.job;
      if (Array.isArray(s.bands)) state.bands = new Set(s.bands.filter((b) => BANDS.includes(b)));
      if (Array.isArray(s.scrips)) state.scrips = new Set(s.scrips.filter((k) => SCRIPS[k]));
    }
  } catch (_) { /* 保存データが壊れていたら既定値 */ }

  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        job: state.job, bands: [...state.bands], scrips: [...state.scrips],
      }));
    } catch (_) { /* 保存不可でも動作は継続 */ }
  };

  const nowMin = () => etMinuteOfDay(Date.now(), state.offset);
  const filtered = () => ITEMS.filter((i) =>
    (state.job === "ALL" || i.job === state.job) &&
    state.bands.has(bandOf(i.lv)) && state.scrips.has(i.scrip));

  // ---- フィルタUI ----
  function buildChips(el, entries, set) {
    el.innerHTML = "";
    for (const [key, label] of entries) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.className = "chip";
      b.setAttribute("aria-pressed", set.has(key));
      b.addEventListener("click", () => {
        set.has(key) ? set.delete(key) : set.add(key);
        b.setAttribute("aria-pressed", set.has(key));
        save();
        render(true);
      });
      el.appendChild(b);
    }
  }

  function initFilters() {
    for (const b of $("jobFilter").querySelectorAll("button")) {
      b.setAttribute("aria-pressed", b.dataset.job === state.job);
      b.addEventListener("click", () => {
        state.job = b.dataset.job;
        for (const o of $("jobFilter").querySelectorAll("button")) {
          o.setAttribute("aria-pressed", o === b);
        }
        save();
        render(true);
      });
    }
    buildChips($("bandFilter"), BANDS.map((b) => [b, bandLabel(b)]), state.bands);
    buildChips($("scripFilter"), Object.entries(SCRIPS).map(([k, v]) => [k, v.label]), state.scrips);
  }

  // ---- ET設定 ----
  function initClock() {
    const apply = () => {
      const v = $("etInput").value;
      if (!/^\d{2}:\d{2}/.test(v)) return;
      const [h, m] = v.split(":").map(Number);
      state.offset = offsetForTarget(Date.now(), h * 60 + m);
      state.manual = true;
      render(true);
    };
    $("etApply").addEventListener("click", apply);
    $("etInput").addEventListener("change", apply);
    $("etSync").addEventListener("click", () => {
      state.offset = 0;
      state.manual = false;
      $("etInput").value = "";
      render(true);
    });
  }

  // ---- 描画 ----
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function nameHtml(i) {
    const star = i.star ? '<span class="star">★</span>' : "";
    const unv = i.verified ? "" : `<span class="unv" title="日本語名未確認: ${esc(i.en)}">※</span>`;
    return `${esc(i.name)}${star}${unv}`;
  }

  function cardHtml(i, st) {
    const windows = i.times.map((h) => fmtEt((h % 24) * 60)).join(" / ");
    const timer = st.active
      ? `<div class="timer"><b>残り ${fmtReal(etMinToRealSec(st.remain))}</b><span>ET ${fmtEt((st.start + NODE_DURATION_HOURS) * 60)} まで</span></div>`
      : `<div class="timer"><b>あと ${fmtReal(etMinToRealSec(st.remain))}</b><span>ET ${fmtEt(st.start * 60)} 出現</span></div>`;
    const progress = st.active
      ? `<div class="bar"><i style="width:${(100 * st.remain / (NODE_DURATION_HOURS * 60)).toFixed(1)}%"></i></div>` : "";
    return `<article class="card ${i.job.toLowerCase()} ${st.active ? "active" : ""}">
      <div class="card-head">
        <span class="job">${JOBS[i.job].short}</span>
        <span class="lv">Lv${i.lv}</span>
        <span class="scrip ${i.scrip}">${SCRIPS[i.scrip].label} ${i.amounts.join("/")}</span>
      </div>
      <h3>${nameHtml(i)}${typeof cpBtn === "function" ? cpBtn(i.name) : ""}</h3>
      ${i.verified ? "" : `<div class="en">${esc(i.en)}</div>`}
      <div class="place">${esc(i.zone)} <span class="xy">X:${i.x} Y:${i.y}</span></div>
      <div class="sub">${esc(i.aetheryte)} ・ ET ${windows}</div>
      ${timer}${progress}
    </article>`;
  }

  let lastKey = "";

  function renderTimeline(rows) {
    const hours = Array.from({ length: 13 }, (_, k) => `<span style="left:${(k * 2 / 24) * 100}%">${k * 2}</span>`).join("");
    const body = rows.map(({ i, st }) => {
      const bars = i.times.map((h) => {
        const s = h % 24, e = s + NODE_DURATION_HOURS;
        const seg = (a, b) => `<i class="win" style="left:${(a / 24) * 100}%;width:${((b - a) / 24) * 100}%"></i>`;
        return e <= 24 ? seg(s, e) : seg(s, 24) + seg(0, e - 24); // 日付またぎは2本に分割
      }).join("");
      return `<div class="tl-row ${i.job.toLowerCase()} ${st.active ? "active" : ""}" data-id="${esc(i.id)}">
        <div class="tl-name"><span class="lv">Lv${i.lv}</span>${nameHtml(i)}</div>
        <div class="tl-track">${bars}</div>
      </div>`;
    }).join("");
    $("timeline").innerHTML = rows.length
      ? `<div class="tl-row tl-axis"><div class="tl-name"></div><div class="tl-track tl-hours">${hours}</div></div>
         <div class="tl-body">${body}<div class="tl-now" id="tlNow"><div class="tl-track"><i id="tlNowLine"></i></div></div></div>`
      : '<p class="empty">条件に合う収集品がありません。</p>';
  }

  // ---- タイムラインのホバー情報 ----
  // タイムラインは作り直されるので、ツールチップは body 直下に1つだけ置いて委譲で拾う
  function initTimelineTip() {
    const tip = document.createElement("div");
    tip.className = "tl-tip";
    tip.hidden = true;
    document.body.appendChild(tip);
    const tl = $("timeline");
    let shownId = null;
    const hide = () => { tip.hidden = true; shownId = null; };

    tl.addEventListener("mousemove", (ev) => {
      const row = ev.target.closest(".tl-row[data-id]");
      if (!row) return hide();
      if (row.dataset.id !== shownId) {
        const i = ITEMS.find((x) => String(x.id) === row.dataset.id);
        if (!i) return hide();
        shownId = row.dataset.id;
        const windows = i.times
          .map((h) => `${fmtEt((h % 24) * 60)}–${fmtEt(((h + NODE_DURATION_HOURS) % 24) * 60)}`).join(" / ");
        tip.className = `tl-tip ${i.job.toLowerCase()}`;
        tip.innerHTML = `<div class="tip-name">${nameHtml(i)}</div>
          ${i.verified ? "" : `<div class="tip-en">${esc(i.en)}</div>`}
          <div class="tip-meta">${JOBS[i.job].label} Lv${i.lv} ・ <span class="scrip ${i.scrip}">${SCRIPS[i.scrip].label} ${i.amounts.join("/")}</span></div>
          <dl>
            <dt>エリア</dt><dd>${esc(i.zone)}</dd>
            <dt>座標</dt><dd>X:${i.x} Y:${i.y}</dd>
            <dt>エーテライト</dt><dd>${esc(i.aetheryte)}</dd>
            <dt>出現ET</dt><dd>${windows}</dd>
          </dl>`;
        tip.hidden = false;
      }
      // カーソルの右下に出し、画面端では反対側へ逃がす
      const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
      let x = ev.clientX + pad, y = ev.clientY + pad;
      if (x + w > window.innerWidth - 4) x = ev.clientX - pad - w;
      if (y + h > window.innerHeight - 4) y = ev.clientY - pad - h;
      tip.style.left = `${Math.max(4, x)}px`;
      tip.style.top = `${Math.max(4, y)}px`;
    });
    tl.addEventListener("mouseleave", hide);
    window.addEventListener("scroll", hide, { passive: true });
  }

  function render(force) {
    const now = nowMin();
    $("etClock").textContent = fmtEt(now);
    $("etMode").textContent = state.manual ? "手動設定" : "自動";
    $("etMode").classList.toggle("manual", state.manual);

    const rows = filtered().map((i) => ({ i, st: itemStatus(i.times, NODE_DURATION_HOURS, now) }));
    const active = rows.filter((r) => r.st.active).sort((a, b) => a.st.remain - b.st.remain || b.i.lv - a.i.lv);
    const waiting = rows.filter((r) => !r.st.active).sort((a, b) => a.st.remain - b.st.remain || b.i.lv - a.i.lv);

    $("nowCount").textContent = active.length ? `${active.length}件` : "";
    $("nowList").innerHTML = active.length
      ? active.map((r) => cardHtml(r.i, r.st)).join("")
      : `<p class="empty">${rows.length ? "いま採集できる収集品はありません。" : "条件に合う収集品がありません。フィルタを見直してください。"}</p>`;
    // 出現時刻ごとにまとめ、直近 NEXT_SLOTS 回ぶんを全件表示
    const slots = [];
    for (const r of waiting) {
      const last = slots[slots.length - 1];
      if (last && last.start === r.st.start) last.rows.push(r);
      else slots.push({ start: r.st.start, remain: r.st.remain, rows: [r] });
    }
    $("nextList").innerHTML = slots.length
      ? slots.slice(0, NEXT_SLOTS).map((s) => `<div class="slot">
          <h3 class="slot-head">ET ${fmtEt(s.start * 60)} 出現 <span>あと ${fmtReal(etMinToRealSec(s.remain))} ・ ${s.rows.length}件</span></h3>
          <div class="cards">${s.rows.map((r) => cardHtml(r.i, r.st)).join("")}</div>
        </div>`).join("")
      : '<p class="empty">—</p>';

    // タイムラインは構成が変わったときだけ作り直す(現在線は毎回動かす)
    const key = rows.map((r) => r.i.id + (r.st.active ? "a" : "")).join(",");
    if (force || key !== lastKey) {
      lastKey = key;
      const order = [...rows].sort((a, b) => a.i.times[0] - b.i.times[0] || a.i.job.localeCompare(b.i.job) || b.i.lv - a.i.lv);
      renderTimeline(order);
    }
    const line = $("tlNowLine");
    if (line) line.style.left = `${(now / ET_DAY_MIN) * 100}%`;
  }

  initFilters();
  initClock();
  initTimelineTip();
  render(true);
  setInterval(render, 500);
})();

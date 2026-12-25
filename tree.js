// レシピツリーと必要素材の集計(クラフター収集品・クラスクエストの両ページで共用)
// 先に data-collect.js か data-quest.js を読み込んでおくこと(CL_ITEMS / CL_NODES / CL_NPCS / CL_MOBS / CL_SPOTS / CL_CRAFTS を使う)。
//
// const tree = CLTree({
//   crafts: () => [クラスの添字...],   // レシピが複数クラスにあるとき優先するクラス
//   buy: Set,                          // 製作できるが「作らずに調達する」中間素材の id
//   closed: Set,                       // 利用者が閉じた枝の id
//   have: Set,                         // もう足りている素材の id(まとめでチェックを付けたもの。省略可)
//   firstKind: (item) => "f" など,     // 代表の入手方法を上書きしたいとき(省略可)
// });
// roots は [{ id, n, craft? }] の配列。craft を付けるとそのクラスのレシピで作る。ルートは「調達」にしていても必ず作る扱い(製作できないものは素材として数える)。
const CLTree = (opts) => {
  const cp = (s) => (typeof cpBtn === "function" ? cpBtn(s) : ""); // コピーボタン(copy.js)
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (n) => n.toLocaleString("ja-JP");
  const buy = opts.buy, closed = opts.closed, have = opts.have || new Set(), made = opts.made || new Set(); // made: 作り終えた工程("アイテムid-クラス")

  // ---- レシピの解決 ----
  /** その素材を作るときに使うレシピ。優先クラスで作れるならそれ、なければ最初のもの */
  const recipeOf = (item) => {
    for (const c of opts.crafts()) {
      const r = item.recipes.find((x) => x.craft === c);
      if (r) return r;
    }
    return item.recipes[0] || null;
  };
  /** クラス指定があればそのクラスのレシピ、なければ recipeOf */
  const recipeFor = (item, craft) => (craft == null ? null : item.recipes.find((x) => x.craft === craft)) || recipeOf(item);
  /** ツリーをさらにさかのぼるか(製作でき、かつ「調達」にしていない) */
  const isCrafted = (item, isRoot) => item.recipes.length > 0 && (isRoot || !buy.has(item.id));

  /**
   * 必要数の集計。同じ中間素材が複数の経路(や複数のルート)に出てくることがあるので、
   * 親をすべて処理してから(トポロジカル順で)必要数を合算し、完成個数で切り上げる。
   */
  // skipMade: 作成済みにチェックした工程の素材は数えない(その下の中間素材・素材もたどらない)
  function totals(roots, skipMade) {
    // ルート(納品物)は必ず作る。クラス指定つきのルートはそのクラスのレシピで作る
    const rootNeed = new Map(); // id -> Map(レシピ -> 個数)
    for (const r of roots) {
      const item = CL_ITEMS.get(r.id);
      const rec = recipeFor(item, r.craft);
      if (!rootNeed.has(r.id)) rootNeed.set(r.id, new Map());
      const m = rootNeed.get(r.id);
      m.set(rec, (m.get(rec) || 0) + r.n);
    }
    const recipesUsed = (item) => {
      const rs = new Set(rootNeed.has(item.id) ? rootNeed.get(item.id).keys() : []);
      if (!buy.has(item.id)) rs.add(recipeOf(item));
      rs.delete(null);
      return rs;
    };
    const order = [], seen = new Set();
    const visit = (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const item = CL_ITEMS.get(id);
      // ほかの素材として必要になったぶんは、「調達」にしていなければ作る
      if (item.recipes.length && (rootNeed.has(id) || !buy.has(id))) {
        for (const r of recipesUsed(item)) for (const g of r.ings) visit(g.id);
      }
      order.push(id);
    };
    for (const r of roots) visit(r.id);
    order.reverse(); // 親 → 子の順

    const need = new Map(); // 親のレシピから求められた個数
    const crafts = [], leaves = [], crystals = [];
    for (const id of order) {
      const item = CL_ITEMS.get(id), demand = need.get(id) || 0;
      if (item.crystal) { crystals.push({ item, n: demand }); continue; }
      const batches = new Map(item.recipes.length && rootNeed.has(id) ? rootNeed.get(id) : []);
      let leafN = 0;
      if (!item.recipes.length) leafN = demand + [...(rootNeed.get(id) || new Map()).values()].reduce((x, y) => x + y, 0);
      else if (demand) {
        // ルートでもある素材を「調達」にしているなら、素材として使うぶんだけ調達に回す
        if (buy.has(id)) leafN = demand;
        else { const r = recipeOf(item); batches.set(r, (batches.get(r) || 0) + demand); }
      }
      if (leafN) leaves.push({ item, n: leafN });
      for (const [r, n] of batches) {
        const times = Math.ceil(n / r.yield);
        crafts.push({ item, r, n, times });
        if (skipMade && made.has(`${id}-${r.craft}`)) continue; // もう作ってあるので、素材は要らない
        for (const g of r.ings) need.set(g.id, (need.get(g.id) || 0) + g.n * times);
      }
    }
    return { crafts, leaves, crystals: crystals.sort((a, b) => a.item.id - b.item.id) };
  }

  // ---- 入手元の表示 ----
  // 代表として見せる順。クラフター向けなので、ギルで買えるものは買うのを先に出す
  const SRC_ORDER = ["q", "v", "g", "t", "f", "r", "d", "i"];
  const SRC_LABEL = { q: "クエスト", g: "採集", v: "店売り", t: "交換", f: "釣り", r: "精選", d: "ドロップ", i: "ID", m: "調達" };
  const JOB_OF_KIND = { 採掘: "min", 砕岩: "min", 伐採: "btn", 草刈: "btn", 刺突漁: "fsh" };
  const tag = (k, text) => `<span class="src-tag ${k}">${esc(text || SRC_LABEL[k])}</span>`;
  const xy = (p) => `<span class="xy">X:${p.x} Y:${p.y}</span>`;
  /** 最寄りのエーテライト(同じエリアの中で、マップ座標の直線距離がいちばん近いもの)。データがなければ空 */
  const AETH = typeof CL_AETHERYTES !== "undefined" ? CL_AETHERYTES : {};
  const ZONE_RANK = typeof CL_ZONE_RANK !== "undefined" ? CL_ZONE_RANK : {};
  /** { name, order(エリア内での並び), d(距離) }。エーテライトのデータがないエリアは null */
  const aethOf = (p) => {
    const list = AETH[p.zone];
    if (!list) return null;
    // 別マップ(同じ街のエーテライト)は座標を比べられないので、名前だけ
    if (list[0][3]) return { name: list[0][0], order: 0, d: 0 };
    let order = 0, d = Infinity;
    list.forEach((a, i) => { const x = Math.hypot(a[1] - p.x, a[2] - p.y); if (x < d) { d = x; order = i; } });
    return { name: list[order][0], order, d };
  };
  const aeth = (p) => {
    const a = aethOf(p);
    return a ? ` <span class="aeth" title="最寄りのエーテライト">${esc(a.name)}</span>` : "";
  };
  const more = (total, shown) => (total > shown ? ` <span class="sub">ほか${total - shown}件</span>` : "");
  const etTime = (h) => `${String(h).padStart(2, "0")}:00`;

  /** いちばん手軽そうな入手手段の種類。製作可能な素材を「調達」にした場合で他に手段がなければ m(マーケットなど) */
  const primaryKind = (item) => {
    const first = opts.firstKind && opts.firstKind(item);
    if (first && item.src[first]) return first;
    return SRC_ORDER.find((k) => item.src[k]) || "m";
  };

  /** 入手元を1行ずつの HTML にする。kinds を渡すとその種類だけ */
  function sourceLines(item, kinds) {
    const s = item.src, out = [];
    const want = (k) => s[k] && (!kinds || kinds.includes(k));
    if (want("q")) out.push(`${tag("q")}<span class="sub">クエストの途中で受け取る(自分で用意しなくてよい)</span>`);
    if (want("g")) {
      const [total, ...ids] = s.g;
      ids.forEach((id, k) => {
        const n = CL_NODES.get(id);
        const timed = n.timed
          ? ` <span class="timed">ET ${n.timed.times.map(etTime).join(" / ")} から${n.timed.minutes / 60}時間${n.timed.type ? `(${esc(n.timed.type)})` : ""}</span>` : "";
        out.push(`${tag("g")}<span class="job ${JOB_OF_KIND[n.kind]}">${esc(n.kind)}</span> Lv${n.lv} ${esc(n.zone)} ${xy(n)}${aeth(n)}${timed}${k === ids.length - 1 ? more(total, ids.length) : ""}`);
      });
    }
    if (want("v")) {
      const [price, total, ...ids] = s.v;
      const head = `${tag("v")}<b>${num(price)}ギル</b>`;
      if (!ids.length) out.push(`${head} <span class="sub">販売NPC ${total}件(場所のデータなし)</span>`);
      ids.forEach((id, k) => {
        const p = CL_NPCS.get(id);
        out.push(`${head} ${esc(p.name)} <span class="sub">${esc(p.zone)}</span> ${xy(p)}${aeth(p)}${k === ids.length - 1 ? more(total, ids.length) : ""}`);
      });
    }
    if (want("t")) {
      for (const [cur, cost, gain, npcId] of s.t) {
        const p = npcId ? CL_NPCS.get(npcId) : null;
        out.push(`${tag("t")}${esc(cur)} ×${cost} → ${gain}個${p ? ` ${esc(p.name)} <span class="sub">${esc(p.zone)}</span> ${xy(p)}${aeth(p)}` : ""}`);
      }
    }
    if (want("f")) {
      const [total, ...ids] = s.f;
      ids.forEach((id, k) => {
        const p = CL_SPOTS.get(id);
        out.push(`${tag("f")}${esc(p.name)} <span class="sub">${esc(p.zone)}</span> ${xy(p)}${aeth(p)}${k === ids.length - 1 ? more(total, ids.length) : ""}`);
      });
    }
    if (want("r")) out.push(`${tag("r")}${s.r.map(esc).join("、")} から`);
    if (want("d")) {
      const [total, ...ids] = s.d;
      // 敵ごとに1行(フィールドの敵のみ。座標は出現位置のおよその中心)
      ids.forEach((id, k) => {
        const m = CL_MOBS.get(id);
        out.push(`${tag("d")}${esc(m.name)} <span class="sub">${esc(m.zone)}</span>${m.x != null ? ` ${xy(m)}${aeth(m)}` : ""}${k === ids.length - 1 ? more(total, ids.length) : ""}`);
      });
    }
    if (want("i")) {
      const [total, ...names] = s.i;
      out.push(`${tag("i")}${names.map(esc).join("、")}${more(total, names.length)}`);
    }
    return out;
  }

  /** 交換に出すもの(軍票・友好部族の貨幣・栽培品など)の入手先。手書き。Garland Tools の記載と合わせてある(虫入りアンバーだけ記載なし) */
  const TRIBE = { コボルド鏡鉄錘貨: ["コボルド", "外地ラノシア"], アマルジャ鋼鉄刀貨: ["アマルジャ", "南ザナラーン"], イクサル樫木貨: ["イクサル", "黒衣森：北部森林"],
    シルフ金葉貨: ["シルフ", "黒衣森：東部森林"], サハギン虹貝貨: ["サハギン", "西ラノシア"], グナース偽黒銅貨: ["グナース", "高地ドラヴァニア"],
    バヌバヌ白骨貨: ["バヌバヌ", "アバラシア雲海"], コウジン珊瑚貨: ["コウジン", "紅玉海"] };
  const CUR_SRC = {
    ヴォイドマンドレイク: "栽培(畑や植木鉢)。専用の種を育てて収穫。種は交雑で入手",
    アルジクラベンダー: "栽培(畑や植木鉢)。専用の種を育てて収穫。種は交雑で入手",
    虫入りアンバー: "宝の地図(トレジャーハント)など",
    "スカイパイレーツスポイル:鋼鉄": "蒼天街振興券 ×40 と交換(蒼天街のエニー)",
    "スカイパイレーツスポイル:真鍮": "蒼天街振興券 ×40 と交換(蒼天街のエニー)",
    バイカラージェム: "F.A.T.E.の報酬(漆黒以降のエリア)",
  };
  const curSource = (cur) => {
    if (/軍票$/.test(cur)) return "所属するグランドカンパニーの軍票。F.A.T.E.・ギルドリーヴ・ダンジョン、調達任務や希少品の納品などで獲得";
    if (TRIBE[cur]) return `${TRIBE[cur][0]}族の友好部族クエストの報酬(${TRIBE[cur][1]})`;
    return CUR_SRC[cur] || "入手先のデータなし";
  };

  const extraTags = (item) => (item.src.x || []).map((t) => `<span class="src-x">${esc(t)}</span>`).join("");

  /** 素材1つぶんの入手元ブロック。代表の種類は常に見せ、それ以外は折りたたむ */
  function sourceBlock(item) {
    const main = primaryKind(item);
    if (main === "m") {
      return `<div class="src"><div>${tag("m")}<span class="sub">マーケットボードなどで調達</span> ${extraTags(item)}</div></div>`;
    }
    const first = sourceLines(item, [main]);
    const rest = sourceLines(item, SRC_ORDER.filter((k) => k !== main));
    return `<div class="src">${first.map((l) => `<div>${l}</div>`).join("")}
      ${rest.length ? `<details class="src-more"><summary>ほかの入手方法 ${rest.length}件</summary>${rest.map((l) => `<div>${l}</div>`).join("")}</details>` : ""}
      ${extraTags(item) ? `<div class="src-xs">${extraTags(item)}</div>` : ""}
    </div>`;
  }

  // ---- レシピツリー ----
  const recipeMeta = (item, r) => {
    const others = item.recipes.filter((x) => x !== r).map((x) => CL_CRAFTS[x.craft].short);
    return `<span class="rc">${esc(CL_CRAFTS[r.craft].short)} Lv${r.lv}${"★".repeat(r.stars)}</span>${
      others.length ? `<span class="sub">(${others.map(esc).join("・")}でも可)</span>` : ""}`;
  };

  /** n = この経路で必要な個数。rootCraft = ルートを作るクラス(省略可) */
  function nodeHtml(id, n, isRoot, rootCraft) {
    const item = CL_ITEMS.get(id);
    const crafted = isCrafted(item, isRoot);
    const canCraft = item.recipes.length > 0;
    const toggle = canCraft && !isRoot
      ? `<span class="mode" role="group" aria-label="${esc(item.name)}の用意のしかた">
          <button type="button" data-act="buy" data-id="${id}" data-v="0" aria-pressed="${crafted}" title="レシピをさかのぼって自分で作る">作る</button>
          <button type="button" data-act="buy" data-id="${id}" data-v="1" aria-pressed="${!crafted}" title="作らずに買う・集める扱いにする">調達</button>
        </span>` : "";
    const head = `<span class="t-name">${esc(item.name)}</span>${cp(item.name)} <span class="t-n">×${num(n)}</span>`;

    if (!crafted) {
      return `<li class="t-leaf"><div class="t-row">${head}${toggle}</div>${sourceBlock(item)}</li>`;
    }
    const r = isRoot ? recipeFor(item, rootCraft) : recipeOf(item), times = Math.ceil(n / r.yield);
    const mats = r.ings.filter((g) => !CL_ITEMS.get(g.id).crystal);
    const crystals = r.ings.filter((g) => CL_ITEMS.get(g.id).crystal)
      .map((g) => `${esc(CL_ITEMS.get(g.id).name)} ×${num(g.n * times)}`).join(" ・ ");
    const yieldNote = r.yield > 1 ? `<span class="sub">1回で${r.yield}個 → ${times}回製作</span>` : "";
    // 製作できる素材が店売り・採集でも手に入るなら、近道として見せる
    const shortcut = !isRoot && primaryKind(item) !== "m"
      ? `<details class="src-more"><summary>作らずに入手する方法</summary>${sourceLines(item).map((l) => `<div>${l}</div>`).join("")}</details>` : "";
    return `<li class="t-craft">
      <details data-id="${id}" ${closed.has(id) ? "" : "open"}>
        <summary><span class="t-row">${head} ${recipeMeta(item, r)} ${yieldNote}${toggle}</span></summary>
        ${shortcut}
        <ul class="tree">
          ${mats.map((g) => nodeHtml(g.id, g.n * times, false)).join("")}
          ${crystals ? `<li class="t-crystal"><span class="src-tag c">クリスタル</span>${crystals}</li>` : ""}
        </ul>
      </details>
    </li>`;
  }

  // ---- 必要素材まとめ ----
  /** その種類の入手元の候補(sourceLines の行と同じ並び)のエリア。場所を持たない種類は空 */
  function zonesOf(item, k) {
    const s = item.src;
    if (k === "g") return s.g.slice(1).map((id) => CL_NODES.get(id).zone);
    if (k === "v") return s.v.slice(2).map((id) => CL_NPCS.get(id).zone);
    if (k === "t") return s.t.map((l) => (l[3] ? CL_NPCS.get(l[3]).zone : ""));
    if (k === "f") return s.f.slice(1).map((id) => CL_SPOTS.get(id).zone);
    if (k === "d") return s.d.slice(1).map((id) => CL_MOBS.get(id).zone);
    return [];
  }

  /**
   * 選んだ入手元の「場所」。key(エリアと座標)が同じなら同じ場所。name はそこにいるNPCや釣り場の名前。label は場所の見出し、detail は場所を除いた素材ごとの情報。
   * 座標を持たない種類(精選・IDなど)は null
   */
  function spotOf(item, k, pick) {
    const s = item.src;
    if (k === "g") {
      const n = CL_NODES.get(s.g[1 + pick]);
      const timed = n.timed ? ` <span class="timed">ET ${n.timed.times.map(etTime).join(" / ")} から${n.timed.minutes / 60}時間${n.timed.type ? `(${esc(n.timed.type)})` : ""}</span>` : "";
      const job = `<span class="job ${JOB_OF_KIND[n.kind]}">${esc(n.kind)}</span>`;
      // 採集方法が違えば別の採集場所なので、方法も鍵に入れる
      return { x: n.x, y: n.y, key: `${n.zone}|${n.kind}|${n.x}|${n.y}`, label: `${job} ${xy(n)}${aeth(n)}`, detail: `Lv${n.lv}${timed}` };
    }
    if (k === "v") {
      const p = CL_NPCS.get(s.v[2 + pick]);
      if (!p) return null;
      return { x: p.x, y: p.y, key: `${p.zone}|${p.x}|${p.y}`, name: p.name, label: `${xy(p)}${aeth(p)}`, detail: `<b>${num(s.v[0])}ギル</b>` };
    }
    if (k === "t") {
      const [cur, cost, gain, npcId] = s.t[pick];
      const p = npcId ? CL_NPCS.get(npcId) : null;
      if (!p) return null;
      return { x: p.x, y: p.y, key: `${p.zone}|${p.x}|${p.y}`, name: p.name, label: `${xy(p)}${aeth(p)}`, detail: `${esc(cur)} ×${cost} → ${gain}個` };
    }
    if (k === "f") {
      const p = CL_SPOTS.get(s.f[1 + pick]);
      return { x: p.x, y: p.y, key: `${p.zone}|${p.x}|${p.y}`, name: p.name, label: `${xy(p)}${aeth(p)}`, detail: "" };
    }
    if (k === "d") {
      const m = CL_MOBS.get(s.d[1 + pick]);
      if (!m || m.x == null) return null;
      // 敵ごとに場所が違うので、敵の名前も鍵に入れる
      return { x: m.x, y: m.y, key: `${m.zone}|${m.x}|${m.y}|${m.name}`, name: m.name, label: `${xy(m)}${aeth(m)}`, detail: "" };
    }
    return null;
  }

  /**
   * 製作の順番。list は材料が先に来る順(どれも、自分の材料になる工程より後ろ)。
   * 「いま作れる工程」の中から同じクラスのものを続けて選び、クラスを替えるときは、替えた先でいちばん長く続けられるクラスにする
   */
  function craftOrder(list) {
    const ids = new Set(list.map((s) => s.item.id));
    const deps = list.map((s) => s.r.ings.map((g) => g.id).filter((id) => id !== s.item.id && ids.has(id)));
    const left = new Set(list.map((_, i) => i)), doneIds = new Map(); // id → その品目の残り工程数
    for (const s of list) doneIds.set(s.item.id, (doneIds.get(s.item.id) || 0) + 1);
    const ready = (i, pending) => deps[i].every((id) => !pending.get(id));
    // クラス c のまま続けて作れる工程を順に取り出す
    const run = (c) => {
      const pending = new Map(doneIds), rest = new Set(left), out = [];
      for (let moved = true; moved;) {
        moved = false;
        for (const i of rest) {
          if (list[i].r.craft !== c || !ready(i, pending)) continue;
          out.push(i); rest.delete(i); pending.set(list[i].item.id, pending.get(list[i].item.id) - 1); moved = true;
        }
      }
      return out;
    };
    const out = [];
    while (left.size) {
      let best = null;
      for (const c of new Set([...left].map((i) => list[i].r.craft))) {
        const r = run(c);
        if (r.length && (!best || r.length > best.length)) best = r;
      }
      if (!best) { for (const i of left) out.push(list[i]); break; } // 念のため(循環はないはず)
      for (const i of best) { out.push(list[i]); left.delete(i); doneIds.set(list[i].item.id, doneIds.get(list[i].item.id) - 1); }
    }
    return out;
  }

  function summaryHtml(roots) {
    const t = totals(roots);
    // 作成済みの工程ぶんを引いた残り。中間素材をたどって数え直すので、親子の両方にチェックがあっても二重には引かない
    const tr = totals(roots, true);
    const remN = new Map([...tr.leaves, ...tr.crystals].map((x) => [x.item.id, x.n]));
    const remCraft = new Map(tr.crafts.map((x) => [`${x.item.id}-${x.r.craft}`, x.n]));
    const left = (item) => remN.get(item.id) || 0;
    const off = (item) => left(item) === 0; // もう集めなくてよい
    const OFF = '<span class="also off">作成済みのため不要</span>';
    const part = (l, n) => `×${num(l)} <span class="sub">(作成済みぶんを除く ・ 全体 ×${num(n)})</span>`;
    const qty = (item, n) => { const l = left(item); return l === n ? `×${num(n)}` : l === 0 ? `×${num(n)} ${OFF}` : part(l, n); };
    // 入手元の候補が複数ある素材は、ほかの素材と同じエリアで済む候補を選ぶ。
    // まず候補に挙がる回数をエリアごとに数え、いちばん多いエリアの候補を採る(同数なら先頭 = 従来どおり)
    // 店で買えて、ギャザラーでも採れる(採集・釣り)素材は、店売りと採集の両方の表に出す。
    // チェックは素材ごとなので、どちらで付けても両方に反映される
    const leaves = t.leaves.flatMap((l) => {
      const src = l.item.src, kinds = new Set([primaryKind(l.item)]);
      // 敵のドロップも同じ扱い。交換で手に入る素材も、店売りと同じように自力で取れる側の表にも出す
      // (採集が代表の素材に交換の行を足すことはしない。交換はもともと交換の表に出ていたものだけ)
      const base = src.v ? "v" : kinds.has("t") ? "t" : null;
      const self = ["g", "f", "d"].filter((g) => src[g]);
      if (base && self.length) { kinds.add(base); for (const g of self) kinds.add(g); }
      const both = kinds.size > 1;
      return [...kinds].flatMap((k) => {
        const row = { ...l, k, both, base: both ? base : null, self, zones: k === "m" ? [] : zonesOf(l.item, k) };
        // 採集場所が時限(未知・刻限など)しかなく、複数あるものは、出現時刻が違うので全部の場所を出す
        const nodes = k === "g" ? src.g.slice(1).map((id) => CL_NODES.get(id)) : [];
        if (nodes.length > 1 && nodes.every((n) => n.timed)) return nodes.map((n, i) => ({ ...row, zones: [n.zone], fix: i, alts: nodes.length }));
        return [row];
      });
    });
    const zoneCount = new Map();
    for (const l of leaves) for (const z of new Set(l.zones)) if (z) zoneCount.set(z, (zoneCount.get(z) || 0) + 1);
    for (const l of leaves) {
      l.pick = 0;
      l.zones.forEach((z, i) => { if ((zoneCount.get(z) || 0) > (zoneCount.get(l.zones[l.pick]) || 0)) l.pick = i; });
      l.zone = l.zones[l.pick] || "";
      if (l.fix != null) l.pick = l.fix;
    }
    const groups = new Map();
    for (const l of leaves) {
      if (!groups.has(l.k)) groups.set(l.k, []);
      groups.get(l.k).push(l);
    }
    let cost = 0, haveN = t.leaves.filter((l) => have.has(l.item.id)).length;
    const rows = [...SRC_ORDER, "m"].filter((k) => groups.has(k)).map((k) => {
      // 同じエリアの素材を並べる。素材の多いエリアから順に。その中で、同じ場所(同じNPC・同じ座標)のものも隣に寄せる
      const inZone = new Map(), inSpot = new Map(), spotNames = new Map();
      for (const l of groups.get(k)) {
        l.spot = spotOf(l.item, k, l.pick);
        inZone.set(l.zone, (inZone.get(l.zone) || 0) + 1);
        if (!l.spot) continue;
        inSpot.set(l.spot.key, (inSpot.get(l.spot.key) || 0) + 1);
        // 同じ座標に別のNPCが立っていることがある(ギルドの販売員など)。名前は見出しに並べる
        if (!spotNames.has(l.spot.key)) spotNames.set(l.spot.key, new Set());
        if (l.spot.name) spotNames.get(l.spot.key).add(l.spot.name);
      }
      const spotN = (l) => (l.spot ? inSpot.get(l.spot.key) : 0);
      // 並び順: エリアは地方順(ラノシア → 黒衣森 → ザナラーン → …)。
      // エリアの中では最寄りのエーテライトごとに寄せ、そのエーテライトから近い場所を先に出す(座標のないものは最後)
      for (const l of groups.get(k)) l.ae = l.spot ? aethOf({ zone: l.zone, x: l.spot.x, y: l.spot.y }) : null;
      const zr = (z) => (z === "" ? Infinity : ZONE_RANK[z] ?? 1e9);
      const list = groups.get(k).sort((a, b) =>
        zr(a.zone) - zr(b.zone) || a.zone.localeCompare(b.zone, "ja")
        || !a.spot - !b.spot
        || (a.ae ? a.ae.order : 999) - (b.ae ? b.ae.order : 999) || (a.ae ? a.ae.d : 0) - (b.ae ? b.ae.d : 0)
        || (a.spot ? a.spot.key : "").localeCompare(b.spot ? b.spot.key : "") || a.item.id - b.item.id);
      let lastZone = null, lastSpot = null;
      const curNeed = new Map(); // 交換元 → 必要数(チェック済みの素材は除く)
      const body = list.map((l) => {
          const { item, n, zone, pick, spot } = l;
          if (k === "t") {
            const [cur, c, gain] = item.src.t[pick] || item.src.t[0];
            curNeed.set(cur, (curNeed.get(cur) || 0) + (have.has(item.id) ? 0 : Math.ceil(left(item) / gain) * c));
          }
          const shared = !!spot; // 座標のある入手元は、1種だけでも「場所の見出し → 素材」の順にそろえる
          let where = k === "m" ? '<span class="sub">マーケットボードなど</span>'
            : shared ? `${spot.detail}${spotNames.get(spot.key).size > 1 ? ` <span class="sub">${esc(spot.name)}</span>` : ""}`
            : (sourceLines(item, [k])[pick] || "").replace(/^<span class="src-tag[^>]*>[^<]*<\/span>/, "");
          const chk = have.has(item.id), got = chk || off(item);
          if (l.both && k !== l.base) {
            where = `${l.base === "v" ? `<span class="also v">店売り ${num(item.src.v[0])}ギル</span>`
              : `<span class="also t">交換 ${esc(item.src.t[0][0])} ×${item.src.t[0][1]}${item.src.t[0][2] > 1 ? ` → ${item.src.t[0][2]}個` : ""}</span>`} ${where}`;
          }
          if (l.both && k === l.base) where = `${where} <span class="also">${l.self.map((g) => SRC_LABEL[g]).join("・")}でも入手可</span>`;
          if (l.alts) where = `${where} <span class="also">${l.alts}か所のどこでも可</span>`;
          if (k === "v") { if (!got) cost += item.src.v[0] * left(item); where = `<span class="sub">計${num(item.src.v[0] * left(item))}ギル</span> ${where}`; }
          let head = zone && zone !== lastZone ? `<div class="sum-zone">${esc(zone)}${inZone.get(zone) > 1 ? ` <span class="sub">${inZone.get(zone)}種</span>` : ""}</div>` : "";
          const spotKey = shared ? spot.key : null;
          if (shared && spotKey !== lastSpot) head += `<div class="sum-spot">${[...spotNames.get(spot.key)].map(esc).join("・")} ${spot.label}${spotN(l) > 1 ? ` <span class="sub">${spotN(l)}種</span>` : ""}</div>`;
          lastZone = zone; lastSpot = spotKey;
          return `${head}<div class="sum-row${got ? " got" : ""}"><label class="sum-check"><input type="checkbox" data-have="${item.id}"${chk ? " checked" : ""}> <b>${esc(item.name)}</b>${cp(item.name)} ${qty(item, n)}</label><div class="sum-where">${where}</div></div>`;
        }).join("");
      const curs = [...curNeed].map(([cur, need]) =>
        `<div class="sum-cur"><b>${esc(cur)}</b>${need ? ` ×${num(need)}` : ""} <span class="sub">${esc(curSource(cur))}</span></div>`).join("");
      return `<div class="sum-group">
        <h4>${tag(k)} <span class="sub">${new Set(list.map((l) => l.item.id)).size}種</span></h4>
        ${body}
        ${curs ? `<div class="sum-curs"><div class="sum-curs-h">交換元の入手先 <span class="sub">必要数は、ここに並んでいる交換をすべて使う場合</span></div>${curs}</div>` : ""}
      </div>`;
    }).join("");

    // 製作は素材側から順に(材料になるものを先に作る)。その範囲で、クラスチェンジがなるべく少なくなるように並べる
    // HQ で納品するルート(roots の hq)は、工程に HQ の印を付ける
    const hqN = new Map();
    for (const r of roots) if (r.hq) hqN.set(r.id, (hqN.get(r.id) || 0) + r.n);
    // 同じ品質でそろえて納品するルート(roots の sq)。クエストごとにそろえるので、個数はクエスト単位で並べる
    const sqN = new Map();
    for (const r of roots) if (r.sq) sqN.set(r.id, [...(sqN.get(r.id) || []), r.n]);
    const sqBadge = (item, n) => { const a = sqN.get(item.id); if (!a) return ""; const sum = a.reduce((x, y) => x + y, 0); return ` <span class="q-badge sq" title="NQとHQは別のスタックになるので、納品する個数ぶんを全部NQか全部HQでそろえます">${a.length === 1 && sum === n ? "全部NQか全部HQでそろえる" : `${a.map((x) => `${num(x)}個`).join("・")}ずつ品質をそろえる`}</span>`; };
    let madeN = 0, lastCraft = -1, changes = -1;
    const steps = craftOrder([...t.crafts].reverse()).map(({ item, r, n, times }) => {
      const key = `${item.id}-${r.craft}`, chk = made.has(key), rn = chk ? n : remCraft.get(key) || 0, got = chk || rn === 0;
      if (chk) madeN++;
      const start = r.craft !== lastCraft;
      if (start) changes++;
      lastCraft = r.craft;
      return `${start ? `<li class="step-class"><span class="src-tag c">${esc(CL_CRAFTS[r.craft].label)}</span></li>` : ""}<li class="${got ? "got" : ""}"><label class="sum-check"><input type="checkbox" data-made="${key}"${chk ? " checked" : ""}> <b>${esc(item.name)}</b> ${rn === n ? `×${num(n)}` : rn === 0 ? `×${num(n)} ${OFF}` : part(rn, n)}</label>${cp(item.name)}${hqN.has(item.id) ? ` <span class="q-badge hq" title="HQ品を納品するクエストがあります">${hqN.get(item.id) < n ? `うち${num(hqN.get(item.id))}個はHQ` : "HQ"}</span>` : ""}${sqBadge(item, n)} <span class="sub">${esc(CL_CRAFTS[r.craft].short)} Lv${r.lv}${"★".repeat(r.stars)}${
        r.yield > 1 ? ` ・ ${times}回製作(1回${r.yield}個)` : ""}</span></li>`;
    }).join("");
    const crystals = t.crystals.map(({ item, n }) => {
      // クリスタル類はチェックを付けない(数だけ見せる)
      return `<span class="sum-crystal${off(item) ? " got" : ""}">${esc(item.name)} ${qty(item, n)}</span>`;
    }).join("");
    const total = t.leaves.length;

    // 時限の採集場所(未知・刻限など)は、出現時刻の早い順の表にもまとめる
    const check = (item, n) => { const chk = have.has(item.id), got = chk || off(item); return `<label class="sum-check${got ? " got" : ""}"><input type="checkbox" data-have="${item.id}"${chk ? " checked" : ""}> <b>${esc(item.name)}</b> ${qty(item, n)}</label>${cp(item.name)}`; };
    const timedRows = leaves.filter((l) => l.k === "g").map((l) => ({ ...l, node: CL_NODES.get(l.item.src.g[1 + l.pick]) })).filter((l) => l.node.timed)
      .sort((a, b) => Math.min(...a.node.timed.times) - Math.min(...b.node.timed.times) || a.zone.localeCompare(b.zone, "ja") || a.item.id - b.item.id)
      .map(({ item, n, node }) => `<tr class="${have.has(item.id) || off(item) ? "got" : ""}">
        <td class="timed">ET ${node.timed.times.map(etTime).join(" / ")}</td>
        <td>${node.timed.minutes / 60}時間${node.timed.type ? ` ・ ${esc(node.timed.type)}` : ""}</td>
        <td>${check(item, n)}</td>
        <td><span class="job ${JOB_OF_KIND[node.kind]}">${esc(node.kind)}</span> Lv${node.lv} ${esc(node.zone)} ${xy(node)}${aeth(node)}</td>
      </tr>`).join("");

    // 持ち物と見比べる用: 名前とチェックだけを、所持品を整頓したときの並び(item.so)で並べる。クリスタルは別タブなので最後
    // チェック済み(線で消す)と、作成済みで不要(線は引かず「不要」の印)は見分けられるようにする
    const invCheck = ({ item, n }) => {
      const chk = have.has(item.id), no = !chk && off(item);
      return `<label class="sum-check${chk ? " got" : no ? " off" : ""}" title="${off(item) ? "作成済みのため不要" : `×${num(left(item))}`}"><input type="checkbox" data-have="${item.id}"${chk ? " checked" : ""}> ${esc(item.name)}${no ? ' <span class="also off">不要</span>' : ` <span class="inv-n">×${num(left(item))}</span>`}</label>`;
    };
    const so = (x) => (x.item.so == null ? 1e9 : x.item.so);
    const invLeaves = [...t.leaves].sort((a, b) => so(a) - so(b) || a.item.id - b.item.id);
    const inv = invLeaves.length ? `<details class="sum-fold inv-fold" data-fold="inv"${opts.invOpen && opts.invOpen() ? " open" : ""}>
    <summary>持ち物チェック用の一覧 <span class="sub">名前と個数 ・ 所持品を整頓したときの並び順 ・ クリックで表示/非表示</span></summary>
    <div class="route inv">
      ${invLeaves.length ? `<div class="inv-list">${invLeaves.map(invCheck).join("")}</div>` : ""}
    </div>
    </details>` : "";

    return `<details class="sum-fold" data-fold="sum"${opts.folded && opts.folded() ? "" : " open"}>
    <summary>素材の一覧 <span class="sub">チェック済み ${haveN} / ${total}種 ・ クリックで表示/非表示</span></summary>
    <div class="route sum">
      ${rows}
      ${timedRows ? `<div class="sum-group"><h4><span class="src-tag g">時限の採集</span> <span class="sub">出現時刻(ET)の早い順 ・ 上の採集の表にも載っています</span></h4>
        <div class="sum-timed-wrap"><table class="sum-timed"><thead><tr><th>出現</th><th>長さ</th><th>素材</th><th>場所</th></tr></thead><tbody>${timedRows}</tbody></table></div></div>` : ""}
      ${crystals ? `<div class="sum-group"><h4><span class="src-tag c">クリスタル</span></h4><div class="sum-row one"><div class="sum-crystals">${crystals}</div></div></div>` : ""}
      ${cost ? `<div class="sum-group sum-cost">店売りの素材代 ${haveN ? "残り" : "合計"} <b>${num(cost)}ギル</b></div>` : ""}
      <div class="sum-group sum-have"><span class="sub">足りている素材にチェックを付けられます</span> <span>チェック済み <b>${haveN}</b> / ${total}種</span>${haveN ? ' <button type="button" class="ghost" data-act="have-clear">チェックをすべて外す</button>' : ""}</div>
    </div>
    </details>
    ${inv}
    ${t.crafts.length ? `<h3 class="cl-h3">製作の順番 <span class="hint">素材から順に ${t.crafts.length}工程 ・ クラスチェンジ ${Math.max(changes, 0)}回 ・ 作り終えたものにチェック</span></h3>
    <ol class="steps">${steps}</ol>
    <div class="sum-have steps-have"><span>作成済み <b>${madeN}</b> / ${t.crafts.length}工程</span>${madeN ? ' <button type="button" class="ghost" data-act="made-clear">チェックをすべて外す</button>' : ""}</div>` : ""}`;
  }

  return { esc, num, totals, nodeHtml, summaryHtml, recipeOf };
};

if (typeof module !== "undefined") module.exports = { CLTree };

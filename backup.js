// 記録の引っ越し(使い方ページ)。このサイトが localStorage に保存している記録を、文字列やファイルに書き出して別のブラウザで読み込む。
// 外部には何も送らない。読み込むのは下の KEYS にあるものだけで、中身の検査は各ページが開くときに行う。
(() => {
  const APP = "ff14-gatherer-helper";
  const KEYS = {
    "ff14-gatherer-helper:v1": "収集品(ギャザラー)の絞り込み",
    "ff14-gatherer-helper:collect:v1": "収集品(クラフター)",
    "ff14-gatherer-helper:custom:v1": "お得意様取引(納品回数・満足度ランク)",
    "ff14-gatherer-helper:crafter:v1": "お得意様(クラフター)の表示設定",
    "ff14-gatherer-helper:quest:v1": "クラスクエスト",
    "ff14-gatherer-helper:tribe:v1": "友好部族クエスト",
    "ff14-gatherer-helper:search:v1": "アイテム検索",
    "ff14-gatherer-helper:list:v1": "作りたいものリスト",
  };
  const $ = (id) => document.getElementById(id);
  const say = (id, text, bad) => { const el = $(id); el.textContent = text; el.classList.toggle("bad", !!bad); };

  function collect() {
    const data = {};
    for (const k of Object.keys(KEYS)) {
      let v = null;
      try { v = localStorage.getItem(k); } catch (_) { /* 読めなければ無いものとして扱う */ }
      if (v != null) data[k] = v;
    }
    return data;
  }

  // ---- 書き出し ----
  $("bkExport").addEventListener("click", () => {
    const data = collect(), n = Object.keys(data).length;
    if (!n) { $("bkOut").value = ""; say("bkOutMsg", "このブラウザには、まだ記録がありません。", true); return; }
    $("bkOut").value = JSON.stringify({ app: APP, version: 1, exported: new Date().toISOString(), data });
    say("bkOutMsg", `書き出しました(${Object.keys(data).map((k) => KEYS[k]).join("、")})。下の文字列をコピーするか、ファイルに保存してください。`);
  });
  $("bkCopy").addEventListener("click", async () => {
    const t = $("bkOut").value;
    if (!t) { say("bkOutMsg", "先に「記録を書き出す」を押してください。", true); return; }
    try { await navigator.clipboard.writeText(t); say("bkOutMsg", "コピーしました。"); }
    catch (_) { $("bkOut").select(); say("bkOutMsg", "自動でコピーできませんでした。文字列を選択したので、そのままコピーしてください。", true); }
  });
  $("bkSave").addEventListener("click", () => {
    const t = $("bkOut").value;
    if (!t) { say("bkOutMsg", "先に「記録を書き出す」を押してください。", true); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([t], { type: "application/json" }));
    a.download = `gathercraft-helper-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("bkOutMsg", "ファイルに保存しました。");
  });

  // ---- 読み込み ----
  /** 文字列を検査して { key: value文字列 } を返す。だめなら理由を投げる */
  function parse(text) {
    let o;
    try { o = JSON.parse(text); } catch (_) { throw new Error("文字列が途中で切れているか、このサイトの記録ではありません。"); }
    if (!o || o.app !== APP || !o.data || typeof o.data !== "object") throw new Error("このサイトで書き出した記録ではありません。");
    const data = {};
    for (const k of Object.keys(KEYS)) {
      const v = o.data[k];
      if (typeof v !== "string") continue;
      try { JSON.parse(v); } catch (_) { continue; } // 壊れている項目は読み込まない
      data[k] = v;
    }
    if (!Object.keys(data).length) throw new Error("読み込める記録が入っていません。");
    return data;
  }
  $("bkFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $("bkIn").value = await f.text();
    say("bkInMsg", `「${f.name}」を読みました。「このブラウザに読み込む」を押すと反映します。`);
  });
  $("bkImport").addEventListener("click", () => {
    let data;
    try { data = parse($("bkIn").value.trim()); } catch (err) { say("bkInMsg", err.message, true); return; }
    const names = Object.keys(data).map((k) => KEYS[k]);
    const had = Object.keys(collect()).length > 0;
    if (had && !confirm(`このブラウザの記録を、読み込む内容で置き換えます。\n対象: ${names.join("、")}\n\nよろしいですか?`)) return;
    try { for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v); }
    catch (_) { say("bkInMsg", "このブラウザには保存できませんでした(シークレットウィンドウや保存の制限など)。", true); return; }
    say("bkInMsg", `読み込みました(${names.join("、")})。各ページを開くと反映されています。`);
  });
})();

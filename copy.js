// アイテム名のコピー。全ページ共通。cpBtn(名前) が名前の横に置く小さなボタンの HTML を返す。
// クリックはここでまとめて受け、ページ側の処理(開閉・チェック・選択)には渡さない。
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  window.cpBtn = (name) =>
    `<button type="button" class="cp" data-copy="${esc(name)}" title="「${esc(name)}」をコピー" aria-label="「${esc(name)}」をコピー"></button>`;

  // 古い環境や許可のない環境では、選択してコピーする方法に切り替える
  const fallback = (text) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  };
  const copy = (text) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => fallback(text));
    }
    return Promise.resolve(fallback(text));
  };

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("button[data-copy]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const name = b.dataset.copy;
    copy(name).then((ok) => {
      b.classList.toggle("ok", ok);
      b.classList.toggle("ng", !ok);
      b.title = ok ? "コピーしました" : "コピーできませんでした";
      clearTimeout(b._t);
      b._t = setTimeout(() => { b.classList.remove("ok", "ng"); b.title = `「${name}」をコピー`; }, 1500);
    });
  }, true);
})();

// ライト / ダークの切り替え。全ページ共通で、<head> の中で読み込む(描画の前に色を決めて、ちらつきを防ぐ)。
// 保存していなければ端末の設定(prefers-color-scheme)に合わせる。
(() => {
  const KEY = "ff14-gatherer-helper:theme";
  const root = document.documentElement;
  const saved = () => { try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; } catch (_) { return null; } };
  const system = () => (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  const current = () => saved() || system();
  const apply = () => { root.dataset.theme = current(); };
  apply();

  const label = (btn) => {
    const light = current() === "light";
    btn.textContent = light ? "🌙 ダーク" : "☀ ライト";
    btn.title = light ? "ダークモードに切り替え" : "ライトモードに切り替え";
    btn.setAttribute("aria-label", btn.title);
  };
  const mount = () => {
    const nav = document.querySelector(".nav");
    if (!nav || nav.querySelector(".theme-toggle")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "theme-toggle";
    label(btn);
    btn.addEventListener("click", () => {
      const next = current() === "light" ? "dark" : "light";
      try { localStorage.setItem(KEY, next); } catch (_) { /* 保存できなくても、このページでは切り替える */ root.dataset.theme = next; label(btn); return; }
      apply();
      label(btn);
    });
    nav.appendChild(btn);
    // 別のタブで切り替えたら、こちらにも反映する
    window.addEventListener("storage", (e) => { if (e.key === KEY) { apply(); label(btn); } });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();

// Official RuleFlow Studio mark and palette. Persist only the theme preference.
const key = "ruleflow.playground.theme";
function setTheme(theme) {
  const light = theme === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  document.querySelectorAll(".brand-logo").forEach(img => {
    img.src = new URL(light ? "./logo-symbol-color-light.svg" : "./logo-symbol-color-dark.svg", import.meta.url);
  });
  const button = document.getElementById("theme-toggle");
  if (button) button.textContent = light ? "Dark theme" : "Light theme";
  try { localStorage.setItem(key, light ? "light" : "dark"); } catch { /* storage optional */ }
}
let initial = "dark";
try { initial = localStorage.getItem(key) || "dark"; } catch { /* storage optional */ }
setTheme(initial);
document.getElementById("theme-toggle")?.addEventListener("click", () =>
  setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));

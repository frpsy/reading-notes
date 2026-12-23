// 글자 크기·접은 묶음을 기기에 기억합니다. 저장소를 못 써도 화면은 동작합니다.
import { state } from "./state.js?v=102";
import { FONT_SCALE, clampFontScale, stepFontScale } from "./core.js?v=102";

// 글자 크기: 화면 전체 글자(rem)가 html 글자 크기에 비례하므로 배율만 바꿉니다. index.html 의 짧은 스크립트가 첫 화면 전에 같은 값을 적용합니다.
var curScale = FONT_SCALE.def;
function getFontScale() { try { return clampFontScale(localStorage.getItem("chaekgalpi-fontscale")); } catch (e) { return FONT_SCALE.def; } }
function applyFontScale(pct) {
  if (pct === FONT_SCALE.def) document.documentElement.style.removeProperty("font-size"); else document.documentElement.style.fontSize = pct + "%";
  var val = document.getElementById("fs-val"), down = document.getElementById("fs-down"), up = document.getElementById("fs-up"), reset = document.getElementById("fs-reset");
  if (val) val.textContent = pct + "%";
  if (down) down.disabled = pct <= FONT_SCALE.min;
  if (up) up.disabled = pct >= FONT_SCALE.max;
  if (reset) reset.disabled = pct === FONT_SCALE.def;
}
function setFontScale(pct) {
  curScale = clampFontScale(pct);
  try { if (curScale === FONT_SCALE.def) localStorage.removeItem("chaekgalpi-fontscale"); else localStorage.setItem("chaekgalpi-fontscale", String(curScale)); } catch (e) { /* 무시 */ }
  applyFontScale(curScale);
}
export function fontScaleState() { return { pct: curScale, atMin: curScale <= FONT_SCALE.min, atMax: curScale >= FONT_SCALE.max, isDefault: curScale === FONT_SCALE.def }; }

export function loadFolded() {
  try { return new Set(JSON.parse(localStorage.getItem("chaekgalpi-fold") || "[]")); } catch (e) { return new Set(); }
}
export function saveFolded() {
  try { localStorage.setItem("chaekgalpi-fold", JSON.stringify(Array.from(state.ui.folded))); } catch (e) { /* 무시 */ }
}

export function initPrefs() {
  state.ui.folded = loadFolded();
  curScale = getFontScale();
  applyFontScale(curScale);
  document.addEventListener("click", function (event) {
    if (event.target.closest("#fs-down")) { setFontScale(stepFontScale(curScale, -1)); return; }
    if (event.target.closest("#fs-up")) { setFontScale(stepFontScale(curScale, 1)); return; }
    if (event.target.closest("#fs-reset")) { setFontScale(FONT_SCALE.def); document.getElementById("fs-up").focus({ preventScroll: true }); } // 누른 단추가 사라지므로 초점을 옮깁니다.
  });
  // 다크 모드를 없애기 전에 저장해 둔 테마 값을 치웁니다.
  try { localStorage.removeItem("chaekgalpi-theme"); } catch (e) { /* 무시 */ }
}

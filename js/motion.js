// 움직임: 시작 화면을 걷고, 누른 결과가 어디서 어떻게 바뀌었는지 짧게 보여 줍니다.
// 화면을 먼저 다 그린 뒤 그 위에 덧입히기만 하므로 기록·초점·스크롤에는 손대지 않고, 도중에 눌러도 바로 반응합니다.
var EASE = "cubic-bezier(.22,.8,.24,1)", SPRING = "cubic-bezier(.3,1.5,.5,1)";
export function still() { return !Element.prototype.animate || matchMedia("(prefers-reduced-motion: reduce)").matches; }
function run(el, frames, ms, opt) { return el && el.animate(frames, Object.assign({ duration: ms, easing: EASE }, opt)); }

/* ---------- 시작 화면 ---------- */
var SPLASH_MS = 1100; // R 모양이 다 펼쳐지는 시간. 앱을 새로 켰을 때만 기다리고, 새로고침 때는 준비되는 대로 걷습니다.
var leaving = false;
export function splashDone(view) {
  var el = document.getElementById("splash");
  if (!el || leaving) return;
  leaving = true;
  var again = false;
  try { again = !!sessionStorage.getItem("chaekgalpi-opened"); sessionStorage.setItem("chaekgalpi-opened", "1"); } catch (e) { /* 무시 */ }
  if (still()) { el.remove(); return; }
  setTimeout(function () {
    enter(view);
    el.style.pointerEvents = "none";
    run(el, { opacity: [1, 0] }, 260, { fill: "forwards" });
    run(el.querySelector(".sp-r"), { scale: [1, 1.12] }, 260, { fill: "forwards" });
    setTimeout(function () { el.remove(); }, 280);
  }, again ? 0 : Math.max(0, SPLASH_MS - performance.now()));
}

/* ---------- 화면 이동 ---------- */
var MOVING = ".cover.full, .cover.lg, .t-book .cover, a.book .cover";
function coverIn(root, href) {
  // 표지가 있는 링크를 찾습니다. 책 화면의 표지는 링크가 아니므로 머리말에서 찾습니다.
  if (href) return Array.from(root.querySelectorAll("a[href]")).filter(function (a) { return a.getAttribute("href") === href; }).map(function (a) { return a.querySelector(".cover"); }).filter(Boolean)[0] || null;
  return root.querySelector(".head > .cover");
}
var from = null; // 이동 직전 표지의 자리
export function rememberCover(link, view) {
  from = null;
  if (still()) return;
  var opening = /^#book-/.test(link.getAttribute("href")), c = opening ? link.querySelector(MOVING) : view.querySelector(".head > .cover");
  if (c) from = { rect: c.getBoundingClientRect(), back: opening ? null : location.hash, t: performance.now() };
}
// 화면이 바뀌면 내용이 살짝 떠오르고, 누른 표지는 제자리에서 다음 화면의 표지 자리로 옮겨 갑니다.
// 밀어서 넘긴 화면은 손가락이 가던 방향을 이어 옆에서 들어옵니다(1 오른쪽에서, -1 왼쪽에서).
var side = 0;
export function slideFrom(dir) { side = dir; }
export function enter(view) {
  var f = from, d = side; from = null; side = 0;
  if (d) {
    var root = document.documentElement;
    view.style.translate = "";
    if (still()) { root.classList.remove("swiping"); return; }
    view.animate({ opacity: [0, 1], translate: [d * Math.min(innerWidth * .35, 160) + "px 0", "0 0"] }, { duration: 300, easing: EASE }).onfinish = function () { root.classList.remove("swiping"); };
    return;
  }
  if (still()) return;
  var c = f && performance.now() - f.t < 800 ? coverIn(view, f.back) : null, r = c && c.getBoundingClientRect();
  if (r && (!r.width || r.bottom < 0 || r.top > innerHeight)) c = null;
  var plain = view.dataset.screen === "form"; // 아래에 붙는 저장 단추가 흔들리지 않게 밝기만 바꿉니다.
  Array.from(view.children).slice(0, 8).forEach(function (el, i) {
    if (c && el.contains(c)) return;
    run(el, plain ? { opacity: [0, 1] } : { opacity: [0, 1], translate: ["0 10px", "0 0"] }, 280, { delay: Math.min(i, 5) * 25, fill: "backwards" });
  });
  if (!c) return;
  var o = f.rect;
  run(c, { transform: ["translate(" + (o.left - r.left) + "px," + (o.top - r.top) + "px) scale(" + o.width / r.width + "," + o.height / r.height + ")", "none"], transformOrigin: ["0 0", "0 0"], zIndex: [5, 5] }, 380);
  var rest = c.closest(".head") ? Array.from(c.parentElement.children) : Array.from(view.querySelectorAll(".tile"));
  rest.forEach(function (el) { if (!el.contains(c)) run(el, { opacity: [0, 1] }, 300, { delay: 80, fill: "backwards" }); });
}

/* ---------- 누른 결과 ---------- */
var pctOf = function (view) { return view.querySelector(".reading-progress .prog b"); };
// 퍼센트 숫자를 막대와 같은 박자로 셉니다. 막대의 움직임이 끝나거나 멈추면 바로 마지막 값을 적습니다.
function count(el, a, b, anim) {
  if (!el || !anim || !(a >= 0) || a === b) return;
  (function step() {
    var p = anim.playState === "running" ? anim.effect.getComputedTiming().progress : 1;
    el.textContent = Math.round(p == null || p >= 1 ? b : a + (b - a) * p) + "%";
    if (p != null && p < 1) requestAnimationFrame(step);
  })();
}
// 고른 탭의 흰 바탕을 앞서 고른 탭 자리에서 밀어 옵니다.
export function slideTab(tab, old) {
  var now = tab && tab.getBoundingClientRect();
  if (still() || !now || !old || now.left === old.left) return false;
  run(tab, { translate: [old.left - now.left + "px 0", "0 0"] }, 300, { pseudoElement: "::before" });
  return true;
}
// 지운 메모 칸은 있던 자리에서 접히고, 되돌리면 그 자리에서 펼쳐집니다. 접히는 동안 보이는 것은 누를 수 없는 그림자입니다.
function foldAway(row, was) {
  if (!row) return;
  var tpl = document.createElement("template"); tpl.innerHTML = was.html;
  var ghost = tpl.content.firstElementChild;
  ghost.inert = true; ghost.setAttribute("aria-hidden", "true"); ghost.classList.add("ghost");
  ghost.querySelectorAll("[data-act]").forEach(function (el) { el.removeAttribute("data-act"); });
  ghost.querySelector("textarea").value = was.text;
  row.after(ghost);
  run(ghost, { height: [was.h + "px", "0px"], minHeight: ["0px", "0px"], paddingBlock: [getComputedStyle(ghost).paddingBlock, "0px"], opacity: [1, 0] }, 280).onfinish = function () { ghost.remove(); };
}
export function unfold(el) {
  if (!el || still()) return;
  var s = getComputedStyle(el);
  run(el, { height: ["0px", el.offsetHeight + "px"], paddingBlock: ["0px", s.paddingBlock], marginTop: ["0px", s.marginTop], opacity: [0, 1], overflow: ["hidden", "hidden"], boxSizing: ["border-box", "border-box"] }, 300);
}
// 누르기 전 모습을 적어 두었다가, 다시 그린 뒤 달라진 곳만 움직입니다.
export function before(act, el, view) {
  if (still()) return null;
  var bar = view.querySelector('[role="progressbar"] > i'), tab = view.querySelector('.tab[aria-pressed="true"]');
  var pct = pctOf(view), memo = act === "memodel" && el.closest(".memo-row");
  return { act: act, pct: pct && parseInt(pct.textContent, 10), memo: memo && { html: memo.outerHTML, text: memo.querySelector("textarea").value, h: memo.offsetHeight }, i: el.dataset.i, key: el.dataset.key, v: el.dataset.v, bar: bar && bar.style.width, tab: tab && tab.getBoundingClientRect(),
    left: view.querySelectorAll('.t-row[aria-checked="false"]').length, open: !!view.querySelector(".done-banner"), met: !!view.querySelector(".t-head .met"),
    i2: act === "nextdone" ? (view.querySelector(".ch.next .chk") || { dataset: {} }).dataset.i : null };
}
function pop(box) {
  if (!box) return;
  run(box, { scale: [.7, 1.12, 1] }, 340, { easing: "ease-out" });
  run(box, { boxShadow: ["0 0 0 0 rgb(44 53 99 / .35)", "0 0 0 12px rgb(44 53 99 / 0)"] }, 460);
  run(box.querySelector("path"), { strokeDasharray: ["0 24", "24 24"] }, 260, { delay: 60, fill: "backwards" });
  if (navigator.vibrate) navigator.vibrate(8); // 지원하는 기기(안드로이드)에서만 가볍게 떨립니다.
}
function rise(els, y) {
  Array.from(els).slice(0, 12).forEach(function (el, i) { run(el, { opacity: [0, 1], translate: ["0 " + (y || 12) + "px", "0 0"] }, 300, { delay: i * 30, fill: "backwards" }); });
}
export function after(was, view) {
  if (!was) return;
  var act = was.act;
  if (act === "today-check") {
    var row = view.querySelector('.t-row[data-i="' + was.i + '"]');
    if (row && row.getAttribute("aria-checked") === "true") pop(row.querySelector(".t-dot"));
    // 오늘 몫을 마지막으로 채운 순간에만 표지가 한 번 가볍게 뜁니다.
    if (!was.met && view.querySelector(".t-head .met")) run(view.querySelector(".t-hero .cover"), { transform: ["none", "translateY(-12px) rotate(-2deg)", "none"] }, 620, { easing: "ease-in-out", delay: 160 });
  } else if (act === "toggle" || act === "nextdone" || act === "upto") {
    var i = act === "nextdone" ? was.i2 : was.i, box = i != null && view.querySelector('.chk[data-i="' + i + '"]');
    if (box && box.getAttribute("aria-checked") === "true") pop(box);
    var bar = view.querySelector('[role="progressbar"] > i');
    if (bar && was.bar && was.bar !== bar.style.width) count(pctOf(view), was.pct, parseInt(bar.style.width, 10), run(bar, { width: [was.bar, bar.style.width] }, 420));
    if (act === "nextdone") run(view.querySelector(".next-btn span"), { opacity: [0, 1], translate: ["0 8px", "0 0"] }, 240);
    var banner = view.querySelector(".done-banner");
    if (banner && !was.open) { run(banner, { opacity: [0, 1], scale: [.94, 1] }, 420, { easing: SPRING }); run(view.querySelector(".head > .cover"), { transform: ["none", "translateY(-12px) rotate(-2deg)", "none"] }, 620, { easing: "ease-in-out" }); }
  } else if (act === "filter") {
    if (slideTab(view.querySelector('.tab[aria-pressed="true"]'), was.tab)) rise(view.querySelectorAll(".tile"));
  } else if (act === "memodel") {
    if (was.memo && !view.querySelector('.memo-row textarea[data-i="' + was.i + '"]')) foldAway(view.querySelector("#ch-" + was.i), was.memo);
  } else if (act === "log-month") {
    run(view.querySelector(".cal"), { opacity: [0, 1], translate: [(was.key === "prev" ? -24 : 24) + "px 0", "0 0"] }, 280);
  } else if (act === "log-day" || act === "log-go") {
    rise(view.querySelectorAll(".log-day > *"), 8);
  } else if (act === "today-book") {
    enter(view);
  } else if (act === "today-more") {
    rise(Array.from(view.querySelectorAll('.t-row[aria-checked="false"]')).slice(was.left), 8);
  } else if (act === "rate") {
    run(view.querySelector('.star[data-v="' + was.v + '"]'), { scale: [.7, 1.25, 1] }, 340, { easing: "ease-out" });
  }
}

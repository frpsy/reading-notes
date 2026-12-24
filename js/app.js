// 책갈피 진입점: 화면 그리기, 이벤트 연결, 시작. 나머지 기능은 모듈별 파일에 있습니다.
import * as store from "./store.js?v=104";
import { state } from "./state.js?v=104";
import { setRenderer, render } from "./bus.js?v=104";
import { initPrefs, saveFolded } from "./prefs.js?v=104";
import { initUndo, mutate, hideToast, offerUndo } from "./undo.js?v=104";
import { initSync, removeBook } from "./sync.js?v=104";
import { onAuth } from "./session.js?v=104";
import { currentRoute } from "./router.js?v=104";
import { loadCatalog, addFromCatalog } from "./catalog.js?v=104";
import { loginView, loadingView } from "./view-common.js?v=104";
import { libraryView, activityView, resumeBookId } from "./view-library.js?v=104";
import { todayView, planOf, gapOf, showMore, refreshWindow } from "./view-today.js?v=104";
import { logView, memosView, MEMO_STEP } from "./view-log.js?v=104";
import { settingsView } from "./view-settings.js?v=104";
import { bookView, fillMemos } from "./view-book.js?v=104";
import { yearView } from "./view-year.js?v=104";
import { patchView, resetPatch } from "./patch.js?v=104";
import { splashDone, rememberCover, enter, before, after, still } from "./motion.js?v=104";
import { initSwipe } from "./swipe.js?v=104";
import { formView, bindForm } from "./view-form.js?v=104";
import { nextLeafIndex, completeThrough, friendlyError, shiftMonth, todayStr } from "./core.js?v=104";

import { recordsView, preserve, restoreTrash, exportRecords } from "./records.js?v=104";
import { toggleChapterKeepingDate as toggle, toggleMemoEditor, deleteMemo, foldAll, toggleFold, setGoalPreset, rememberNote, saveTypedText, applyFieldChange } from "./actions.js?v=104";

var view = document.getElementById("view");
var drawnHash = null; // 직전에 그린 화면의 주소. 펼침 상태는 같은 화면을 다시 그릴 때만 되살립니다.

function draw() {
  const syncButton = document.getElementById("sync");
  syncButton.hidden = state.phase !== "app" || syncButton.dataset.quiet === "true";
  document.getElementById("settings-link").hidden = state.phase !== "app";
  var ae = document.activeElement, fk = null;
  if (ae && ae !== document.body && ae.dataset && ae.dataset.act) {
    // 같은 동작의 버튼이 여럿이면(필터 탭 등) 값까지 맞춰야 누른 버튼으로 포커스가 돌아갑니다.
    fk = '[data-act="' + ae.dataset.act + '"]' + ["i", "v", "id", "key", "weeks"].map(function (k) { return ae.dataset[k] != null ? '[data-' + k + '="' + CSS.escape(ae.dataset[k]) + '"]' : ""; }).join("");
  }
  // 다른 책으로 옮겼을 때 앞 책의 메모 펼침·편집 상태가 같은 번호의 챕터에 옮겨 붙지 않게 합니다.
  var sameScreen = drawnHash === location.hash;
  drawnHash = location.hash;
  var disclosures = new Map(sameScreen ? Array.from(view.querySelectorAll('details[data-disclosure]')).map(function (el) { return [el.dataset.disclosure, el.open]; }) : []);
  var r = currentRoute(), html;
  if (r.name === "today" || r.name === "library" || r.name === "log" || r.name === "memos") state.ui.from = r.name;
  else if (r.name === "activity") state.ui.from = "log";
  else if (r.name === "year") state.ui.from = location.hash.slice(1); // 보던 해로 돌아오게 주소를 그대로 적습니다.
  if (state.phase === "boot") html = loadingView();
  else if (state.phase !== "app") html = loginView();
  else if (!state.ready) html = loadingView();
  else if (r.name === "resume") { var rid = resumeBookId(); location.replace(rid ? '#book-' + rid : '#today'); return; }
  else if (r.name === "today") { if (!sameScreen) refreshWindow(); html = todayView(); }
  else if (r.name === "library") html = libraryView();
  else if (r.name === "log") html = logView();
  else if (r.name === "memos") html = memosView();
  else if (r.name === "book") { if (!sameScreen) state.ui.readFold = null; if (state.ui.lastBook !== r.id) { state.ui.lastBook = r.id; state.ui.onlyRemaining = false; } html = bookView(r.id); }
  else if (r.name === "records") html = recordsView();
  else if (r.name === "settings") html = settingsView();
  else if (r.name === "activity") html = activityView();
  else if (r.name === "year") html = yearView(r.year);
  else html = formView(r.id, r.from);
  // 하단 탭: 세 화면과 거기서 이어지는 화면에만. 책 상세와 입력 화면에서는 챕터 목록을 가리지 않게 숨깁니다.
  var tab = { today: "today", library: "library", log: "log", memos: "log", activity: "log", year: "log", settings: "", records: "" }[r.name], sub = tab === undefined;
  // 넓은 화면은 머리줄에 자리가 있으므로 책 상세와 입력 화면에서도 탭을 남겨 둡니다(.sub 는 휴대폰에서만 숨김).
  if (sub) tab = /^(memos|year)/.test(state.ui.from) ? "log" : state.ui.from;
  var tabbar = document.getElementById("tabbar"), tabs = state.phase === "app";
  tabbar.hidden = !tabs; tabbar.classList.toggle("sub", sub); document.body.classList.toggle("has-tabbar", tabs && !sub);
  tabbar.querySelectorAll("a").forEach(function (a) { if (a.dataset.tab === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  view.dataset.screen = state.phase === "app" && state.ready ? r.name : "";
  if (state.phase === "app" && state.ready && (r.name === "book" || r.name === "library" || r.name === "today" || r.name === "log")) patchView(view, html, r.name === "book" ? "book:" + r.id : r.name);
  else { resetPatch(); view.innerHTML = html; }
  view.querySelectorAll('details[data-disclosure]').forEach(function (el) { if (disclosures.has(el.dataset.disclosure)) el.open = disclosures.get(el.dataset.disclosure); });
  if (state.phase === "app" && state.ready && r.name === "form" && (!r.id || state.books.has(r.id))) bindForm(r.id);
  if (fk) {
    var n = view.querySelector(fk);
    if (n) {
      n.focus({ preventScroll: true });
      if (/^(search|note)$/.test(n.dataset.act) && typeof ae.selectionStart === "number") { try { n.setSelectionRange(ae.selectionStart, ae.selectionEnd); } catch (e) { /* 무시 */ } }
    }
  }
  if (fk && document.activeElement === document.body) focusNearby(ae.dataset);
  if (state.phase !== "boot" && (state.phase !== "app" || state.ready)) splashDone(view);
}
setRenderer(draw);
// 누른 단추가 다시 그린 화면에 없으면, 키보드로 쓰던 자리를 잃지 않게 바로 이어질 단추로 초점을 옮깁니다.
function focusNearby(d) {
  var menu = '#ch-' + d.i + ' .chapter-options > summary', to = {
    memo: menu, memodel: menu, upto: menu, del: '[data-act="delno"]', delno: '.book-menu > summary',
    reread: '[data-act="rereadno"]', rereadno: '[data-act="reread"]', rereadyes: '[data-act="nextdone"]', nextdone: '[data-act="to-note"], [data-act="reread"]'
  }[d.act], n = to && view.querySelector(to);
  if (d.act === 'toggle') { var rows = Array.from(view.querySelectorAll('.chapters .chk')); n = rows.find(function (c) { return +c.dataset.i > +d.i; }) || rows.pop() || view.querySelector('[data-act="remaining"]'); }
  if (n) n.focus({ preventScroll: true });
}

// 화면별 스크롤 위치: 링크를 누르는 순간(이동하기 전)에 떠나는 화면의 위치를 저장합니다.
// 이동이 시작되면 브라우저가 스크롤을 0으로 되돌리므로 스크롤 이벤트나 hashchange 시점에는 이미 늦습니다.
var scrollPos = {};
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
document.addEventListener("click", function (e) {
  var link = e.target.closest && e.target.closest("a[href^='#']");
  if (link) { scrollPos[location.hash || "#today"] = window.scrollY; rememberCover(link, view); }
}, true);
function applyJump() {
  var j = state.ui.jump, r = currentRoute();
  if (!j || r.name !== "book" || r.id !== j.id) return false;
  state.ui.jump = null;
  if (j.goal) { var ins = document.querySelector(".book-insights"), gd = document.getElementById("d-goal"); if (ins && gd) { ins.open = true; gd.scrollIntoView({ block: "center" }); gd.focus({ preventScroll: true }); } return true; }
  if (j.i < 0) { var note = document.querySelector(".note-panel"); if (note) note.scrollIntoView({ block: "start" }); return true; }
  var b = state.books.get(j.id), changed = false;
  if (b && state.ui.onlyRemaining && b.chapters[j.i] && b.chapters[j.i].done) { state.ui.onlyRemaining = false; changed = true; }
  if (b && b.chapters[j.i]) {
    var rf = state.ui.readFold; if (rf && !rf.open && j.i < rf.cut) { rf.open = true; changed = true; }
    // 접어 둔 묶음 안의 챕터라면 그 묶음들을 펼칩니다.
    for (var g = j.i - 1, lv = b.chapters[j.i].lv; g >= 0 && lv > 0; g--) {
      if (b.chapters[g].lv < lv) { lv = b.chapters[g].lv; if (state.ui.folded.delete(b.id + ":" + g)) changed = true; }
    }
  }
  if (changed) { saveFolded(); render(); }
  var li = document.getElementById("ch-" + j.i);
  if (!li) return false;
  li.scrollIntoView({ block: "center" });
  li.classList.add("flash"); setTimeout(function () { li.classList.remove("flash"); }, 1600);
  var pv = li.querySelector(".memo-preview"); if (pv) pv.open = true;
  if (j.memo && b && !pv && !state.ui.openMemo.has(j.id + ":" + j.i)) toggleMemoEditor(b, j.i, view);
  return true;
}
window.addEventListener("hashchange", function () {
  state.ui.confirmDel = null; state.ui.confirmReread = null; hideToast(); render();
  if (applyJump()) { enter(view); return; }
  var r = currentRoute(), keep = r.name === "today" || r.name === "library" || r.name === "log" || r.name === "memos" || r.name === "year" || r.name === "settings" || r.name === "activity";
  window.scrollTo(0, keep ? (scrollPos[location.hash || "#today"] || 0) : 0);
  enter(view);
});

// 달을 옮긴 뒤 누른 버튼이 사라지거나 꺼졌으면 남은 화살표로 초점을 옮깁니다.
function focusLogNav() {
  if (document.activeElement && document.activeElement !== document.body && !document.activeElement.disabled) return;
  var n = view.querySelector('.log-nav button:not(:disabled)'); if (n) n.focus({ preventScroll: true });
}

/* ---------- 이벤트 ---------- */
document.addEventListener('click', function (e) {
  if (!e.target.isConnected) return; // 다시 그리기 전의 클릭 대상으로 새 메뉴를 닫지 않습니다.
  // 같은 줄의 '읽음' 날짜 버튼은 그 줄의 메뉴를 여는 동작이라 닫지 않습니다.
  var opener = e.target.closest && e.target.closest('[data-act="chdate-open"]'), keep = opener && opener.closest('li') ? opener.closest('li').querySelector('.chapter-options') : null;
  view.querySelectorAll('.book-menu[open], .chapter-options[open]').forEach(function (menu) { if (menu !== keep && !menu.contains(e.target)) menu.open = false; });
});
view.addEventListener('keydown', function (e) {
  var menu = e.target.closest('.book-menu[open], .chapter-options[open]');
  if (e.key === 'Escape' && menu) { menu.open = false; menu.querySelector('summary').focus(); }
});
view.addEventListener("click", function (e) {
  var el = e.target.closest("[data-act]");
  if (!el) {
    // 챕터 줄의 빈 곳(쪽수 줄·여백)을 눌러도 체크됩니다. 버튼·링크·메모·옵션은 제외합니다.
    var row = e.target.closest(".chapters > li.ch.leaf");
    if (row && !e.target.closest("button, a, summary, details, input, textarea, label, .ch-memo")) el = row.querySelector('.chk[data-act="toggle"]');
  }
  // 묶음 줄은 제목을 눌러도 접고 펼칩니다(화살표만 누르기에는 작습니다).
  if (!el) { var gm = e.target.closest(".chapters > li.ch.group .ch-main"); if (gm) el = gm.parentElement.querySelector(".fold-btn"); }
  if (!el) return;
  var act = el.dataset.act, r = currentRoute(), b = r.name === "book" ? state.books.get(r.id) : null;
  var was = before(act, el, view);
  switch (act) {
    case "export-json": exportRecords('json'); break;
    case "export-md": exportRecords('md'); break;
    case "trash-restore": restoreTrash(el.dataset.key); break;
    case "login":
      state.authMsg = "";
      store.signIn().catch(function (err) {
        state.phase = "error"; state.authMsg = friendlyError(err, "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        render();
      });
      break;
    case "logout": store.signOut(); break;
    case "catadd": addFromCatalog(el.dataset.id); break;
    case "upto":
      if (b) { var um = el.closest(".chapter-options"); if (um) um.open = false; var ui2 = +el.dataset.i; mutate(b, function () { completeThrough(b, ui2); }); }
      break;
    case "goal-preset":
      if (b) setGoalPreset(b, el.dataset.weeks === "2" ? 2 : el.dataset.weeks === "4" ? 4 : 0);
      break;
    case "chdate-open": {
      // 줄의 '12.18 읽음'을 누르면 ⋯ 메뉴를 열고 날짜 선택기를 바로 띄웁니다.
      var di = view.querySelector('input[data-act="chdate"][data-i="' + el.dataset.i + '"]');
      if (di) { var dd = di.closest('details'); if (dd) dd.open = true; di.focus(); try { if (di.showPicker) di.showPicker(); } catch (er) { /* 지원하지 않으면 초점만 */ } }
      break;
    }
    case "today-check": {
      // 줄이 그대로 남아 있어 다시 누르면 취소됩니다(알림 없음). 책이 도중에 바뀌지 않게 지금 책을 고정합니다.
      var tb = state.books.get(el.dataset.id), tc = +el.dataset.i;
      if (tb && tb.chapters[tc]) { state.ui.todayId = tb.id; mutate(tb, function () { toggle(tb, tc); }); }
      break;
    }
    case "today-fill": {
      // 여러 챕터를 이어 읽었을 때 앞의 빈 챕터를 한 번에 체크합니다. 여러 줄이 바뀌므로 되돌리기를 함께 보여 줍니다.
      var fb = state.books.get(el.dataset.id), idx = fb ? gapOf(fb, planOf(fb)) : [];
      if (!idx.length) break;
      state.ui.todayId = fb.id;
      mutate(fb, function () { idx.forEach(function (k) { toggle(fb, k); }); });
      var stamps = idx.map(function (k) { return fb.chapters[k].done; });
      if (stamps.every(Boolean)) offerUndo(idx.length + "챕터를 읽음으로 표시했습니다", function () {
        var nb = state.books.get(fb.id); if (!nb) return;
        // 그 사이 다시 바뀐 챕터는 건드리지 않습니다.
        var back = idx.filter(function (k, n) { return nb.chapters[k] && nb.chapters[k].done === stamps[n]; });
        if (back.length) mutate(nb, function () { back.forEach(function (k) { toggle(nb, k); }); });
      });
      var head = view.querySelector(".t-head h2"); if (head) head.focus({ preventScroll: true });
      break;
    }
    case "today-more": {
      var mb = state.books.get(el.dataset.id);
      if (mb) {
        state.ui.todayId = mb.id;
        var first = showMore(mb); render();
        var row = view.querySelector('.t-row[data-i="' + first + '"]'); if (row) row.focus({ preventScroll: true });
      }
      break;
    }
    case "today-book":
      state.ui.todayId = el.dataset.id; render(); window.scrollTo(0, 0);
      var th = view.querySelector(".t-head h2"); if (th) th.focus({ preventScroll: true });
      break;
    case "goal-open":
      state.ui.jump = { id: el.dataset.id, goal: true }; location.hash = "book-" + el.dataset.id;
      break;
    case "search-toggle": {
      var opening = !(state.ui.search || state.ui.q);
      state.ui.search = opening; if (!opening) state.ui.q = "";
      render();
      var field = view.querySelector('[data-act="search"]'); if (field) field.focus({ preventScroll: true });
      break;
    }
    case "log-month": state.ui.logMonth = shiftMonth(state.ui.logMonth || todayStr().slice(0, 7), el.dataset.key === "prev" ? -1 : 1); state.ui.logDay = null; render(); focusLogNav(); break;
    case "log-go": state.ui.logMonth = el.dataset.v; state.ui.logDay = null; render(); focusLogNav(); break;
    case "log-day": state.ui.logDay = el.dataset.v; render(); break;
    case "log-memos": state.ui.logMemos = (state.ui.logMemos || MEMO_STEP) + MEMO_STEP; render(); break;
    case "nextdone":
      if (b) { var ni = nextLeafIndex(b); if (ni >= 0) mutate(b, function () { toggle(b, ni); }); }
      break;
    case "toggle":
      if (b) {
        var ti = +el.dataset.i;
        mutate(b, function () { toggle(b, ti); });
      }
      break;
    case "rate":
      if (b) { var rv = +el.dataset.v; mutate(b, function () { b.rating = b.rating === rv ? 0 : rv; }); }
      break;
    case "foldall": if (b) foldAll(b); break;
    case "to-note": {
      const panel = view.querySelector(".note-panel"), star = panel && panel.querySelector(".star");
      if (panel) panel.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
      if (star) star.focus({ preventScroll: true });
      break;
    }
    case "read-fold": if (b && state.ui.readFold) { state.ui.readFold.open = !state.ui.readFold.open; render(); } break;
    case "fold": if (b) toggleFold(b, +el.dataset.i); break;
    case "edit-note": {
      // 독서 메모: 미리보기 펼치기 → 본문을 다시 눌러 편집 (별도 연필 아이콘 없음).
      if (!b) break;
      const editor = view.querySelector('.note-editor');
      if (!editor) break;
      editor.open = true;
      const noteInput = editor.querySelector('#d-note');
      if (noteInput) noteInput.focus({preventScroll:true});
      break;
    }
    case "memo":
      if (b) {
        // 메모 편집 화면으로 전환하기 전에 옵션 팝오버를 닫습니다.
        // 열린 팝오버가 다시 그린 메모를 덮어 터치와 E2E 클릭을 가로막지 않도록 합니다.
        var chapterMenu = el.closest(".chapter-options");
        if (chapterMenu) chapterMenu.open = false;
        toggleMemoEditor(b, +el.dataset.i, view);
      }
      break;
    case "jump":
      // 메모 검색 결과·이어 읽기 '위치': 해당 책을 열고 그 챕터로 스크롤합니다(주소는 책 화면 그대로).
      e.preventDefault();
      state.ui.jump = { id: el.dataset.id, i: +el.dataset.i, memo: !!el.dataset.memo };
      if (location.hash !== "#book-" + el.dataset.id) location.hash = "book-" + el.dataset.id; else applyJump();
      break;
    case "memodel":
      // 메모 내용을 지우고 입력창을 닫습니다. 실수는 '되돌리기'로 복구합니다.
      if (b) deleteMemo(b, +el.dataset.i, view);
      break;
    case "reset-search":
      state.ui.q = ''; state.ui.search = true; render();
      view.querySelector('[data-act="search"]')?.focus({ preventScroll: true });
      break;
    case "filter": state.ui.filter = el.dataset.v; render(); break;
    case "remaining": state.ui.onlyRemaining = !state.ui.onlyRemaining; render(); break;
    case "del": if (b) { state.ui.confirmDel = b.id; render(); } break;
    case "delno": state.ui.confirmDel = null; render(); break;
    case "reread": if (b && b.chapters.length) { state.ui.confirmReread = b.id; render(); } break;
    case "rereadno": state.ui.confirmReread = null; render(); break;
    case "rereadyes":
      // 지금의 완독 기록은 휴지통에 먼저 보관한 뒤 진도를 처음으로 되돌립니다.
      if (b && preserve(b)) {
        state.ui.confirmReread = null;
        mutate(b, function () {
          b.chapters.forEach(function (c) { c.done = null; });
          b.startDate = null; b.endDate = null; b.endAuto = false; b.goalDate = null;
        });
      }
      break;
    case "delyes":
      if (b && preserve(b) && removeBook(b.id)) { state.ui.confirmDel = null; location.hash = "library"; }
      break;
  }
  after(was, view);
});
view.addEventListener('focusin', function (e) {
  // Tab으로 메뉴를 벗어나면 닫습니다(열린 메뉴가 초점이 간 단추를 가리지 않게). 같은 줄의 날짜 단추는 그 메뉴를 여는 단추라 둡니다.
  view.querySelectorAll('.book-menu[open], .chapter-options[open]').forEach(function (m) {
    var li = m.closest('li');
    if (!m.contains(e.target) && !(e.target.dataset.act === 'chdate-open' && li && li.contains(e.target))) m.open = false;
  });
  if (e.target.dataset.act === 'note') rememberNote(e.target);
});
view.addEventListener("input", function (e) {
  if (e.target.dataset && e.target.dataset.act === "search") { state.ui.q = e.target.value; render(); }
  var el = e.target, act = el.dataset && el.dataset.act;
  if (act !== 'note' && act !== 'memotext') return;
  var r = currentRoute(), b = r.name === 'book' ? state.books.get(r.id) : null;
  if (!b) return;
  saveTypedText(b, el, act);
});
// 접힌 목록(메모 모아보기)은 펼칠 때 채웁니다. toggle 은 버블링되지 않아 캡처로 받습니다.
view.addEventListener("toggle", function (e) {
  var d = e.target;
  if (!d.open || !d.matches || !d.matches("details.memos[data-lazy]")) return;
  var r = currentRoute(), b = r.name === "book" ? state.books.get(r.id) : null;
  if (b) fillMemos(d, b);
}, true);
view.addEventListener("change", function (e) {
  var el = e.target, act = el.dataset && el.dataset.act;
  if (!act) return;
  if (act === "log-book") { state.ui.logBook = el.value; state.ui.logMemos = 0; render(); return; }
  var r = currentRoute();
  if (r.name !== "book") return;
  var b = state.books.get(r.id);
  if (!b) return;
  applyFieldChange(b, act, el);
});

// 앱을 켜 둔 채 날이 바뀌면 날짜가 보이는 화면을 새 날짜로 다시 그립니다.
var drawnDay = new Date().toDateString();
function checkDay() {
  if (document.hidden || drawnDay === new Date().toDateString()) return;
  drawnDay = new Date().toDateString(); if (["today", "log", "activity", "year"].includes(currentRoute().name)) render();
}
document.addEventListener("visibilitychange", checkDay);
setInterval(checkDay, 60000);

initPrefs();
initUndo();
initSync();
initSwipe(view, document.getElementById("tabbar"));
render();
loadCatalog();
store.start(onAuth);

// 화면 파일을 기기에 보관해 오프라인에서도 앱이 열리게 합니다(https 또는 localhost 에서만 동작).
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(function () {});
}

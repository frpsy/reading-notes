// 책 화면의 사용자 동작(메모·접기·목표일·입력 저장). app.js 는 이벤트를 받아 여기로 넘기기만 합니다.
// DOM 은 root(#view)를 인자로 받아 읽으며, 상태는 state 로만 바꿉니다.
import * as store from "./store.js?v=108";
import { MEMO_JOIN } from "./sync-core.js?v=108";
import { state } from "./state.js?v=108";
import { render } from "./bus.js?v=108";
import { saveFolded } from "./prefs.js?v=108";
import { persist } from "./sync.js?v=108";
import { offerUndo, showNotice } from "./undo.js?v=108";
import { currentRoute } from "./router.js?v=108";
import { unfold } from "./motion.js?v=108";
import { preserve } from "./records.js?v=108";
import { refreshMemos, mostlyFolded } from "./view-book.js?v=108";
import { metrics as calcMetrics, isGroup, autoDates, dnum, dstr, todayStr, toggleChapter, clampPastDate } from "./core.js?v=108";

const memoSelector = (i) => 'textarea[data-act="memotext"][data-i="' + i + '"]';

// 체크를 실수로 풀었다가 다시 누르면 원래 읽은 날을 되살립니다(오늘 날짜로 바뀌어 기록이 흐트러지지 않게).
// 이번에 화면을 열어 둔 동안만 기억하며, 챕터 제목이 같고 같은 날일 때만 되살립니다(며칠 뒤의 체크는 새 기록입니다).
const clearedDates = new Map();
export function toggleChapterKeepingDate(b, i) {
  const before = b.chapters.map(function (c) { return c.done; });
  toggleChapter(b, i);
  let restored = false;
  b.chapters.forEach(function (c, j) {
    const key = b.id + ":" + j;
    if (before[j] && !c.done) clearedDates.set(key, { t: c.t, done: before[j], day: todayStr() });
    else if (!before[j] && c.done) {
      const old = clearedDates.get(key);
      clearedDates.delete(key);
      if (old && old.t === c.t && old.day === todayStr()) { c.done = old.done; restored = true; }
    }
  });
  if (restored) { b.endDate = null; b.endAuto = false; autoDates(b); }
}

// 메모 입력란은 글 길이에 맞게 늘어난다(화면 높이의 60%까지)
export function growMemo(ta, force) {
  // 글이 넘칠 때만 늘립니다(입력마다 높이를 다시 재면 큰 책에서 느려짐). 열 때와 글이 크게 줄었을 때만 다시 잽니다.
  const len = ta.value.length, last = +(ta.dataset.len || 0);
  ta.dataset.len = len;
  if (!force && len >= last && ta.scrollHeight <= ta.clientHeight) return;
  if (!force && len < last && last - len < 200) return;
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight + 2, Math.max(96, Math.round((window.visualViewport?.height || window.innerHeight) * 0.6))) + "px";
}

// 챕터 메모 편집 시작/저장: 닫혀 있으면 입력창을 열고, 열려 있으면 입력한 글을 저장하고 닫습니다.
export function toggleMemoEditor(b, i, root) {
  const k = b.id + ":" + i;
  if (state.ui.openMemo.has(k)) {
    // 열려 있으면 '메모 저장': 입력한 글을 저장하고 자동으로 닫습니다.
    const ta0 = root.querySelector(memoSelector(i)), ch0 = b.chapters[i];
    const typed = ta0 ? ta0.value.trim() : "", stored = ch0.memo || "";
    if (ta0 && stored !== typed && !state.localFailed.has(b.id) && isForeign(b, ta0, stored)) {
      // 친 글은 입력마다 저장되므로, 여기서 다르면 다른 기기의 새 글입니다. 덮지 않고, 이 기기에서 쓴 글은 휴지통에 남깁니다.
      if (typed && typed !== (state.ui.memoOrig.get(k) || "").trim() && !stored.includes(typed)) {
        if (!archive(b, ta0, typed)) { showNotice("쓰던 글을 보관하지 못했습니다. 저장 공간을 확보한 뒤 다시 눌러 주세요"); return; }
        showNotice("다른 기기에서 고친 글을 두고, 쓰던 글은 휴지통에 보관했습니다");
      }
    } else if (ta0 && stored !== typed) { ch0.memo = typed; persist(b); }
    state.ui.openMemo.delete(k);
    const orig = state.ui.memoOrig.get(k) || ""; state.ui.memoOrig.delete(k);
    if (orig && !ch0.memo) {
      // 메모를 모두 지우면 바로 저장되므로, 잠시 되돌릴 기회를 줍니다.
      const bid = b.id;
      offerUndo("메모를 지웠습니다", function () {
        const bb = state.books.get(bid); if (!bb || !bb.chapters[i] || bb.chapters[i].memo) return;
        bb.chapters[i].memo = orig; persist(bb); render(); showRestored(bid, i, root);
      });
    }
  } else { state.ui.openMemo.add(k); state.ui.memoOrig.set(k, b.chapters[i].memo || ""); }
  render();
  if (state.ui.openMemo.has(k)) {
    const ta = root.querySelector(memoSelector(i));
    if (ta) {
      growMemo(ta, true); ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      // 키보드가 올라온 뒤에도 입력란이 보이도록 화면 가운데로
      setTimeout(function () { if (document.activeElement === ta) ta.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, 300);
    }
  }
}

// 되돌린 메모를 그 자리에서 펼칩니다. 그 사이 다른 화면으로 옮겼으면 아무것도 하지 않습니다.
function showRestored(id, i, root) {
  const r = currentRoute();
  if (r.name === "book" && r.id === id) unfold(root.querySelector("#ch-" + i + " .ch-memo"));
}

// 메모 내용을 지우고 입력창을 닫습니다. 실수는 '되돌리기'로 복구합니다.
export function deleteMemo(b, i, root) {
  const dk = b.id + ":" + i, dch = b.chapters[i];
  const dta = root.querySelector(memoSelector(i));
  const before = (dta ? dta.value.trim() : "") || dch.memo || state.ui.memoOrig.get(dk) || "";
  if (before && !preserve(b, "memo", i, before)) return;
  const previousMemo = dch.memo;
  dch.memo = "";
  if (!persist(b)) { dch.memo = previousMemo; state.localFailed.delete(b.id); return; }
  state.ui.openMemo.delete(dk); state.ui.memoOrig.delete(dk);
  if (before) {
    const dbid = b.id;
    offerUndo("메모를 삭제했습니다", function () {
      const bb = state.books.get(dbid); if (!bb || !bb.chapters[i] || bb.chapters[i].memo) return;
      bb.chapters[i].memo = before; persist(bb); render(); showRestored(dbid, i, root);
    });
  }
  render();
}

// 모든 묶음 접기/펼치기: 절반 넘게 접혀 있으면 모두 펼치고, 아니면 모두 접습니다.
export function foldAll(b) {
  const keys = b.chapters.map(function (_, i) { return isGroup(b.chapters, i) ? b.id + ":" + i : null; }).filter(Boolean);
  if (!keys.length) return;
  const expandAll = mostlyFolded(b);
  keys.forEach(function (key) { if (expandAll) state.ui.folded.delete(key); else state.ui.folded.add(key); });
  if (state.ui.readFold) state.ui.readFold.open = expandAll;
  saveFolded(); render();
}

export function toggleFold(b, i) {
  const key = b.id + ":" + i;
  if (state.ui.folded.has(key)) state.ui.folded.delete(key); else state.ui.folded.add(key);
  saveFolded(); render();
}

// 목표 완독일을 오늘부터 2주/4주 뒤로 맞춥니다.
export function setGoalPreset(b, weeks) {
  if (weeks !== 2 && weeks !== 4) return;
  b.goalDate = dstr(dnum(todayStr()) + weeks * 7);
  persist(b); render();
}

// 독서 메모(note)가 비워질 때 원문을 보관하기 위해 처음 포커스를 받을 때의 값을 기억합니다.
const noteOriginal = new WeakMap();
export function rememberNote(el) { noteOriginal.set(el, el.value); }

// 쓰는 중인 입력칸은 다른 기기의 글이 와도 바꾸지 않습니다. 대신 이 칸에 없던 글(다른 기기에서 온 글)을 덮게 되면 먼저 휴지통에 보관합니다.
// 저장 직후 서버가 잠깐 보내는 옛 글은 이 칸을 거쳐 간 글이므로 보관하지 않습니다(글 대신 짧은 값만 기억).
const typedMarks = new Map();
const mark = (text) => { const t = (text || "").trim(); let h = 0; for (let k = 0; k < t.length; k++) h = (h * 31 + t.charCodeAt(k)) | 0; return t.length + ":" + h; };
function marksOf(b, el) {
  const note = el.dataset.act === "note", key = b.id + ":" + (note ? "note" : el.dataset.i + ":" + b.chapters[+el.dataset.i].t);
  if (!typedMarks.has(key)) typedMarks.set(key, new Set());
  return typedMarks.get(key).add(mark(el.defaultValue));
}
// 저장이 겹치면 병합이 이 기기의 글끼리도 이어 붙이므로, 이어 붙인 조각마다 이 칸을 거쳐 간 글인지 봅니다.
function isForeign(b, el, text) {
  const own = marksOf(b, el);
  return text.split(MEMO_JOIN).some(function (part) { return part.trim() && !own.has(mark(part)) && !el.value.includes(part.trim()); });
}
function archive(b, el, text) {
  const note = el.dataset.act === "note";
  // 보관할 자리가 없어도 입력은 막지 않습니다. 이어지는 저장이 실패를 상단에 알리고 친 글을 지킵니다.
  try { store.archiveTrash(b, note ? "note" : "memo", note ? -1 : +el.dataset.i, text); return true; } catch (e) { return false; }
}
function keepForeign(b, el, text) {
  if (isForeign(b, el, text) && archive(b, el, text)) showNotice("다른 기기에서 고친 글은 휴지통에 보관했습니다");
  marksOf(b, el).add(mark(el.value));
}

// 독서 메모·챕터 메모 입력: 기기에 즉시 보관(저장 상태는 상단 표시가 알림).
export function saveTypedText(b, el, act) {
  if (act === "note") {
    if (!el.value.trim() && b.note && !preserve(b, "note", -1, noteOriginal.get(el) || b.note)) { el.value = b.note; return; }
    keepForeign(b, el, b.note || "");
    b.note = el.value; persist(b); return;
  }
  const i = +el.dataset.i, oldMemo = b.chapters[i].memo;
  if (!el.value.trim() && oldMemo && !preserve(b, "memo", i, state.ui.memoOrig.get(b.id + ":" + el.dataset.i) || oldMemo)) { el.value = oldMemo; return; }
  keepForeign(b, el, oldMemo || "");
  b.chapters[i].memo = el.value.trim(); refreshMemos(b);
  growMemo(el);
  // 입력창에는 저장 상태를 보여 주지 않습니다. 보관·저장에 실패하면 상단 저장 표시와 안내가 알려 줍니다.
  persist(b);
  const row = el.closest(".memo-row"), cnt = row && row.querySelector("[data-memo-count]");
  if (cnt) cnt.textContent = Array.from(el.value).length + "/2000";
  const del = row && row.querySelector(".memo-del");
  if (del) del.hidden = !el.value.trim() && !state.ui.memoOrig.get(b.id + ":" + el.dataset.i);
}

export function sameToc(a, b) { return a.chapters.length === b.chapters.length && a.chapters.every(function (c, i) { return c.t === b.chapters[i].t; }); }
// 목차가 바뀌면 줄 번호로 기억한 편집 상태가 다른 챕터에 붙으므로 비웁니다.
export function closeMemos(id) {
  [state.ui.openMemo, state.ui.memoOrig].forEach(function (m) { Array.from(m.keys()).forEach(function (k) { if (k.startsWith(id + ":")) m.delete(k); }); });
}

// 책 정보 입력칸(날짜·평점 등)이 바뀌었을 때의 저장.
export function applyFieldChange(b, act, el) {
  switch (act) {
    case "start": b.startDate = el.value || null; persist(b); render(); break;
    case "end": b.endDate = calcMetrics(b).status === "done" ? (el.value || null) : null; b.endAuto = false; persist(b); render(); break;
    case "goal": b.goalDate = el.value || null; persist(b); render(); break;
    case "chdate": {
      // 읽은 날은 오늘까지만 받습니다(미래 날짜는 연속 기록·예상 완독일을 흐트러뜨립니다).
      // 날짜 칸을 비우면(iOS '지우기' 등) 체크가 몰래 풀리지 않게 원래 날짜로 되돌립니다. 체크 취소는 줄을 다시 누릅니다.
      const day = clampPastDate(el.value), chi = +el.dataset.i;
      if (!day || !b.chapters[chi] || !b.chapters[chi].done) { if (b.chapters[chi]) el.value = b.chapters[chi].done || ""; break; }
      b.chapters[chi].done = day;
      if (calcMetrics(b).status === "done" && b.endAuto) b.endDate = null; // 자동으로 채운 종료일은 바뀐 날짜에 맞춰 다시 계산
      autoDates(b); persist(b); render(); break;
    }
    case "memotext": break; // input에서 기기에 즉시 보관
    case "rating": b.rating = parseInt(el.value, 10) || 0; persist(b); break;
    case "note": break; // input에서 기기에 즉시 보관
  }
}

// 로그인 상태와 저장소 실시간 목록을 연결합니다.
import * as store from "./store.js?v=103";
import { state } from "./state.js?v=103";
import { render } from "./bus.js?v=103";
import { setSync, hasPending, restorePending, flush, RECENT_MS } from "./sync.js?v=103";
import { hideToast, showNotice } from "./undo.js?v=103";
import { sameToc, closeMemos } from "./actions.js?v=103";
import { currentRoute } from "./router.js?v=103";
import { normalizeBook, friendlyError } from "./core.js?v=103";

function markReady() {
  if (state.ready) return;
  state.ready = true;
  clearTimeout(state.readyTimer);
  render();
}
// 로그아웃·계정 전환 때 이전 계정의 저장 대기 상태가 남아 새 데이터를 막지 않도록 비웁니다.
function resetSaving() {
  state.epoch++; state.pending.clear(); state.localFailed.clear(); state.conflicts.clear(); state.flushing = false;
  clearTimeout(state.flushTimer); state.flushTimer = null; state.activeKey = null;
  clearTimeout(state.retryTimer); state.retryTimer = null; state.retryCount = 0;
  clearTimeout(state.readyTimer); state.readyTimer = null;
  state.books.clear(); state.lastJson.clear(); state.recent.clear();
}
// 저장 직후에는 서버가 이전 내용을 먼저 보내는 경우가 있어, 그대로 반영하면 화면이 '체크 → 해제 → 체크'로 두 번 뒤집힙니다.
// 방금 저장·삭제한 책은 일정 시간 동안 더 오래된 응답을 무시하고, 그 시간이 지난 뒤 한 번 다시 받아 최신으로 맞춥니다.
var recheckTimer = null;
function isRecent(id) {
  var r = state.recent.get(id);
  if (!r) return null;
  if (Date.now() - r.t > RECENT_MS) { state.recent.delete(id); return null; }
  return r;
}
function recheckLater() {
  clearTimeout(recheckTimer);
  var epoch = state.epoch;
  recheckTimer = setTimeout(function () { if (epoch === state.epoch) store.refresh().catch(function () {}); }, RECENT_MS + 300);
}
function onSnap(list, meta) {
  var changed = false, seen = new Set();
  var route = currentRoute(), was = route.name === "book" ? state.books.get(route.id) : null; // 지금 보고 있는 책
  list.forEach(function (raw) {
    var id = raw.id; seen.add(id);
    if (hasPending(id)) return;
    var rec = isRecent(id), local = state.books.get(id);
    if (rec && (rec.deleted || (local && (raw.updatedAt || 0) < (local.updatedAt || 0)))) { recheckLater(); return; }
    var b = normalizeBook(raw); b.id = id;
    var j = JSON.stringify(b);
    if (state.lastJson.get(id) !== j) { if (local && !sameToc(local, b)) closeMemos(id); state.books.set(id, b); state.lastJson.set(id, j); changed = true; }
  });
  Array.from(state.books.keys()).forEach(function (id) {
    if (!seen.has(id) && !hasPending(id)) {
      if (isRecent(id)) { recheckLater(); return; } // 방금 만든 책이 오래된 응답에 없다고 사라지지 않게
      state.books.delete(id); state.lastJson.delete(id); changed = true;
    }
  });
  if (!state.ready) {
    if (meta && meta.fromCache && meta.empty) { if (!state.readyTimer) state.readyTimer = setTimeout(markReady, 1200); return; }
    markReady(); return;
  }
  var view = document.getElementById("view");
  var ae = document.activeElement;
  var typing = ae && view.contains(ae) && /^(TEXTAREA|INPUT)$/.test(ae.tagName);
  // 보던 책이 지워졌거나 목차가 바뀌었으면 입력 중이어도 다시 그립니다(쓰던 글이 다른 챕터에 저장되지 않게).
  var now = was && state.books.get(was.id);
  if (was && (!now || !sameToc(was, now))) { render(); return; }
  if (changed && !typing && currentRoute().name !== "form") render(); // 입력 중에는 다시 그리지 않아 글이 사라지지 않게 함
}

export async function enterApp() {
  state.mode = 'firebase'; state.phase = 'app'; state.ready = false;
  resetSaving();
  setSync('saved');
  const epoch = state.epoch;
  let quarantined = 0;
  try { quarantined = await restorePending(epoch); } catch (e) { if (epoch !== state.epoch) return; state.phase = 'error'; state.authMsg = friendlyError(e, '기기에 보관된 변경을 읽지 못했습니다. 새로고침해 주세요.'); render(); return; }
  if (epoch !== state.epoch) return;
  if (state.unsub) state.unsub();
  state.unsub = store.watch(onSnap, e => { setSync('error', friendlyError(e, '기록을 불러오지 못했습니다. 연결을 확인한 뒤 상단의 상태 버튼을 눌러 다시 시도해 주세요.')); markReady(); });
  flush(); render();
  if (quarantined) showNotice('읽을 수 없는 보관 기록 ' + quarantined + '건을 따로 옮겨 두었습니다. 나머지 기록은 정상입니다.');
}

export function onAuth(st) {
  if (st.state === "login" && (state.phase === "denied" || state.phase === "error")) return;
  if (st.state === "ready") { state.userEmail = st.email || ""; enterApp(); return; }
  if (state.unsub) { state.unsub(); state.unsub = null; }
  state.phase = st.state; state.ready = false; resetSaving(); hideToast();
  state.authMsg = st.state === "denied" ? (st.email + " 계정은 이 앱을 쓸 수 없습니다.") : (st.message || "");
  setSync("pending"); document.getElementById("sync").textContent = "로그인 필요";
  render();
}

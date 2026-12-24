// 오늘: 앱을 열면 보이는 첫 화면. 오늘 읽을 챕터를 책을 열지 않고 바로 체크합니다.
import { state } from "./state.js?v=104";
import { esc } from "./util.js?v=104";
import { metrics as calcMetrics, dnum, todayStr, todayPlan, goalInfo, pickResume, isGroup } from "./core.js?v=104";
import { CHECK, coverHtml, emptyHtml } from "./view-common.js?v=104";

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

function allBooks() { return Array.from(state.books.values()).map(function (b) { return { b: b, m: calcMetrics(b) }; }); }

export function targetKey(id) { return id + ':' + todayStr(); }
export function planOf(b) { return todayPlan(b, { target: state.ui.todayTarget.get(targetKey(b.id)) }); }

// 한 화면에 들어오게 다섯 챕터씩만 보여 줍니다. 체크하는 동안 줄이 움직이지 않도록 보여 줄 챕터를 정해 둡니다.
const STEP = 5;
export function windowOf(b, p) {
  const key = targetKey(b.id) + ':' + p.quota, w = state.ui.todayWin;
  if (w && w.key === key && w.ids.every(function (i) { return b.chapters[i] && !isGroup(b.chapters, i); })) return w.ids;
  const open = p.items.filter(function (it) { return !it.done; }).slice(0, STEP), read = p.items.filter(function (it) { return it.done; });
  const ids = read.slice(Math.max(read.length - (STEP - open.length), 0)).concat(open).map(function (it) { return it.i; }).sort(function (a, c) { return a - c; });
  if (ids.length) state.ui.todayWin = { key: key, ids: ids };
  return ids;
}
// 다음에 보여 줄 챕터: 오늘 몫이 남았으면 그만큼까지만, 다 읽었으면 다섯 개 더
function nextOf(b, p, ids) {
  const rest = b.chapters.map(function (_, i) { return i; }).filter(function (i) { return !b.chapters[i].done && !isGroup(b.chapters, i) && ids.indexOf(i) < 0; });
  const open = ids.filter(function (i) { return !b.chapters[i].done; }).length, left = p.quota - p.read - open;
  return { ids: rest.slice(0, left > 0 ? Math.min(left, STEP) : STEP), open: open };
}
// 보이는 챕터를 다 읽었으면 다음 묶음으로 바꾸고, 남아 있으면 아래에 잇습니다. 새로 보인 첫 챕터를 돌려줍니다.
export function showMore(b) {
  const p = planOf(b), ids = windowOf(b, p), next = nextOf(b, p, ids);
  if (!next.ids.length) return -1;
  state.ui.todayTarget.set(targetKey(b.id), p.read + next.open + next.ids.length);
  state.ui.todayWin = { key: targetKey(b.id) + ':' + p.quota, ids: (next.open ? ids.concat(next.ids) : next.ids).sort(function (a, c) { return a - c; }) };
  return next.ids[0];
}
// 화면에 다시 들어왔을 때 보이던 챕터를 모두 읽은 상태면 다음 챕터부터 보여 줍니다.
export function refreshWindow() {
  const w = state.ui.todayWin, b = w && state.books.get(w.key.slice(0, w.key.lastIndexOf(':', w.key.lastIndexOf(':') - 1)));
  if (!b || w.ids.every(function (i) { return b.chapters[i] && b.chapters[i].done; })) state.ui.todayWin = null;
}

// 고른 책이 있으면 그 책, 없으면 가장 최근에 읽은 책. 오늘 끝낸 책은 그날 하루 그대로 보여 줍니다.
function todayBook(all) {
  const chosen = state.ui.todayId && all.find(function (x) { return x.b.id === state.ui.todayId; });
  if (chosen && chosen.m.L && (chosen.m.status !== 'done' || chosen.m.last === todayStr())) return chosen;
  return pickResume(all);
}

function dayText() {
  const d = new Date();
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEK[d.getDay()] + '요일';
}
function goalText(x) {
  if (x.m.status === 'done') return '';
  if (!x.b.goalDate) return '<button type="button" class="t-goal" data-act="goal-open" data-id="' + esc(x.b.id) + '">목표일 정하기</button>';
  const left = dnum(x.b.goalDate) - dnum(todayStr()), g = goalInfo(x.b, x.m);
  const text = left > 0 ? '목표일까지 ' + left + '일' : left === 0 ? '오늘이 목표일' : '목표일 ' + -left + '일 지남';
  return '<button type="button" class="t-goal' + (left < 0 ? ' late' : '') + '" data-act="goal-open" data-id="' + esc(x.b.id) + '"' + (g ? ' title="' + esc(g.text) + '"' : '') + '>' + text + '</button>';
}

function rowHtml(b, it, next) {
  return '<li class="t-item' + (it.done ? ' on' : it.i === next ? ' next' : '') + '"><button type="button" class="t-row" role="checkbox" aria-checked="' + (it.done ? 'true' : 'false') + '" data-act="today-check" data-id="' + esc(b.id) + '" data-i="' + it.i + '">' +
    '<span class="t-dot" aria-hidden="true">' + CHECK + '</span><span class="t-name">' + esc(it.t) + '</span>' + (it.p != null ? '<span class="t-page">' + it.p + '쪽</span>' : '') + '</button></li>';
}

function otherHtml(x) {
  const today = x.m.doneDates.filter(function (d) { return d === todayStr(); }).length;
  return '<button type="button" class="t-book" data-act="today-book" data-id="' + esc(x.b.id) + '">' + coverHtml(x.b) + '<span><b>' + esc(x.b.title) + '</b><small>' + (x.m.status === 'todo' ? '아직 시작 전' : Math.round(x.m.pct * 100) + '%' + (today ? ' · 오늘 ' + today + '챕터' : '')) + '</small></span></button>';
}

// 오늘 읽은 마지막 챕터에 바로 메모를 남깁니다. 메모가 이미 있으면 권하지 않습니다.
function memoLink(b, p) {
  const read = p.items.filter(function (it) { return it.done; }), it = read[read.length - 1];
  if (!it || b.chapters[it.i].memo) return '';
  return '<a class="t-memo" href="#book-' + esc(b.id) + '" data-act="jump" data-memo="1" data-id="' + esc(b.id) + '" data-i="' + it.i + '"><b>메모 남기기</b><span>' + esc(it.t) + '</span></a>';
}

// 오늘 마지막으로 체크한 챕터보다 앞에 있는데 아직 체크하지 않은 챕터들
export function gapOf(b, p) {
  const read = p.items.filter(function (it) { return it.done; }), last = read.length ? read[read.length - 1].i : -1;
  return p.items.filter(function (it) { return !it.done && it.i < last; }).map(function (it) { return it.i; });
}

export function todayView() {
  const all = allBooks(), title = '<p class="t-date">' + dayText() + '</p><h1 class="page">오늘</h1>';
  if (!all.length) return title + emptyHtml();
  const x = todayBook(all);
  const others = all.filter(function (o) { return o !== x && o.m.L && o.m.status === (x ? 'reading' : 'todo'); })
    .sort(function (a, b) { return (b.m.last || '').localeCompare(a.m.last || ''); });
  const books = function (name) { return others.length ? '<section class="t-side"><h2 class="sec">' + name + '</h2><div class="t-books">' + others.map(otherHtml).join('') + '</div></section>' : ''; };
  if (!x) {
    return title + '<p class="t-none">' + (others.length ? '지금 읽는 책이 없습니다. 아래에서 시작할 책을 골라 보세요.' : '지금 읽는 책이 없습니다. <a href="#add">책 추가</a>') + '</p>' + books('읽을 책');
  }
  const b = x.b, p = planOf(b), finished = x.m.status === 'done';
  const ids = windowOf(b, p), rows = ids.map(function (i) { const c = b.chapters[i]; return { i: i, t: c.t, p: c.p ?? null, done: !!c.done }; });
  const next = rows.find(function (it) { return !it.done; }), gap = gapOf(b, p), more = nextOf(b, p, ids), met = finished || p.read >= p.quota;
  const total = finished ? '책을 다 읽었습니다' : p.read >= p.quota ? '오늘 몫을 다 읽었습니다' : p.quota + '챕터 중 ' + p.read + '챕터';
  return title +
    '<div class="t-hero"><a href="#book-' + esc(b.id) + '">' + coverHtml(b, 'lg') + '<span class="t-info"><b>' + esc(b.title) + '</b><span>' + x.m.L + '챕터 중 ' + x.m.D + '챕터 읽음</span><span class="bar" aria-hidden="true"><i style="width:' + Math.round(x.m.pct * 100) + '%"></i></span></span></a>' + goalText(x) + '</div>' +
    '<div class="sec-h t-head"><h2 class="sec" tabindex="-1">오늘 읽을 챕터</h2><span role="status"' + (met ? ' class="met"' : '') + '>' + total + '</span></div>' +
    '<ul class="t-list" aria-label="오늘 읽을 챕터">' + rows.map(function (it) { return rowHtml(b, it, next ? next.i : -1); }).join('') + '</ul>' +
    // 아래 묶음은 늘 같은 자리에 두어, 첫 체크 때도 목록이 새로 그려지지 않게 합니다(patch.js).
    '<div class="t-foot">' + (finished ? '' : memoLink(b, p)) +
      (gap.length ? '<button type="button" class="t-link" data-act="today-fill" data-id="' + esc(b.id) + '">앞의 ' + gap.length + '챕터도 읽음</button>' : '') +
      (finished ? '<a class="t-link" href="#book-' + esc(b.id) + '">별점과 메모 남기기</a>' : more.ids.length ? '<button type="button" class="' + (more.open || met ? 't-link' : 'btn primary t-next') + '" data-act="today-more" data-id="' + esc(b.id) + '">' + (more.open ? more.ids.length + '챕터 더 보기' : '다음 ' + more.ids.length + '챕터 보기') + '</button>' : '') + '</div>' + books('다른 책');
}

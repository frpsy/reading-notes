// 서재: 핵심 독서 기능. 독서 활동 통계는 별도 화면에 표시합니다.
import { state } from "./state.js?v=107";
import { esc, fmt, ago } from "./util.js?v=107";
import { metrics as calcMetrics, dnum, todayStr, activityByDate, currentStreak, longestStreak, heatmapWeeks, heatmapMonths, nextLeafIndex, matchBook, searchMemos, highlightMemo, pickResume } from "./core.js?v=107";
import { SEARCH, PLUS, coverHtml, chipHtml, emptyHtml } from "./view-common.js?v=107";

function nextLine(b, m) {
  // 읽을 책은 '다음' 안내를 표시해 시작한 것처럼 보이지 않게 합니다.
  if (m.status !== 'reading') return '';
  var i = nextLeafIndex(b);
  return i < 0 ? '' : '<span class="book-next"><b>다음</b> ' + esc(b.chapters[i].t) + '</span>';
}
// 읽기 전과 완독한 책은 진행률이 늘 0%·100%라 막대 대신 분량, 읽은 기간, 별점을 보여 줍니다.
function sizeText(b, m) { return m.L + '챕터' + (b.totalPages ? ' · ' + b.totalPages + '쪽' : ''); }
function starsHtml(b) { return b.rating ? '<span class="rating" role="img" aria-label="별점 ' + b.rating + '점">' + '★'.repeat(b.rating) + '</span>' : ''; }
function bookRow(b, m) {
  var reading = m.status === 'reading', done = m.status === 'done', pct = Math.round(m.pct * 100);
  var sub = [b.author, done ? fmt(m.start) + ' – ' + fmt(m.endStr) : ''].filter(Boolean).map(esc).join(' · ');
  var parts;
  if (reading) {
    parts = [m.D + '/' + m.L + '챕터'];
    if (m.last) parts.push('마지막 기록 ' + ago(m.last));
    // 큰 퍼센트와 같은 값이면 반복하지 않고, 다를 때만 분량 기준을 보여 줍니다.
    if (m.pagePct != null && Math.round(m.pagePct * 100) !== pct) parts.push('분량 기준 ' + Math.round(m.pagePct * 100) + '%');
    if (m.last && dnum(todayStr()) - dnum(m.last) >= 7) parts.push('잠시 쉬는 중');
  } else parts = done ? [m.L + '챕터'].concat(m.days ? [m.days + '일 동안 읽음'] : []) : [sizeText(b, m)];
  return '<a class="book" href="#book-' + esc(b.id) + '">' + coverHtml(b) +
    '<span class="book-main"><span class="book-title">' + esc(b.title) + (b.example ? ' <span class="chip">예시</span>' : '') + '</span>' +
    '<span class="book-sub">' + sub + '</span>' +
    (reading ? '<span class="book-prog"><span class="bar"><i style="width:' + pct + '%"></i></span><b class="pct">' + pct + '%</b></span>' : '') +
    '<span class="book-meta">' + parts.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' · ') + (done && b.rating ? ' ' + starsHtml(b) : '') + '</span>' + nextLine(b, m) + '</span>' +
    '<span class="book-side">' + chipHtml(m) + '</span></a>';
}

// 서재 격자: 표지에 제목이 있으므로 아래에는 상태에 맞는 한 줄만 둡니다.
function tileHtml(b, m) {
  var pct = Math.round(m.pct * 100), reading = m.status === 'reading';
  var line = reading ? pct + '%' : m.status === 'done' ? esc(fmt(m.endStr)) + (b.rating ? ' ' + starsHtml(b) : '') : esc(sizeText(b, m));
  return '<a class="tile" href="#book-' + esc(b.id) + '">' + coverHtml(b, 'full', true) + (reading ? '<span class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' : '') + '<span class="tile-line">' + line + '</span></a>';
}
export function resumeBookId() { var x = pickResume(Array.from(state.books.values()).map(function (b) { return { b: b, m: calcMetrics(b) }; })); return x ? x.b.id : null; }

function activityHtml(list) {
  var map = activityByDate(list);
  if (!Object.keys(map).length) return '';
  var cur = currentStreak(map), best = longestStreak(map);
  var today = todayStr();
  var cols = heatmapWeeks(map, today, 12);
  var months = heatmapMonths(cols).map(function (label) { return '<span>' + label + '</span>'; }).join('');
  var cells = cols.map(function (col) {
    return col.map(function (d) {
      return '<i class="hc l' + d.level + (d.future ? ' fut' : '') + (d.date === today ? ' today' : '') + '"' + (d.future ? '' : ' title="' + esc(d.date.slice(5).replace('-', '/') + ' · ' + d.count + '챕터') + '"') + '></i>';
    }).join('');
  }).join('');
  // 연속 기록이 없으면 '0일 연속' 대신 사실만 적습니다.
  var head = cur ? '<b class="mono">' + cur + '</b><span>일 연속</span>' : '<span>연속 기록 없음</span>';
  return '<section class="activity" aria-label="최근 12주 독서 기록"><div class="act-h">' + head + '<span class="muted">· 최장 ' + best + '일</span></div>' +
    '<div class="heat-wrap"><span class="heat-days" aria-hidden="true"><i></i><i>월</i><i></i><i>수</i><i></i><i>금</i><i></i></span><span class="heat-months" aria-hidden="true">' + months + '</span>' +
    '<div class="heat" role="img" aria-label="최근 12주 동안 챕터를 읽은 날">' + cells + '</div></div>' +
    '<p class="heat-legend" aria-hidden="true"><span>최근 12주</span><span class="heat-scale">적게<i class="hc"></i><i class="hc l1"></i><i class="hc l2"></i><i class="hc l3"></i>많이</span></p></section>';
}

var SHELVES = [['reading', '읽는 중'], ['todo', '읽을 책'], ['done', '다 읽은 책']];
var NONE = { reading: '읽는 중인 책이 없습니다', todo: '읽을 책이 없습니다', done: '다 읽은 책이 없습니다' };

export function libraryView() {
  var ui = state.ui, open = ui.search || !!ui.q;
  var all = Array.from(state.books.values()).map(function (b) { return { b: b, m: calcMetrics(b) } });
  var head = '<div class="lib-head"><h1 class="page">서재</h1><div class="lib-actions">' +
    (all.length ? '<button type="button" class="ico" data-act="search-toggle" aria-expanded="' + open + '" aria-label="' + (open ? '검색 닫기' : '검색') + '">' + (open ? '닫기' : SEARCH) + '</button>' : '') +
    '<a class="ico" href="#add" aria-label="책 추가">' + PLUS + '</a></div></div>';
  if (!all.length) return head + emptyHtml();
  var order = { reading: 0, todo: 1, done: 2 };
  all.sort(function (a, c) {
    if (order[a.m.status] !== order[c.m.status]) return order[a.m.status] - order[c.m.status];
    if (a.m.status === 'reading') return (c.m.last || '').localeCompare(a.m.last || '');
    if (a.m.status === 'done') return (c.m.endStr || '').localeCompare(a.m.endStr || '');
    return (c.b.createdAt || 0) - (a.b.createdAt || 0);
  });
  // 아직 고르지 않았으면 책이 있는 첫 묶음을 보여 줍니다.
  var filter = ui.filter || all[0].m.status, q = ui.q;
  var tabs = '<div class="tabs" role="group" aria-label="상태"' + (q ? ' hidden' : '') + '>' + SHELVES.map(function (x) {
    return '<button type="button" class="tab" data-act="filter" data-v="' + x[0] + '" aria-pressed="' + (filter === x[0]) + '">' + x[1] + '</button>';
  }).join('') + '</div>';
  // 검색은 상태와 상관없이 모든 책과 메모에서 찾습니다.
  var list = all.filter(function (x) { return q ? matchBook(x.b, q) : x.m.status === filter; });
  var memoHits = q ? searchMemos(all.map(function (x) { return x.b }), q) : [];
  var rows = list.length ? (q ? '<div class="books">' + list.map(function (x) { return bookRow(x.b, x.m); }).join('') + '</div>' : '<div class="tiles' + (list.length > 4 ? ' many' : '') + '">' + list.map(function (x) { return tileHtml(x.b, x.m); }).join('') + '</div>')
    : memoHits.length ? '<div></div>'
    : '<div class="empty search-empty"><h2>' + (q ? '검색 결과가 없습니다' : NONE[filter]) + '</h2>' + (q ? '<p>제목, 저자, 메모에서 찾지 못했습니다.</p><button class="btn" type="button" data-act="reset-search">검색어 지우기</button>' : '') + '</div>';
  // 검색 전후로 덩어리 개수가 같아야 검색칸이 그대로 남아 한글 입력이 끊기지 않습니다.
  var search = open ? '<input type="search" class="search" data-act="search" value="' + esc(q) + '" placeholder="제목·저자·메모 검색" aria-label="제목·저자·메모 검색" autocomplete="off">' : '';
  var memoHtml = '<div class="memo-found">' + (memoHits.length ? '<div class="sec-h"><h2 class="sec">메모에서 찾음</h2></div><ul class="memo-hits">' + memoHits.map(function (h) {
    return '<li><a href="#book-' + esc(h.id) + '" data-act="jump" data-id="' + esc(h.id) + '" data-i="' + h.i + '"><span class="memo-hit-h"><b>' + esc(h.title) + '</b> · ' + esc(h.t) + '</span><span class="memo-hit-t">' + highlightMemo(h.text, q) + '</span></a></li>';
  }).join('') + '</ul>' : '') + '</div>';
  var status = '<p class="search-status" role="status">' + (q ? '책 ' + list.length + '권 · 메모 ' + memoHits.length + '개' : '') + '</p>';
  return head + search + tabs + status + rows + memoHtml;
}

export function activityView() {
  const books = Array.from(state.books.values());
  const map = activityByDate(books);
  const all = books.map(function (b) { return calcMetrics(b); });
  const year = String(new Date().getFullYear());
  let reading = 0, done = 0, doneYear = 0, week = 0;
  const today = dnum(todayStr());
  all.forEach(function (m) {
    if (m.status === 'reading') reading++;
    if (m.status === 'done') {
      done++;
      if (m.endStr && m.endStr.slice(0, 4) === year) doneYear++;
    }
    m.doneDates.forEach(function (date) {
      const day = dnum(date);
      if (day != null && day >= today - 6 && day <= today) week++;
    });
  });
  const strip = '<div class="strip"><div class="s"><b>' + reading + '</b><span>읽는 중</span></div>' +
    '<div class="s"><b>' + done + '</b><span>완독</span></div>' +
    '<a class="s" href="#year"><b>' + doneYear + '</b><span>올해 완독 · 연간 기록 ›</span></a>' +
    '<div class="s"><b>' + week + '</b><span>최근 7일 챕터</span></div></div>';
  return '<a class="back" href="#log">‹ 기록</a><h1 class="page">독서 활동</h1>' +
    '<section class="activity-page">' + strip + activityHtml(books) + '</section>';
}

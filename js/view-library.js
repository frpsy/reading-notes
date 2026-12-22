// 서재: 핵심 독서 기능. 독서 활동 통계는 별도 화면에 표시합니다.
import { state } from "./state.js?v=91";
import { esc, fmt, ago, hue } from "./util.js?v=91";
import { metrics as calcMetrics, dnum, todayStr, activityByDate, currentStreak, longestStreak, heatmapWeeks, heatmapMonths, nextLeafIndex, matchBook, searchMemos, highlightMemo, goalInfo, pickResume } from "./core.js?v=91";
import { coverHtml, chipHtml, emptyHtml } from "./view-common.js?v=91";

function nextLine(b, m) {
  // 독서 예정인 책은 '다음' 안내를 표시해 시작한 것처럼 보이지 않게 합니다.
  if (m.status !== 'reading') return '';
  var i = nextLeafIndex(b);
  return i < 0 ? '' : '<span class="book-next"><b>다음</b> ' + esc(b.chapters[i].t) + '</span>';
}
// 읽기 전과 완독한 책은 진행률이 늘 0%·100%라 막대 대신 분량, 읽은 기간, 별점을 보여 줍니다.
function sizeText(b, m) { return m.L + '챕터' + (b.totalPages ? ' · ' + b.totalPages + '쪽' : ''); }
function starsHtml(b) { return b.rating ? '<span class="rating" role="img" aria-label="별점 ' + b.rating + '점">' + '★'.repeat(b.rating) + '</span>' : ''; }
function bookRow(b, m, hideChip) {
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
  // 상태 칩은 탭이 이미 말해 주므로 검색 결과처럼 섞인 목록에서만 보여 줍니다.
  var side = hideChip ? '' : chipHtml(m);
  return '<a class="book" href="#book-' + esc(b.id) + '">' + coverHtml(b, false, m.status) +
    '<span class="book-main"><span class="book-title">' + esc(b.title) + (b.example ? ' <span class="chip">예시</span>' : '') + '</span>' +
    '<span class="book-sub">' + sub + '</span>' +
    (reading ? '<span class="book-prog"><span class="bar"><i style="width:' + pct + '%"></i></span><b class="pct">' + pct + '%</b></span>' : '') +
    '<span class="book-meta">' + parts.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' · ') + (done && b.rating ? ' ' + starsHtml(b) : '') + '</span>' + nextLine(b, m) + '</span>' +
    (side ? '<span class="book-side">' + side + '</span>' : '') + '</a>';
}

// 책장: 책등을 꽂아 보여 줍니다. 쪽수가 많을수록 두껍고, 읽는 중인 책에는 책갈피 끈이 달립니다.
// 손으로 누르면 책이 살짝 뽑히며 아래에 진행률이 나오고, 뽑힌 책을 다시 누르면 열립니다(키보드는 바로 열림, app.js).
function spineHtml(b, m, on) {
  var title = b.title || '?', h = hue(title), len = Array.from(title).length, two = len > 13;
  var wide = b.totalPages ? 2.4 + b.totalPages / 330 : 2.7 + m.L / 60;
  wide = Math.max(two ? 3.4 : 2.75, Math.min(4.5, wide));
  var tall = len > 10 ? 14.5 : 12.75 + h % 7 / 4;
  return '<a class="spine' + (on ? ' on' : '') + (m.status === 'reading' ? ' marked' : '') + (two ? ' two' : '') + '" href="#book-' + esc(b.id) + '" data-act="pick" data-id="' + esc(b.id) + '"' + (on ? ' aria-current="true"' : '') +
    ' style="--h:' + h + ';--w:' + wide.toFixed(2) + 'rem;--t:' + tall.toFixed(2) + 'rem"><span class="spine-body"><span class="spine-title">' + esc(title) + '</span></span></a>';
}
function pickHtml(b, m) {
  var pct = Math.round(m.pct * 100), g = goalInfo(b, m), i = nextLeafIndex(b), reading = m.status === 'reading';
  var lines = reading ? [i >= 0 ? '다음 챕터: ' + b.chapters[i].t : '', g ? g.short : m.D + '/' + m.L + '챕터' + (m.last ? ' · 마지막 기록 ' + ago(m.last) : '')]
    : m.status === 'done' ? [fmt(m.endStr) + ' 완독' + (m.days ? ' · ' + m.days + '일 동안 읽음' : '')] : [sizeText(b, m)];
  return '<div class="pick"><div class="pick-main"><h3>' + esc(b.title) + '</h3><p>' + (b.author ? esc(b.author) : '') + '</p></div>' +
    (reading ? '<strong class="pick-pct">' + pct + '%</strong><span class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' : m.status === 'done' ? starsHtml(b) : '') +
    '<p class="pick-line">' + lines.filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</p>' +
    '<a class="btn primary pick-open" href="#book-' + esc(b.id) + '"' + (reading && i >= 0 ? ' data-act="jump" data-id="' + esc(b.id) + '" data-i="' + i + '"' : '') + '>' + (reading ? '이어 읽기' : m.status === 'done' ? '기록 보기' : '읽기 시작') + '</a></div>';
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

// 고른 상태에 결과가 없을 때: 다른 상태에 찾은 책이 있으면 검색어를 둔 채 전체로 넘어갑니다.
function noneHtml(found) {
  var q = state.ui.q, name = { reading: '읽는 중인', todo: '독서 예정인', done: '완독한' }[state.ui.filter];
  var more = q && name && found;
  return '<div class="empty search-empty"><h2>' + (more ? name + ' 책에는 검색 결과가 없습니다' : q ? '검색 결과가 없습니다' : name + ' 책이 없습니다') + '</h2>' +
    (more ? '<button class="btn" type="button" data-act="filter" data-v="all">전체에서 ' + found + '권 보기</button>'
      : (q ? '<p>제목, 저자, 메모에서 찾지 못했습니다.</p>' : '') + '<button class="btn" type="button" data-act="reset-search">전체 서재 보기</button>') + '</div>';
}

export function libraryView() {
  var all = Array.from(state.books.values()).map(function (b) { return { b: b, m: calcMetrics(b) } });
  var cnt = { all: all.length, reading: 0, todo: 0, done: 0 };
  // 검색 중에는 탭 숫자도 찾은 책 수를 보여 줍니다.
  if (state.ui.q) cnt.all = 0;
  all.forEach(function (x) { if (!matchBook(x.b, state.ui.q)) return; cnt[x.m.status]++; if (state.ui.q) cnt.all++; });
  var head = '<div class="lib-head"><h1 class="page">서재</h1><div class="lib-actions"><a class="btn primary" href="#add">책 추가</a></div></div>';
  if (!all.length) {
    return head + emptyHtml();
  }
  var tabs = '<div class="tabs" role="group" aria-label="상태 필터">' + [['all', '전체'], ['reading', '읽는 중'], ['todo', '독서 예정'], ['done', '완독']].map(function (x) {
    return '<button type="button" class="tab' + (cnt[x[0]] === 0 ? ' zero' : '') + '" data-act="filter" data-v="' + x[0] + '" aria-pressed="' + (state.ui.filter === x[0]) + '">' + x[1] + '<em>' + cnt[x[0]] + '</em></button>';
  }).join('') + '</div>';
  var order = { reading: 0, todo: 1, done: 2 };
  var filtered = all.filter(function (x) { return state.ui.filter === 'all' || x.m.status === state.ui.filter; });
  var list = filtered.filter(function (x) { return matchBook(x.b, state.ui.q) });
  list.sort(function (a, c) {
    if (order[a.m.status] !== order[c.m.status]) return order[a.m.status] - order[c.m.status];
    if (a.m.status === 'reading') return (c.m.last || '').localeCompare(a.m.last || '');
    if (a.m.status === 'done') return (c.m.endStr || '').localeCompare(a.m.endStr || '');
    return (c.b.createdAt || 0) - (a.b.createdAt || 0);
  });
  var shelf = state.ui.filter === 'all' && !state.ui.q;
  if (shelf) {
    // 이어 읽는 책을 맨 앞에 꽂고, 고른 책이 없으면 첫 책을 뽑아 둡니다.
    var topId = resumeBookId();
    if (topId) list = list.filter(function (x) { return x.b.id === topId; }).concat(list.filter(function (x) { return x.b.id !== topId; }));
  }
  var picked = shelf && list.length ? (list.find(function (x) { return x.b.id === state.ui.pick; }) || list[0]) : null;
  var memoHits = state.ui.q ? searchMemos(filtered.map(function (x) { return x.b }), state.ui.q) : [];
  var rows = !list.length ? (memoHits.length ? '<div></div>' : noneHtml(cnt.all))
    : !shelf ? '<div class="books">' + list.map(function (x) { return bookRow(x.b, x.m, !state.ui.q); }).join('') + '</div>'
    : '<div class="shelves' + (cnt.todo && cnt.done ? ' pair' : '') + '">' + [['reading', '읽는 중'], ['todo', '독서 예정'], ['done', '완독한 책']].map(function (s) {
      var books = list.filter(function (x) { return x.m.status === s[0]; });
      if (!books.length) return '';
      return '<section class="library-shelf ' + s[0] + '" aria-label="' + s[1] + '"><h2 class="shelf-title">' + s[1] + '<span>' + books.length + '</span></h2><div class="spines">' +
        books.map(function (x) { return spineHtml(x.b, x.m, x === picked); }).join('') + '</div>' + (books.indexOf(picked) >= 0 ? pickHtml(picked.b, picked.m) : '') + '</section>';
    }).join('') + '</div>';
  var search = all.length > 0 ? '<input type="search" class="search" data-act="search" value="' + esc(state.ui.q) + '" placeholder="제목·저자·메모 검색" aria-label="제목·저자·메모 검색" autocomplete="off">' : '';
  // 검색 전후로 덩어리 개수가 같아야 검색칸이 그대로 남아 한글 입력이 끊기지 않습니다.
  var memoHtml = '<div class="memo-found">' + (memoHits.length ? '<div class="sec-h"><h2 class="sec">메모에서 찾음</h2></div><ul class="memo-hits">' + memoHits.map(function (h) {
    return '<li><a href="#book-' + esc(h.id) + '" data-act="jump" data-id="' + esc(h.id) + '" data-i="' + h.i + '"><span class="memo-hit-h"><b>' + esc(h.title) + '</b> · ' + esc(h.t) + '</span><span class="memo-hit-t">' + highlightMemo(h.text, state.ui.q) + '</span></a></li>';
  }).join('') + '</ul>' : '') + '</div>';
  var resultStatus = '<p class="search-status" role="status">' + (state.ui.q ? '책 ' + list.length + '권 · 메모 ' + memoHits.length + '개' : '') + '</p>';
  return head + search + tabs + resultStatus + rows + memoHtml;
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
  return '<a class="back" href="#log">← 기록</a><h1 class="page">독서 활동</h1>' +
    '<section class="activity-page">' + strip + activityHtml(books) + '</section>';
}

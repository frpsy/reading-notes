// 기록: 읽은 날 달력과 모든 책의 메모를 한곳에서 봅니다.
import { state } from "./state.js?v=91";
import { esc, fmt } from "./util.js?v=91";
import { monthLog, todayStr, allMemos, activityByDate, currentStreak } from "./core.js?v=91";
import { quoteHtml } from "./view-today.js?v=91";

export const MEMO_STEP = 10;
const DAY_MAX = 6; // 한 날에 이보다 많이 읽었으면 나머지는 접어 둡니다.

function calendarHtml(log, today, day) {
  const cells = ['일', '월', '화', '수', '목', '금', '토'].map(function (w) { return '<span class="cal-w" aria-hidden="true">' + w + '</span>'; });
  for (let k = 0; k < log.offset; k++) cells.push('<span></span>');
  for (let d = 1; d <= log.length; d++) {
    const date = log.ym + '-' + String(d).padStart(2, '0'), n = (log.days[date] || []).length, w = (log.offset + d - 1) % 7;
    const near = function (k) { return !!log.days[log.ym + '-' + String(d + k).padStart(2, '0')]; };
    const cls = 'cal-d' + (n ? ' on' : '') + (n && (w === 0 || !near(-1)) ? ' first' : '') + (n && (w === 6 || !near(1)) ? ' last' : '') + (date === today ? ' today' : '') + (date > today ? ' future' : '');
    cells.push(n ? '<button type="button" class="' + cls + '" data-act="log-day" data-v="' + date + '" aria-pressed="' + (day === date) + '" aria-label="' + (+log.ym.slice(5)) + '월 ' + d + '일, ' + n + '챕터 읽음"><b>' + d + '</b></button>'
      : '<span class="' + cls + '"><b>' + d + '</b></span>');
  }
  return '<div class="cal">' + cells.join('') + '</div>';
}

// 고른 날에 읽은 챕터. 줄을 누르면 책의 그 챕터로 바로 갑니다.
function dayHtml(log, day) {
  const items = log.days[day];
  if (!items) return '<div class="log-day" role="status"></div>';
  let last = null;
  const rows = items.map(function (x) {
    const head = x.id !== last ? '<h3>' + esc(x.title) + '</h3>' : '';
    last = x.id;
    return head + '<a class="log-ch" href="#book-' + esc(x.id) + '" data-act="jump" data-id="' + esc(x.id) + '" data-i="' + x.i + '"><span>' + esc(x.t) + '</span>' + (x.memo ? '<small>' + esc(x.memo) + '</small>' : '') + '</a>';
  });
  const rest = rows.length > DAY_MAX + 1 ? rows.splice(DAY_MAX) : [];
  return '<div class="log-day" role="status"><h2>' + (+day.slice(5, 7)) + '월 ' + (+day.slice(8)) + '일에 읽은 챕터<span>' + items.length + '</span></h2>' + rows.join('') +
    (rest.length ? '<details data-disclosure="log-' + day + '"><summary>' + rest.length + '챕터 더 보기</summary>' + rest.join('') + '</details>' : '') + '</div>';
}

function memosHtml(memos, today) {
  const count = new Map();
  memos.forEach(function (x) { const c = count.get(x.id) || { title: x.title, n: 0 }; c.n++; count.set(x.id, c); });
  const only = count.has(state.ui.logBook) ? state.ui.logBook : '';
  const list = only ? memos.filter(function (x) { return x.id === only; }) : memos;
  const shown = list.slice(0, state.ui.logMemos || MEMO_STEP), rest = list.length - shown.length;
  const when = function (d) { return !d ? '' : d.slice(0, 4) === today.slice(0, 4) ? (+d.slice(5, 7)) + '월 ' + (+d.slice(8)) + '일' : fmt(d); };
  const pick = count.size > 1 ? '<select class="log-book" data-act="log-book" aria-label="메모를 볼 책"><option value="">모든 책</option>' + Array.from(count).map(function (e) {
    return '<option value="' + esc(e[0]) + '"' + (e[0] === only ? ' selected' : '') + '>' + esc(e[1].title) + ' (' + e[1].n + ')</option>';
  }).join('') + '</select>' : '';
  return '<section class="t-sec log-memos"><div class="log-memos-h"><h2>모아 본 메모' + (memos.length ? '<span>' + list.length + '</span>' : '') + '</h2>' + pick + '</div>' +
    (memos.length ? shown.map(function (x) { return quoteHtml(x, when(x.date)); }).join('') : '<p class="log-hint">챕터나 책에 메모를 남기면 여기에 모입니다.</p>') +
    (rest ? '<button type="button" class="btn log-more" data-act="log-memos">메모 ' + Math.min(rest, MEMO_STEP) + '개 더 보기</button>' : '') + '</section>';
}

export function logView() {
  const today = todayStr(), now = today.slice(0, 7), ym = state.ui.logMonth || now;
  const books = Array.from(state.books.values()), log = monthLog(books, ym), map = activityByDate(books);
  const dates = Object.keys(map).sort(), first = dates.length ? dates[0].slice(0, 7) : now, latest = dates.length ? dates[dates.length - 1].slice(0, 7) : now;
  // 날을 고르지 않았으면 그 달에서 가장 최근에 읽은 날을 보여 줍니다.
  const day = log.days[state.ui.logDay] ? state.ui.logDay : Object.keys(log.days).sort().pop();
  const streak = ym === now ? currentStreak(map, today) : 0;
  const go = ym !== now ? [now, '이번 달 보기'] : !log.readDays && latest < now ? [latest, '최근 기록 보기'] : null;
  return '<div class="lib-head"><h1 class="page">기록</h1><div class="log-nav" role="group" aria-label="달 바꾸기">' +
      '<button type="button" data-act="log-month" data-key="prev" aria-label="이전 달"' + (ym <= first ? ' disabled' : '') + '>‹</button><span>' + ym.slice(0, 4) + '년 ' + (+ym.slice(5)) + '월</span>' +
      '<button type="button" data-act="log-month" data-key="next" aria-label="다음 달"' + (ym >= now ? ' disabled' : '') + '>›</button></div></div>' +
    '<div class="log-grid"><div><div class="log-top"><p class="log-lead">' + (log.readDays ? log.readDays + '일 동안 ' + log.chapters + '챕터를 읽었습니다' : '이 달에는 읽은 기록이 없습니다') + '</p>' +
    (streak > 1 ? '<p class="log-hint">' + streak + '일 연속으로 읽고 있습니다</p>' : '') + (go ? '<button type="button" class="log-go" data-act="log-go" data-v="' + go[0] + '">' + go[1] + '</button>' : '') + '</div>' +
    calendarHtml(log, today, day) + dayHtml(log, day) +
    '<div class="log-links"><a href="#year">연간 기록</a><a href="#activity">최근 12주 활동</a></div></div>' + memosHtml(allMemos(books), today) + '</div>';
}

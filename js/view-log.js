// 기록: 읽은 날 달력과 모든 책의 메모를 한곳에서 봅니다.
import { state } from "./state.js?v=87";
import { esc } from "./util.js?v=87";
import { monthLog, todayStr, allMemos } from "./core.js?v=87";
import { quoteHtml } from "./view-today.js?v=87";

export const MEMO_STEP = 10;

function calendarHtml(log, today) {
  const cells = ['일', '월', '화', '수', '목', '금', '토'].map(function (w) { return '<span class="cal-w" aria-hidden="true">' + w + '</span>'; });
  for (let k = 0; k < log.offset; k++) cells.push('<span></span>');
  for (let d = 1; d <= log.length; d++) {
    const date = log.ym + '-' + String(d).padStart(2, '0'), n = (log.days[date] || []).length, w = (log.offset + d - 1) % 7;
    const near = function (k) { return !!log.days[log.ym + '-' + String(d + k).padStart(2, '0')]; };
    const cls = 'cal-d' + (n ? ' on' : '') + (n && (w === 0 || !near(-1)) ? ' first' : '') + (n && (w === 6 || !near(1)) ? ' last' : '') + (date === today ? ' today' : '') + (date > today ? ' future' : '');
    cells.push(n ? '<button type="button" class="' + cls + '" data-act="log-day" data-v="' + date + '" aria-pressed="' + (state.ui.logDay === date) + '" aria-label="' + (+log.ym.slice(5)) + '월 ' + d + '일, ' + n + '챕터 읽음"><b>' + d + '</b></button>'
      : '<span class="' + cls + '"><b>' + d + '</b></span>');
  }
  return '<div class="cal">' + cells.join('') + '</div>';
}

function dayHtml(log) {
  const items = log.days[state.ui.logDay];
  if (!items) return '<div class="log-day" role="status">' + (log.readDays ? '<p class="log-hint">색칠된 날을 누르면 그날 읽은 챕터가 보입니다.</p>' : '') + '</div>';
  const byBook = new Map();
  items.forEach(function (x) { if (!byBook.has(x.id)) byBook.set(x.id, { title: x.title, list: [] }); byBook.get(x.id).list.push(x.t); });
  return '<div class="log-day" role="status"><h2>' + (+state.ui.logDay.slice(5, 7)) + '월 ' + (+state.ui.logDay.slice(8)) + '일에 읽은 챕터</h2>' + Array.from(byBook).map(function (e) {
    return '<p><a href="#book-' + esc(e[0]) + '">' + esc(e[1].title) + '</a>' + e[1].list.map(esc).join('<br>') + '</p>';
  }).join('') + '</div>';
}

export function logView() {
  const today = todayStr(), now = today.slice(0, 7), ym = state.ui.logMonth || now;
  const books = Array.from(state.books.values()), log = monthLog(books, ym), memos = allMemos(books);
  const shown = memos.slice(0, state.ui.logMemos || MEMO_STEP);
  return '<div class="lib-head"><h1 class="page">기록</h1><div class="log-nav" role="group" aria-label="달 바꾸기">' +
      '<button type="button" data-act="log-month" data-key="prev" aria-label="이전 달">‹</button><span>' + ym.slice(0, 4) + '년 ' + (+ym.slice(5)) + '월</span>' +
      '<button type="button" data-act="log-month" data-key="next" aria-label="다음 달"' + (ym >= now ? ' disabled' : '') + '>›</button></div></div>' +
    '<div class="log-grid"><div><p class="log-lead">' + (log.readDays ? log.readDays + '일 동안 ' + log.chapters + '챕터를 읽었습니다' : '이 달에는 읽은 기록이 없습니다') + '</p>' +
    calendarHtml(log, today) + dayHtml(log) +
    '<div class="log-links"><a href="#year">연간 기록</a><a href="#activity">최근 12주 활동</a></div></div>' +
    '<section class="t-sec log-memos"><h2>모아 본 메모' + (memos.length ? '<span>' + memos.length + '</span>' : '') + '</h2>' +
    (memos.length ? shown.map(quoteHtml).join('') : '<p class="log-hint">챕터나 책에 메모를 남기면 여기에 모입니다.</p>') +
    (shown.length < memos.length ? '<button type="button" class="btn log-more" data-act="log-memos">메모 더 보기</button>' : '') + '</section></div>';
}

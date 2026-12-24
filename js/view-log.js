// 기록: 읽은 날 달력과 고른 날의 챕터. 메모는 한 단계 안쪽 화면(#memos)에 모읍니다.
import { state } from "./state.js?v=104";
import { esc, fmt } from "./util.js?v=104";
import { monthLog, todayStr, allMemos, activityByDate } from "./core.js?v=104";

export const MEMO_STEP = 20;
const DAY_MAX = 6; // 한 날에 이보다 많이 읽었으면 나머지는 접어 둡니다.

function calendarHtml(log, today, day) {
  const cells = ['일', '월', '화', '수', '목', '금', '토'].map(function (w) { return '<span class="cal-w" aria-hidden="true">' + w + '</span>'; });
  for (let k = 0; k < log.offset; k++) cells.push('<span></span>');
  for (let d = 1; d <= log.length; d++) {
    const date = log.ym + '-' + String(d).padStart(2, '0'), n = (log.days[date] || []).length;
    const cls = 'cal-d' + (n ? ' on' : '') + (date === today ? ' today' : '') + (date > today ? ' future' : '');
    cells.push(n ? '<button type="button" class="' + cls + '" data-act="log-day" data-v="' + date + '" aria-pressed="' + (day === date) + '" aria-label="' + (+log.ym.slice(5)) + '월 ' + d + '일, ' + n + '챕터 읽음"><b>' + d + '</b></button>'
      : '<span class="' + cls + '"><b>' + d + '</b></span>');
  }
  return '<div class="cal">' + cells.join('') + '</div>';
}

// 고른 날에 읽은 챕터. 줄을 누르면 책의 그 챕터로 바로 갑니다.
function dayHtml(log, day) {
  const items = log.days[day];
  if (!items) return '<div class="log-day" role="status"></div>';
  const rows = items.map(function (x) {
    return '<a class="row" href="#book-' + esc(x.id) + '" data-act="jump" data-id="' + esc(x.id) + '" data-i="' + x.i + '"><span>' + esc(x.t) + '<small>' + esc(x.title) + '</small></span></a>';
  });
  const rest = rows.length > DAY_MAX + 1 ? rows.splice(DAY_MAX) : [];
  return '<div class="log-day" role="status"><h2 class="sec">' + (+day.slice(5, 7)) + '월 ' + (+day.slice(8)) + '일</h2><div class="rows">' + rows.join('') +
    (rest.length ? '<details data-disclosure="log-' + day + '"><summary>' + rest.length + '챕터 더 보기</summary>' + rest.join('') + '</details>' : '') + '</div></div>';
}

export function logView() {
  const today = todayStr(), now = today.slice(0, 7), ym = state.ui.logMonth || now;
  const books = Array.from(state.books.values()), log = monthLog(books, ym), map = activityByDate(books);
  const dates = Object.keys(map).sort(), first = dates.length ? dates[0].slice(0, 7) : now, latest = dates.length ? dates[dates.length - 1].slice(0, 7) : now;
  // 날을 고르지 않았으면 그 달에서 가장 최근에 읽은 날을 보여 줍니다.
  const day = log.days[state.ui.logDay] ? state.ui.logDay : Object.keys(log.days).sort().pop();
  const go = ym !== now ? [now, '이번 달 보기'] : !log.readDays && latest < now ? [latest, '최근 기록 보기'] : null;
  const row = function (href, name, value) { return '<a class="row" href="' + href + '"><span>' + name + '</span>' + (value ? '<em>' + value + '</em>' : '') + '</a>'; };
  return '<h1 class="page">기록</h1><section class="panel log-cal" aria-label="읽은 날"><div class="log-nav" role="group" aria-label="달 바꾸기"><h2>' + ym.slice(0, 4) + '년 ' + (+ym.slice(5)) + '월</h2>' +
      '<button type="button" data-act="log-month" data-key="prev" aria-label="이전 달"' + (ym <= first ? ' disabled' : '') + '>‹</button>' +
      '<button type="button" data-act="log-month" data-key="next" aria-label="다음 달"' + (ym >= now ? ' disabled' : '') + '>›</button></div>' +
    calendarHtml(log, today, day) + '<div class="log-sum"><p>' + (log.readDays ? '<b>' + log.readDays + '일</b> 동안 <b>' + log.chapters + '챕터</b>를 읽었습니다' : '이 달에는 읽은 기록이 없습니다') + '</p>' +
    (go ? '<button type="button" class="t-link log-go" data-act="log-go" data-v="' + go[0] + '">' + go[1] + '</button>' : '') + '</div></section>' +
    dayHtml(log, day) +
    '<nav class="rows log-links" aria-label="더 보기">' + row('#memos', '메모', allMemos(books).length) + row('#year', '연간 기록', now.slice(0, 4)) + row('#activity', '독서 활동', '최근 12주') + '</nav>';
}

// 모든 책의 메모를 최근 순으로 모은 화면
export function memosView() {
  const memos = allMemos(Array.from(state.books.values())), count = new Map(), year = todayStr().slice(0, 4);
  memos.forEach(function (x) { const c = count.get(x.id) || { title: x.title, n: 0 }; c.n++; count.set(x.id, c); });
  const only = count.has(state.ui.logBook) ? state.ui.logBook : '';
  const list = only ? memos.filter(function (x) { return x.id === only; }) : memos;
  const shown = list.slice(0, state.ui.logMemos || MEMO_STEP), rest = list.length - shown.length;
  const when = function (d) { return !d ? '' : d.slice(0, 4) === year ? (+d.slice(5, 7)) + '월 ' + (+d.slice(8)) + '일' : fmt(d); };
  const pick = count.size > 1 ? '<select class="log-book" data-act="log-book" aria-label="메모를 볼 책"><option value="">모든 책</option>' + Array.from(count).map(function (e) {
    return '<option value="' + esc(e[0]) + '"' + (e[0] === only ? ' selected' : '') + '>' + esc(e[1].title) + ' (' + e[1].n + ')</option>';
  }).join('') + '</select>' : '';
  return '<a class="back" href="#log">‹ 기록</a><h1 class="page">메모</h1>' + pick +
    (memos.length ? '<div class="rows">' + shown.map(function (x) {
      return '<a class="quote" href="#book-' + esc(x.id) + '" data-act="jump" data-id="' + esc(x.id) + '" data-i="' + x.i + '"><span class="quote-text">' + esc(x.memo) + '</span><span class="quote-src">' + [when(x.date), only ? '' : x.title, x.t].filter(Boolean).map(esc).join(' · ') + '</span></a>';
    }).join('') + '</div>' : '<div class="empty"><h2>아직 남긴 메모가 없습니다</h2><p>챕터나 책에 메모를 남기면 여기에 모입니다.</p></div>') +
    (rest ? '<button type="button" class="btn log-more" data-act="log-memos">메모 ' + Math.min(rest, MEMO_STEP) + '개 더 보기</button>' : '');
}

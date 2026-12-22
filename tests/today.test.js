import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const V = /js\/app\.js\?v=(\d+)/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1];
const { state } = await import('../js/state.js?v=' + V);
const { normalizeBook, todayPlan, todayStr, shiftMonth, monthLog, allMemos } = await import('../js/core.js?v=' + V);
const { todayView } = await import('../js/view-today.js?v=' + V);
const { logView, memosView } = await import('../js/view-log.js?v=' + V);

const T = '2026-12-22';
const mk = (n, done = {}, o = {}) => normalizeBook({ id: 'b', title: '책', startDate: '2026-12-01', ...o, chapters: Array.from({ length: n }, (_, i) => ({ t: `${i + 1}장`, lv: 0, p: o.noPage ? null : 10 + i * 10, done: done[i] || null, memo: '' })) });

test('오늘 몫: 목표가 없거나 지났으면 3챕터, 체크해도 목록과 몫이 그대로', () => {
  let p = todayPlan(mk(10), { today: T });
  assert.deepEqual([p.quota, p.items.map((x) => x.i), p.more], [3, [0, 1, 2], true]);
  p = todayPlan(mk(10, { 0: T, 1: T }), { today: T });
  assert.deepEqual([p.quota, p.read, p.items.map((x) => x.i)], [3, 2, [0, 1, 2]]);
  assert.equal(todayPlan(mk(10, {}, { goalDate: '2026-12-20' }), { today: T }).quota, 3);
  assert.equal(todayPlan(mk(2), { today: T }).quota, 2);
});

test('오늘 몫: 목표일까지 나누고 하루 동안 흔들리지 않음', () => {
  const goalDate = '2027-01-02'; // 11일 뒤
  assert.equal(todayPlan(mk(82, {}, { goalDate }), { today: T }).quota, 8);
  assert.equal(todayPlan(mk(82, { 0: T, 1: T, 2: T }, { goalDate }), { today: T }).quota, 8);
  assert.equal(todayPlan(mk(5, {}, { goalDate: T }), { today: T }).quota, 5);
  const big = todayPlan(mk(60, {}, { goalDate: T }), { today: T });
  assert.deepEqual([big.quota, big.items.length, big.more], [60, 12, true]);
});

test('오늘 몫: 더 보기, 다 읽은 책, 쪽 범위', () => {
  assert.equal(todayPlan(mk(10, { 0: T }), { today: T, target: 6 }).items.length, 6);
  const all = todayPlan(mk(2, { 0: '2026-12-01', 1: T }), { today: T });
  assert.deepEqual([all.items.map((x) => x.i), all.more], [[1], false]);
  assert.deepEqual(todayPlan(mk(10), { today: T }).pages, { from: 10, to: 39 });
  assert.equal(todayPlan(mk(10, { 1: '2026-12-01' }), { today: T }).pages, null, '건너뛴 챕터가 있으면 범위 없음');
  assert.equal(todayPlan(mk(10, {}, { noPage: true }), { today: T }).pages, null);
  assert.deepEqual(todayPlan(mk(0), { today: T }).items, []);
});

test('기록: 달 이동, 한 달 달력, 메모 모음', () => {
  assert.deepEqual([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)], ['2027-01', '2025-12']);
  const b = mk(4, { 0: '2026-12-01', 1: '2026-12-01', 2: '2026-11-30' });
  const m = monthLog([b], '2026-12');
  assert.deepEqual([m.chapters, m.readDays, m.offset, m.length], [2, 1, 2, 31]);
  b.chapters[2].memo = '지난달'; b.chapters[0].memo = '이번 달'; b.chapters[3].memo = '날짜 없음'; b.note = '독서 메모';
  assert.deepEqual(allMemos([b]).map((x) => x.memo), ['이번 달', '독서 메모', '지난달', '날짜 없음']);
});

test('오늘·기록 화면: 빈 상태와 제목·메모 이스케이프', () => {
  state.books.clear();
  assert.match(todayView(), /아직 담은 책이 없습니다/);
  assert.match(logView(), /이 달에는 읽은 기록이 없습니다/);
  const b = mk(4, { 0: todayStr() }, { title: '<b>책</b>' });
  b.chapters[1].memo = '<i>메모</i>'; b.chapters[1].t = '<u>장</u>';
  state.books.set('b', b);
  for (const html of [todayView(), logView(), memosView()]) { assert.doesNotMatch(html, /<b>책|<i>메모|<u>장/); assert.match(html, /&lt;b&gt;책/); }
  assert.match(memosView(), /&lt;i&gt;메모/);
  assert.match(todayView(), /role="status">3챕터 중 1챕터</);
  state.books.clear();
});

test('기록: 최근 읽은 날이 먼저 보이고, 달 이동 한계와 책별 메모', () => {
  state.books.clear();
  const a = mk(10, Object.fromEntries([...Array(9).keys()].map((i) => [i, '2026-10-05'])), { id: 'a', title: '가' }), b = mk(4, { 0: '2026-09-03' }, { id: 'b', title: '나' });
  a.id = 'a'; b.id = 'b'; a.chapters[0].memo = '가 메모'; b.chapters[0].memo = '나 메모';
  state.books.set('a', a); state.books.set('b', b);
  state.ui.logMonth = '2026-10'; state.ui.logDay = null;
  let html = logView();
  assert.match(html, /10월 5일</); assert.match(html, /3챕터 더 보기/);
  assert.match(html, /class="row" href="#book-a" data-act="jump" data-id="a" data-i="0"/);
  assert.match(html, /이번 달 보기/); assert.doesNotMatch(html, /이전 달" disabled/);
  state.ui.logBook = 'b'; state.ui.logMonth = '2026-09'; html = logView();
  assert.match(html, /이전 달" disabled/);
  html = memosView();
  assert.match(html, /나 메모<\/span>/); assert.doesNotMatch(html, /quote-text">가 메모/);
  state.ui.logBook = ''; state.ui.logMonth = null; state.books.clear();
});

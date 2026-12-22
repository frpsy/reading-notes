import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const V = /js\/app\.js\?v=(\d+)/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1];
const { state } = await import('../js/state.js?v=' + V);
const { normalizeBook } = await import('../js/core.js?v=' + V);
const { libraryView } = await import('../js/view-library.js?v=' + V);

function book(id, title, date, options = {}) {
  return normalizeBook({
    id, title, createdAt: options.createdAt || 1, startDate: options.todo ? null : '2026-10-01',
    chapters: [
      { t: '첫 번째 장', lv: 0, done: options.todo ? null : date },
      { t: '두 번째 장', lv: 0, done: options.completed ? date : null },
    ],
  });
}
function reset(...books) {
  state.books.clear();
  for (const b of books) state.books.set(b.id, b);
  state.ui.filter = ''; state.ui.q = ''; state.ui.search = false;
}

const tiles = (html) => [...html.matchAll(/<a class="tile" href="#book-([^"]+)"/g)].map((m) => m[1]);

test('서재: 책이 없으면 빈 상태, 고르지 않았으면 책이 있는 첫 묶음', () => {
  reset();
  assert.match(libraryView(), /아직 담은 책이 없습니다/);
  reset(book('todo', '읽을 책 하나', null, { todo: true }), book('done', '완독', '2026-10-20', { completed: true }));
  assert.deepEqual(tiles(libraryView()), ['todo']);
  assert.match(libraryView(), /data-v="todo" aria-pressed="true"/);
  state.ui.filter = 'reading';
  assert.match(libraryView(), /읽는 중인 책이 없습니다/);
});

test('서재: 최근에 읽은 책이 맨 앞이고 제목은 글자로만 표시', () => {
  reset(book('older', '먼저 읽은 책', '2026-10-02'), book('recent', '새로운 <책>', '2026-10-29'));
  const html = libraryView();
  assert.deepEqual(tiles(html), ['recent', 'older']);
  assert.match(html, /새로운 &lt;책&gt;/);
  assert.doesNotMatch(html, /새로운 <책>/);
  assert.match(html, /tile-line">50%/);
});

test('독서 활동: 요일·월 표시와 오늘 칸, 연속 기록이 없으면 0 대신 문구', async () => {
  const { activityView } = await import('../js/view-library.js?v=' + V);
  reset(book('old', '지난 책', '2026-10-01', { completed: true }));
  const html = activityView();
  assert.match(html, /class="heat-days"[^>]*><i><\/i><i>월<\/i>/);
  assert.match(html, /class="heat-months"/);
  assert.equal((html.match(/hc[^"]* today"/g) || []).length, 1);
  assert.match(html, /연속 기록 없음/);
  assert.doesNotMatch(html, /<b class="mono">0<\/b><span>일 연속/);
});

test('검색: 모든 묶음에서 찾고, 메모에서만 찾으면 결과 없음 문구를 띄우지 않음', () => {
  reset(...[{ id: 'a', title: '가나', chapters: [{ t: '1장', lv: 0, done: '2026-01-01', memo: '바다 이야기' }, { t: '2장', lv: 0, done: null, memo: '' }] },
    { id: 'b', title: '바람', chapters: [{ t: '1장', lv: 0, done: null, memo: '' }] }].map((b) => normalizeBook(b)));
  assert.doesNotMatch(libraryView(), /type="search"/);
  state.ui.filter = 'reading'; state.ui.q = '바람';
  assert.match(libraryView(), /type="search"/);
  assert.match(libraryView(), /<a class="book" href="#book-b"/);
  state.ui.q = '바다';
  assert.doesNotMatch(libraryView(), /search-empty/);
  assert.match(libraryView(), /memo-hits/);
  state.ui.q = '없는말';
  assert.match(libraryView(), /검색 결과가 없습니다/);
  reset();
});

test('서재: 읽을 책은 분량, 다 읽은 책은 완독일과 별점만', () => {
  reset(...[{ id: 'w', title: '예정', totalPages: 300, chapters: [{ t: '1장', lv: 0, done: null, memo: '' }] },
    { id: 'd', title: '완독', rating: 4, startDate: '2026-01-01', chapters: [{ t: '1장', lv: 0, done: '2026-01-03', memo: '' }] }].map((b) => normalizeBook(b)));
  state.ui.filter = 'todo';
  assert.match(libraryView(), /1챕터 · 300쪽/); assert.doesNotMatch(libraryView(), /class="bar"/);
  state.ui.filter = 'done';
  assert.match(libraryView(), /2026\.01\.03/); assert.match(libraryView(), /별점 4점/); assert.doesNotMatch(libraryView(), /class="bar"/);
  reset();
});

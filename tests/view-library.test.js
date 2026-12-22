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
  state.ui.filter = 'all'; state.ui.q = '';
}

const spines = (html) => [...html.matchAll(/<a class="(spine[^"]*)" href="#book-([^"]+)"/g)].map((m) => ({ cls: m[1], id: m[2] }));

test('서재: 책이 없으면 빈 상태, 있으면 상태별 책장', () => {
  reset();
  assert.match(libraryView(), /아직 담은 책이 없습니다/);
  reset(book('todo', '독서 예정', null, { todo: true }), book('done', '완독', '2026-10-20', { completed: true }));
  assert.deepEqual(spines(libraryView()).map((x) => x.id), ['todo', 'done']);
});

test('서재: 이어 읽는 책이 맨 앞에 뽑혀 있고 제목은 글자로만 표시', () => {
  reset(book('older', '먼저 읽은 책', '2026-10-02'), book('recent', '새로운 <책>', '2026-10-29'));
  const html = libraryView(), list = spines(html);
  assert.equal(list[0].id, 'recent');
  assert.deepEqual(list.filter((x) => / on\b/.test(x.cls)).map((x) => x.id), ['recent']);
  assert.match(html, /새로운 &lt;책&gt;/);
  assert.doesNotMatch(html, /새로운 <책>/);
  assert.match(html, /pick-pct">50%/);
  assert.match(html, /다음 챕터: 두 번째 장/);
  state.ui.pick = 'older';
  assert.deepEqual(spines(libraryView()).filter((x) => / on\b/.test(x.cls)).map((x) => x.id), ['older']);
  state.ui.pick = null;
});

test('서재: 끈은 읽는 중인 책에만, 필터·검색 때는 목록으로', () => {
  reset(book('r', '읽는 책', '2026-10-02'), book('w', '예정 책', null, { todo: true }), book('d', '끝난 책', '2026-10-02', { completed: true }));
  assert.deepEqual(spines(libraryView()).filter((x) => /marked/.test(x.cls)).map((x) => x.id), ['r']);
  state.ui.filter = 'reading';
  assert.equal(spines(libraryView()).length, 0);
  assert.match(libraryView(), /<a class="book" href="#book-r"/);
  state.ui.filter = 'all'; state.ui.q = '예정';
  assert.match(libraryView(), /<a class="book" href="#book-w"/);
  state.ui.q = '';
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

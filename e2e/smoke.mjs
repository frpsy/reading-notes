// 테스트 전용 Firebase 대역으로 로그인·저장 복구·주요 화면을 검증합니다.
// 실행: npm run e2e (Playwright 필요. CI 는 workflow 에서 설치합니다)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/reading-notes(?=\/)/, ""); // 배포 경로(/reading-notes/) 흉내
  if (p.endsWith("/")) p += "index.html";
  const file = normalize(join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "access-control-allow-origin":"*" }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://localhost:${server.address().port}/`;

const XSS = '<img src=x onerror="window.__xss=1">';
const browser = await chromium.launch();
let failed = false;
async function step(name, fn) {
  try { await fn(); console.log("ok -", name); }
  catch (e) { failed = true; console.log("not ok -", name, "\n ", e.stack || e.message); }
}

try {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.route('**/js/config.js*', route => route.fulfill({contentType:'text/javascript',body:'export const firebaseConfig = {apiKey:"test",projectId:"test"}; export const allowedEmails = ["owner@example.com"];'}));
  await ctx.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({contentType:'text/javascript',body:'export * from ' + JSON.stringify(base + 'e2e/firebase-fixture.js') + ';'}));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  const view = page.locator("#view");
  async function editNote(text) {
    await page.locator('#d-note').waitFor({state:'attached'});
    if (!(await page.locator('#d-note').isVisible())) {
      const preview = page.locator('.note-panel .memo-preview');
      if (await page.locator('.note-panel .note-short .memo-edit-tap').count()) await page.locator('.note-panel .note-short .memo-edit-tap').click();
      else if (await preview.count()) {
        if (!(await preview.evaluate(el => el.open))) await preview.locator('summary').click();
        await preview.locator('.memo-edit-tap').click();
      } else await page.locator('.note-editor > summary').click();
    }
    await page.fill('#d-note',text);
  }
  // 서재는 상태별로 나눠 보여 주므로, 찾는 책이 있는 묶음을 골라 줍니다.
  const TABS = ['reading', 'todo', 'done'];
  async function inShelf(text, from = view) {
    await from.locator('.tabs, .empty').first().waitFor();
    const tile = from.locator('a.tile', { hasText: text });
    for (const v of TABS) { await from.locator(`[data-act="filter"][data-v="${v}"]`).click(); if (await tile.count()) break; }
    return tile;
  }
  async function firstShelf() { await view.locator('.tabs').waitFor(); for (const v of TABS) { await view.locator(`[data-act="filter"][data-v="${v}"]`).click(); if (await view.locator('a.tile').count()) return; } }
  async function shelfCount(text) {
    let n = 0;
    for (const v of TABS) { await view.locator(`[data-act="filter"][data-v="${v}"]`).click(); n += await view.locator('a.tile', text ? { hasText: text } : {}).count(); }
    await firstShelf();
    return n;
  }
  async function openSearch() { if (!(await page.locator('input[data-act="search"]').count())) await page.click('[data-act="search-toggle"]'); return page.locator('input[data-act="search"]'); }
  async function editChapterMemo(index=0, context=page) {
    const row=context.locator('.chapters > li.ch.leaf').nth(index);
    await row.waitFor();
    const preview=row.locator('.ch-memo .memo-preview');
    if (!(await preview.count())) {
      await row.locator('.chapter-options > summary').click();
      await row.locator('.chapter-options-body [data-act="memo"]').click();
      return;
    }
    if (!(await preview.evaluate(el => el.open))) await preview.locator('summary').click();
    await preview.locator('button.memo-edit-tap').click();
  }


  await step('로그인 화면: 작은 모바일과 확대 화면에서 가로 넘침 없음', async () => {
    await page.locator('[data-act="login"]').waitFor();
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({width, height:844});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.ok((await page.locator('[data-act="login"]').boundingBox()).height >= 44);
      if (process.env.DESIGN_SCREENSHOT_DIR) {
        await mkdir(process.env.DESIGN_SCREENSHOT_DIR,{recursive:true});
        await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'welcome-' + width + '.png'),fullPage:true});
      }
    }
  });

  await step("로그인 실패는 한국어로 안내", async () => {
    await page.locator('[data-act="login"]').waitFor();
    await page.evaluate(() => { window.__loginFail = 'auth/popup-blocked'; });
    await page.click('[data-act="login"]');
    await view.getByText(/팝업 차단을 해제/).waitFor();
    assert.ok(!/Firebase: Error/.test(await view.innerText()));
    await page.evaluate(() => { window.__loginFail = null; });
  });

  await step("허용되지 않은 계정은 거부하고 데이터에 접근하지 않음", async () => {
    await page.evaluate(() => localStorage.setItem('e2e-email', 'stranger@example.com'));
    await page.click('[data-act="login"]');
    await view.getByText('stranger@example.com 계정은 이 앱을 쓸 수 없습니다.').waitFor();
    assert.equal(await view.locator('a.tile, a.book').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('e2e-signed-in')), null, '즉시 로그아웃');
    await page.evaluate(() => localStorage.removeItem('e2e-email'));
  });

  await step("체험 버튼 없이 구글 로그인 후 시작", async () => {
    await page.locator('[data-act="login"]').waitFor();
    assert.equal(await page.locator('[data-act="trial"]').count(), 0);
    assert.equal(await page.locator('#sync-copy').isVisible(), false);
    await page.click('[data-act="login"]');
    await view.getByRole("heading", { name: "오늘" }).waitFor();
    assert.equal(await page.locator('#sync-copy').isVisible(), false);
  });

  await step('시작 화면: 켤 때 보였다가 스스로 걷히고, 움직임 줄이기에서는 바로 걷힘', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const p = await ctx.newPage();
      await p.emulateMedia({ reducedMotion });
      await p.addInitScript(() => { window.__splash = 0; new MutationObserver(() => { if (document.getElementById('splash')) window.__splash = 1; }).observe(document, { childList: true, subtree: true }); });
      await p.goto(base);
      await p.locator('#splash').waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await p.evaluate(() => window.__splash), 1, '시작 화면이 있었음');
      await p.locator('#tabbar a[data-tab="library"]').click();
      await p.getByRole('heading', { name: '서재' }).waitFor();
      if (reducedMotion === 'reduce') assert.equal(await p.evaluate(() => document.getAnimations().length), 0, '움직임 없음');
      await p.close();
    }
    // 앱 파일을 받지 못해도 시작 화면에 갇히지 않습니다.
    const p = await ctx.newPage();
    await p.route('**/js/app.js*', (r) => r.abort());
    await p.goto(base);
    await p.waitForFunction(() => getComputedStyle(document.getElementById('splash')).visibility === 'hidden', null, { timeout: 9000 });
    await p.close();
  });

  await step("설정 화면: 글자 크기·계정·기록 관리 분리", async () => {
    await page.goto(base + '#settings');
    await view.getByRole('heading', {name:'설정'}).waitFor();
    assert.equal(await page.locator('#theme').count(), 0, '밝은 화면 하나만 씀');
    assert.equal(await view.locator('[data-act="logout"]').count(), 1);
    assert.equal(await view.locator('a[href="#records"]').count(), 1);
    await page.goto(base + '#settings');
    await page.locator('#fs-up').click();
    await page.locator('#fs-up').click();
    assert.equal(await page.evaluate(() => document.documentElement.style.fontSize), '110%');
    assert.equal(await page.locator('#fs-val').innerText(), '110%');
    await page.reload();
    await page.locator('#fs-val').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.style.fontSize), '110%', '글자 크기 유지');
    assert.equal(await page.locator('#fs-val').innerText(), '110%');
    await page.locator('#fs-reset').click();
    assert.equal(await page.evaluate(() => document.documentElement.style.fontSize), '');
    assert.equal(await page.locator('#fs-reset').isDisabled(), true);
    assert.equal(await page.locator('#fs-reset').isVisible(), false, '기본 크기면 되돌리는 단추를 숨김');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'fs-up', '초점을 잃지 않음');
    await page.goto(base + '#library');
    assert.equal(await view.locator('[data-act="logout"]').count(), 0);
    assert.equal(await view.locator('a[href="#records"]').count(), 0);
    assert.equal(await view.locator('[data-act="catadd"]').count(), 0);
  });

  await step('정상 저장 상태의 상단 버튼은 표시하지 않고, 동기화 상태는 유지', async () => {
    await page.goto(base + '#library');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    assert.equal(await page.locator('#sync').isVisible(), false);
    assert.equal(await page.locator('#settings-link').isVisible(), true);
    assert.equal(await page.locator('#settings-link svg').count(), 1, '설정 버튼은 톱니바퀴 아이콘');
    assert.equal(await page.locator('#settings-link').getAttribute('aria-label'), '설정');
    assert.equal((await page.locator('#settings-link').innerText()).trim(), '');
    const gb = await page.locator('#settings-link').boundingBox(); assert.ok(gb.width >= 44 && gb.height >= 44, '설정 버튼 터치 영역 44px 이상');
  });

  await step("준비된 책 담기: 독서 예정에 추가하고 독서 시작은 하지 않음", async () => {
    await page.goto(base + '#catalog');
    await page.locator('[data-act="catadd"]').first().click();
    await page.waitForURL(/#library$/);
    const added = view.locator('a.tile, a.book').first();
    await added.waitFor();
    assert.equal(await page.locator('[data-act="filter"][data-v="todo"]').getAttribute('aria-pressed'), 'true', '독서 예정 목록이 바로 보임');
    // 상태는 필터·묶음 제목이 알려 주므로 카드에는 칩 대신 '아직 시작 전'만 표시합니다(디자인 v7).
    assert.equal(await added.locator('.book-prog').count(), 0, '시작하지 않은 책에는 진행 막대가 없음');
    assert.equal(await added.locator('.chip').count(), 0, '필터된 목록 카드에는 상태 칩 없음');
    assert.equal(await added.locator('.book-next').count(), 0, '시작 전에는 이어 읽기 안내 없음');
    const key = (await added.getAttribute('href')).slice('#book-'.length);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    const saved = await page.evaluate(id => JSON.parse(localStorage.getItem('e2e-books'))[id], key);
    assert.equal(saved.startDate, null, '책 담기로 시작일을 기록하지 않음');
    assert.equal(saved.endDate, null);
    assert.equal(saved.goalDate, null);
    assert.ok(saved.chapters.every(c => c.done == null), '챕터 모두 미완료');
  });

  await step("챕터 체크 → 알림창 없이 반영, 다시 누르면 취소", async () => {
    await firstShelf(); await view.locator("a.tile, a.book").first().click();
    await page.waitForURL(/#book-/);
    assert.match(await page.locator('.prog .of').innerText(), /중 0챕터/, '책을 열기만 하면 독서 시작하지 않음');
    const prog = view.locator(".prog .of");
    const before = await prog.textContent();
    await page.click('[data-act="nextdone"]');
    assert.match(await prog.innerText(), /중 1챕터/, '첫 챕터를 완료해야 읽기 시작');
    assert.notEqual(await prog.textContent(), before);
    assert.equal(await page.locator('#toast').isVisible(), false, '체크할 때 알림창이 뜨지 않음');
    await page.locator('.ch.leaf .chk[aria-checked="true"]').last().click(); // 다시 누르면 취소
    assert.equal(await prog.textContent(), before);
    assert.equal(await page.locator('#toast').isVisible(), false, '취소할 때도 알림창이 뜨지 않음');
  });

  await step("새로고침해도 기록 유지", async () => {
    await page.click('[data-act="nextdone"]');
    await page.waitForTimeout(600); // 저장 지연(350ms) 대기
    const after = await view.locator(".prog .of").textContent();
    await page.reload();
    await view.locator(".prog .of").waitFor();
    assert.equal(await view.locator(".prog .of").textContent(), after);
  });

  await step('책과 기록 우선 배치·접힌 통계·책 설정 메뉴', async () => {
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('.book-insights').getAttribute('open'), null);
    assert.equal(await page.locator('#d-start').isVisible(), false);
    assert.ok(await page.locator('.chapters').evaluate(el => el.getBoundingClientRect().top < window.innerHeight));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.locator('.book-menu > summary').click();
    assert.equal(await page.locator('a[href^="#edit-"]').isVisible(), true);
    await page.locator('.book-menu > summary').press('Escape');
    assert.equal(await page.locator('a[href^="#edit-"]').isVisible(), false);
    const options = page.locator('.chapter-options').first();
    assert.equal(await options.locator('input[type=date]').isVisible(), false);
    await options.locator('summary').click();
    assert.equal(await options.locator('input[type=date]').isVisible(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await options.locator('input[type=date]').fill('2026-10-30');
    await options.locator('input[type=date]').press('Tab');
    assert.equal(await page.locator('.chapter-options').first().getAttribute('open'), '');
    await page.locator('.chapter-options').first().locator('summary').press('Escape');
    assert.equal(await page.locator('.chapter-options').first().getAttribute('open'), null);
    await page.locator('.book-insights > summary').click();
    assert.equal(await page.locator('#d-start').isVisible(), true);
    await page.locator('.book-insights > summary').click();
    if (process.env.DESIGN_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0,0));
      await mkdir(process.env.DESIGN_SCREENSHOT_DIR,{recursive:true});
      await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'detail-mobile.png')});
    }
    await page.goto(base + '#library');
    await view.locator('a.tile, a.book').first().waitFor();
    assert.equal(await page.locator('.library-insights').count(), 0);
    assert.equal(await page.locator('.tabs .tab').count(), 3, '상태는 셋으로만 나눔');
    assert.equal(await page.locator('input[data-act="search"]').count(), 0, '검색칸은 돋보기를 눌러야 보임');
    assert.equal(await page.locator('.heat').isVisible(), false);
    // 오늘 화면(첫 화면): 책을 열지 않고 챕터를 체크하고, 다시 눌러 취소합니다.
    {
      await page.goto(base);
      await page.locator('#tabbar a[data-tab="today"][aria-current="page"]').waitFor();
      const todayRow = page.locator('.t-row[aria-checked="false"]').first();
      await todayRow.waitFor();
      assert.ok((await todayRow.boundingBox()).height >= 44);
      const i = await todayRow.getAttribute('data-i'), same = page.locator('.t-row[data-i="' + i + '"]');
      const count = await page.locator('.t-row').count();
      await todayRow.click();
      await page.waitForFunction((k) => document.querySelector('.t-row[data-i="' + k + '"]')?.getAttribute('aria-checked') === 'true', i);
      assert.equal(await page.locator('.t-row').count(), count, '체크해도 목록이 줄지 않음');
      assert.equal(await page.locator('#toast').isVisible(), false);
      // 방금 읽은 챕터에 바로 메모를 남길 수 있습니다.
      await page.locator('.t-memo').click();
      await page.locator('textarea[data-act="memotext"][data-i="' + i + '"]').waitFor();
      await page.click('button.memo-done');
      await page.click('a.back');
      await same.click();
      await page.waitForFunction((k) => document.querySelector('.t-row[data-i="' + k + '"]')?.getAttribute('aria-checked') === 'false', i);
      // 뒤쪽 챕터를 먼저 체크하면 앞의 빈 챕터를 한 번에 채우고 되돌릴 수 있습니다.
      if (await page.locator('.t-row[aria-checked="false"]').count() > 1) {
        const open = await page.locator('.t-row[aria-checked="false"]').count();
        await page.evaluate(() => { document.querySelector('.t-list').__keep = true; });
        await page.locator('.t-row[aria-checked="false"]').last().click();
        assert.equal(await page.evaluate(() => document.querySelector('.t-list').__keep), true, '체크해도 목록을 새로 그리지 않음');
        await page.locator('[data-act="today-fill"]').click();
        assert.equal(await page.locator('.t-row[aria-checked="false"]').count(), 0);
        await page.locator('#toast [data-undo]').click();
        await page.waitForFunction((n) => document.querySelectorAll('.t-row[aria-checked="false"]').length === n, open - 1);
        await page.locator('.t-row[aria-checked="true"]').last().click();
        await page.waitForFunction((n) => document.querySelectorAll('.t-row[aria-checked="false"]').length === n, open);
      } else assert.fail('시험 자료에 남은 챕터가 두 개 이상 필요합니다');
      // 오늘에서 연 책의 뒤로 가기는 오늘로 돌아옵니다.
      await page.click('.t-hero a');
      await page.locator('a.back[href="#today"]').click();
      await page.locator('.t-row').first().waitFor();
      // 홈 화면 바로가기 주소 #resume은 이어 읽는 책을 엽니다.
      const href = await page.locator('.t-hero a').getAttribute('href');
      await page.goto(base + '#resume');
      await page.waitForFunction((h) => location.hash === h, href);
      assert.equal(await page.locator('#tabbar').isVisible(), false, '책 상세에서는 탭을 숨김');
      // 넓은 화면에서는 책 상세에서도 머리줄 탭으로 바로 옮겨 갈 수 있습니다.
      const size = page.viewportSize();
      await page.setViewportSize({ width: 1280, height: 800 });
      assert.equal(await page.locator('#tabbar a[aria-current="page"]').isVisible(), true, 'PC 책 상세에는 탭이 보임');
      // 읽은 줄과 안 읽은 줄(메모 없는 줄)의 높이가 같아야 합니다.
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const h = await page.evaluate(() => { const f = (s) => { const e = Array.from(document.querySelectorAll(s)).find(x => !x.querySelector('.ch-memo') && x.querySelector('.ch-title').getClientRects()[0].height < 40); return e && e.getBoundingClientRect().height; }; return [f('.ch.leaf.done'), f('.ch.leaf:not(.done)')]; });
        if (h[0] && h[1]) assert.ok(Math.abs(h[0] - h[1]) < 1, width + ' 줄 높이 ' + h);
      }
      await page.setViewportSize(size);
      // 줄의 '읽음' 날짜를 누르면 체크는 그대로 두고 ⋯ 메뉴의 날짜 칸을 엽니다.
      const row = page.locator('.chapters > li.ch.leaf.done').first();
      const dateBtn = row.locator('button.ch-date');
      await dateBtn.click();
      assert.equal(await row.getAttribute('class').then(c => c.includes('done')), true);
      assert.equal(await row.locator('details.chapter-options').evaluate(d => d.open), true);
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.act), 'chdate');
      await row.locator('details.chapter-options > summary').click();
      await page.goto(base + '#library');
      await view.locator('a.tile').first().waitFor();
    }
    if (process.env.DESIGN_SCREENSHOT_DIR) await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'library-mobile.png')});
    await page.setViewportSize({width:320,height:844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (process.env.DESIGN_SCREENSHOT_DIR) await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'library-320.png')});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#settings-link').isVisible(), false, '휴대폰 서재에는 검색과 책 추가만');
    await page.click('#tabbar a[data-tab="log"]');
    await page.click('#settings-link');
    await view.getByText('설정', {exact:true}).first().waitFor();
    await page.click('#tabbar a[data-tab="log"]');
    await page.locator('.cal').waitFor();
    // 시험 자료의 기록이 있는 달까지 거슬러 갑니다.
    for (let k = 0; k < 60 && !(await page.locator('.cal-d.on').count()); k++) await page.click('[data-act="log-month"][data-key="prev"]');
    await page.locator('.cal-d.on').first().click();
    await page.locator('.log-day h2').waitFor();
    // 첫 기록이 있는 달보다 앞으로는 가지 않고, 달을 옮긴 뒤에도 초점이 화살표에 남습니다.
    for (let k = 0; k < 60 && await page.locator('[data-act="log-month"][data-key="prev"]').isEnabled(); k++) await page.click('[data-act="log-month"][data-key="prev"]');
    assert.equal(await page.locator('[data-key="prev"]').isDisabled(), true, '첫 기록 달에서 멈춤');
    if (await page.locator('.log-go').count()) {
      await page.click('.log-go');
      assert.equal(await page.locator('[data-key="next"]').isDisabled(), true, '이번 달로 돌아옴');
      await page.click('[data-act="log-month"][data-key="prev"]');
      assert.match(await page.evaluate(() => document.activeElement?.dataset?.key || ''), /prev|next/, '달을 옮겨도 초점 유지');
    }
    await page.click('a[href="#activity"]');
    await page.locator('.heat').waitFor({state:'visible'});
    await page.goto(base + '#library');
    await page.setViewportSize({width:1280,height:900});
    if (process.env.DESIGN_SCREENSHOT_DIR) await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'library-desktop.png')});
  });

  await step("제목·목차·메모의 HTML 은 글자로만 표시", async () => {
    await page.goto(base + "#add");
    await page.fill("#f-title", "제목 " + XSS);
    await page.locator('#f-more').evaluate((d) => { d.open = true; });
    await page.fill("#f-author", XSS);
    await page.fill("#f-toc", "1장 " + XSS + "\n2장 <script>window.__xss=2</script>");
    await page.click('#bookForm button[type="submit"]');
    await page.waitForURL(/#book-/);
    // 이스케이프가 빠지면 이 글자가 그대로 나오지 않아 시간 초과로 실패합니다.
    await view.locator("h1", { hasText: "제목 <img src=x" }).waitFor({ timeout: 5000 });
    await editChapterMemo();
    await page.fill('textarea[data-act="memotext"]', XSS);
    await page.locator("h1").click();
    await page.goto(base + "#library");
    await view.locator("a.tile, a.book").first().waitFor();
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await view.locator("img").count(), 0);
  });

  await step("서재 검색(입력 중 커서 유지)", async () => {
    await page.goto(base + "#library");
    const q = await openSearch();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'search', '돋보기를 누르면 바로 입력');
    // 첫 글자를 칠 때 입력칸을 새로 만들면 한글 조합이 끊깁니다.
    await q.evaluate(el => { window.__q = el; });
    await q.fill("인생");
    assert.equal(await q.evaluate(el => el === window.__q), true, "검색칸은 그대로 남음");
    await page.keyboard.type("의");
    assert.equal(await q.inputValue(), "인생의");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "search");
    assert.equal(await view.locator("a.tile, a.book").count(), 1);
    await q.fill("없는책제목");
    await view.getByText("검색 결과가 없습니다").waitFor();
    await q.fill("");
  });

  await step("메모 모아보기", async () => {
    await (await inShelf("제목 <img")).evaluate(el => el.click());
    await page.locator("details.memos > summary").click();
    await page.locator("details.memos li", { hasText: "<img src=x" }).waitFor();
    await page.locator('textarea[data-act="memotext"]').fill("다시 쓴 메모");
    await page.locator('button.memo-done').click(); // 저장하면 자동으로 닫힘
    assert.equal(await page.locator('textarea[data-act="memotext"]').count(), 0);
    if (!(await page.locator("details.memos[open]").count())) await page.locator("details.memos > summary").click(); // 다시 그리면 접힘
    await page.locator("details.memos[open] li", { hasText: "다시 쓴 메모" }).waitFor();
    assert.equal(await page.locator("button.memo-btn", { hasText: "메모 닫기" }).count(), 0);
  });

  await step("연간 기록", async () => {
    await page.goto(base + "#library");
    await page.click('#tabbar a[data-tab="log"]');
    await page.click('.log-links a[href="#year"]');
    await view.getByText("년 독서 기록").waitFor();
    assert.equal(await view.locator(".months .mo").count(), 12);
  });

  await step('메모 입력 직후 포커스 이동 없이 새로고침해도 복구', async () => {
    await page.goto(base + '#library');
    await (await inShelf('제목 <img')).evaluate(el => el.click());
    await editNote( '입력 직후에도 남는 메모');
    const pending = await page.evaluate(() => Object.keys(localStorage).filter(k=>k.startsWith('chaekgalpi-pending-v1:')).length);
    assert.ok(pending > 0);
    await page.reload();
    await page.locator('#d-note').waitFor({state:'attached'});
    assert.equal(await page.locator('#d-note').inputValue(), '입력 직후에도 남는 메모');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
  });

  await step('두 탭의 서로 다른 챕터 변경을 모두 보존', async () => {
    const other = await ctx.newPage();
    await other.goto(page.url());
    await other.locator('#d-note').waitFor({state:'attached'});
    await page.evaluate(() => { window.__writeDelay = 300; });
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').first().fill('첫 탭의 메모');
    await editChapterMemo(1,other);
    await other.locator('textarea[data-act="memotext"]').fill('둘째 탭의 메모');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await other.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.reload();
    await view.getByText('첫 탭의 메모', {exact:true}).first().waitFor();
    await view.getByText('둘째 탭의 메모', {exact:true}).first().waitFor();
    await other.close();
  });

  await step('오프라인 입력은 기기에 보관하고 재연결 시 자동 전송', async () => {
    await ctx.setOffline(true);
    await editNote( '오프라인에서 쓴 메모');
    await page.locator('#sync[data-state="offline"]').waitFor();
    await ctx.setOffline(false);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.reload();
    await page.locator('#d-note').waitFor({state:'attached'});
    assert.equal(await page.locator('#d-note').inputValue(), '오프라인에서 쓴 메모');
  });

  await step('일시 오류는 한국어로 안내하고 자동으로 다시 보내 저장', async () => {
    await page.evaluate(() => { window.__transientFailures = 1; });
    await editNote( '자동 재시도 확인');
    await page.locator('#sync[data-state="error"]').waitFor();
    const msg = await page.locator('#sync-detail').innerText();
    assert.match(msg, /서버에 연결하지 못했습니다.*자동으로 다시 보냅니다/);
    assert.ok(!/client is offline/.test(msg), '영문 원문 미노출');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached', timeout: 10000 });
    const saved = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('e2e-books'))).some(b => b.note === '자동 재시도 확인'));
    assert.ok(saved);
  });

  await step('삭제 실패 기록을 보관하고 버튼으로 다시 삭제', async () => {
    await page.evaluate(() => { window.__failWrites = true; });
    await page.locator('.book-menu > summary').click();
    await page.click('[data-act="del"]');
    await page.click('[data-act="delyes"]');
    await page.locator('#sync[data-state="error"]').waitFor();
    const count = await page.evaluate(() => Object.keys(localStorage).filter(k=>k.startsWith('chaekgalpi-pending-v1:')).length);
    assert.ok(count > 0);
    await page.evaluate(() => { window.__failWrites = false; });
    await page.click('#sync');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    assert.equal(await shelfCount('제목 <img'), 0);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k=>k.startsWith('chaekgalpi-pending-v1:')).length), 0);
  });

  await step('저장 공간 부족을 표시하고 공간 확보 후 재시도', async () => {
    await firstShelf(); await view.locator('a.tile, a.book').first().click();
    await page.evaluate(() => {
      window.__originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (k.startsWith('chaekgalpi-pending-v1:')) throw new DOMException('quota','QuotaExceededError');
        return window.__originalSetItem.call(this,k,v);
      };
    });
    await editNote( '저장 공간 복구 후 남는 메모');
    await page.locator('#sync[data-state="error"]').waitFor();
    assert.match(await page.locator('#sync-detail').innerText(), /창을 닫지 말고/);
    await page.evaluate(() => { Storage.prototype.setItem = window.__originalSetItem; });
    await page.click('#sync');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.reload(); await page.locator('#d-note').waitFor({state:'attached'});
    assert.equal(await page.locator('#d-note').inputValue(), '저장 공간 복구 후 남는 메모');
  });

  await step('로컬 보관 실패 시 책 삭제를 확정하지 않고 기록을 유지', async () => {
    const originalUrl = page.url();
    const id = originalUrl.split('#book-')[1];
    assert.ok(id, '책 상세 화면이어야 함');
    await page.evaluate(() => {
      window.__quotaSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (k.startsWith('chaekgalpi-pending-v1:')) throw new DOMException('quota','QuotaExceededError');
        return window.__quotaSet.call(this,k,v);
      };
    });
    try {
      await page.locator('.book-menu > summary').click();
      await page.click('[data-act="del"]');
      await page.click('[data-act="delyes"]');
      await page.locator('#sync[data-state="error"]').waitFor();
      assert.equal(page.url(), originalUrl, '보관 실패 시 책 상세에서 나가면 안 됨');
      assert.ok(await page.locator('.chapters > li.leaf').count() > 0, '챕터 기록이 남아야 함');
      assert.equal(await page.evaluate(id => !!JSON.parse(localStorage.getItem('e2e-books'))[id], id), true);
    } finally {
      await page.evaluate(() => { Storage.prototype.setItem = window.__quotaSet; });
    }
    await page.reload();
    await page.locator('.chapters > li.leaf').first().waitFor();
    assert.equal(page.url(), originalUrl);
  });

  await step('목차에서 기록 있는 챕터 제목을 바꾸면 저장 전 경고, 확인해야 저장', async () => {
    const id = page.url().split('#book-')[1];
    const leaf = await page.evaluate(id => {
      const docs = JSON.parse(localStorage.getItem('e2e-books')), ch = docs[id].chapters;
      const i = ch.findIndex(c => c.done || c.memo); return i < 0 ? null : ch[i].t;
    }, id);
    assert.ok(leaf, '기록 있는 챕터가 있어야 함');
    await page.goto(page.url().replace(/#.*/, '#edit-' + id));
    const toc = await page.locator('#f-toc').inputValue();
    await page.fill('#f-toc', toc.replace(leaf, leaf + ' (바꾼 제목)'));
    await page.click('#f-submit');
    await page.locator('#f-lost', { hasText: leaf }).waitFor();
    assert.equal(await page.locator('#f-submit').innerText(), '기록 삭제하고 저장');
    assert.match(page.url(), /#edit-/, '경고만 보이고 저장되지 않음');
    await page.locator('#f-toc').press('End'); await page.locator('#f-toc').type(' ');
    assert.equal(await page.locator('#f-lost').isVisible(), false, '목차를 다시 고치면 경고 초기화');
    await page.click('a.btn[href="#book-' + id + '"]');
    await page.waitForURL(/#book-/);
    const kept = await page.evaluate(([id, t]) => JSON.parse(localStorage.getItem('e2e-books'))[id].chapters.some(c => c.t === t), [id, leaf]);
    assert.ok(kept, '취소하면 원래 기록 유지');
  });

  await step('메모 입력창에 저장 상태 문구가 없고, 보관 실패는 상단에 알림', async () => {
    await editChapterMemo();
    const ta = page.locator('textarea[data-act="memotext"]').first();
    await ta.fill('보관 확인');
    assert.equal(await page.locator('[data-memo-saved]').count(), 0);
    assert.ok(!/저장|보관/.test(await page.locator('.memo-foot').innerText()), '입력창 아래에 저장·보관 문구가 없음: ' + await page.locator('.memo-foot').innerText());
    assert.equal(await page.locator('[data-memo-count]').innerText(), '5/2000');
    await page.evaluate(() => { window.__realSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith('chaekgalpi-pending')) throw new Error('quota'); return window.__realSet.call(this, k, v); }; });
    await ta.fill('보관 실패');
    await page.locator('#sync[data-state="error"]').waitFor();
    assert.match(await page.locator('#sync-detail').innerText(), /기기에 보관하지 못했습니다/);
    await page.evaluate(() => { Storage.prototype.setItem = window.__realSet; });
    await ta.fill('보관 확인');
    await page.locator('button.memo-done').click();
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
  });

  await step('동시 목차 충돌은 원본을 보존하고 새 책으로 복구', async () => {
    const id = page.url().split('#book-')[1];
    await page.locator('.book-menu > summary').click();
    await page.click('a[href="#edit-' + id + '"]');
    const toc = await page.locator('#f-toc').inputValue();
    await page.evaluate(id => {
      const docs = JSON.parse(localStorage.getItem('e2e-books'));
      docs[id].chapters[0].t = '다른 기기의 목차';
      localStorage.setItem('e2e-books',JSON.stringify(docs));
    }, id);
    await page.fill('#f-toc', '이 기기의 목차\n' + toc.split('\n').slice(1).join('\n'));
    await page.click('#bookForm button[type="submit"]');
    if (await page.locator('#f-lost').isVisible()) await page.click('#f-submit'); // 첫 챕터 기록이 있으면 삭제 경고를 확인
    await page.locator('#sync[data-state="error"]').waitFor();
    assert.equal(await page.locator('#sync-copy').isVisible(), true);
    await page.click('#sync-copy');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    assert.equal(await page.locator('#sync-copy').isVisible(), false);
    const result = await page.evaluate(id => {
      const docs = JSON.parse(localStorage.getItem('e2e-books'));
      return { original:docs[id].chapters[0].t, copies:Object.entries(docs).filter(([k])=>k!==id).map(([,b])=>b.chapters[0].t) };
    }, id);
    assert.equal(result.original, '다른 기기의 목차');
    assert.ok(result.copies.includes('이 기기의 목차'));
  });

  await step('모바일 메모: 펼쳐 읽은 본문을 다시 눌러 편집·글자 수·자동 늘어남', async () => {
    await page.setViewportSize({width:390,height:844});
    await editChapterMemo();
    // 메모 편집 진입 후 챕터 옵션이 남아 있으면 미리보기 탭을 가로막습니다.
    assert.equal(await page.locator('.chapter-options[open]').count(), 0, '메모 편집 시 챕터 옵션은 닫혀야 함');
    const ta = page.locator('textarea[data-act="memotext"]').first();
    const h0 = (await ta.boundingBox()).height;
    await ta.fill('짧은 메모');
    assert.equal(await page.locator('[data-memo-count]').innerText(), '5/2000');
    await ta.fill(Array.from({length:30}, (_, i) => '줄 ' + i).join('\n'));
    assert.ok((await ta.boundingBox()).height > h0);
    await ta.fill('짧은 메모');
    await page.locator('button.memo-done').click();
    assert.equal(await page.locator('textarea[data-act="memotext"]').count(), 0);
    assert.equal(await page.locator('.ch.leaf .memo-btn.has').count(),0,'기록된 메모에는 연필 버튼을 표시하지 않음');
    await page.locator('.chapters .memo-tap').first().click();
    assert.equal(await page.locator('textarea[data-act="memotext"]').count(),0,'첫 탭은 읽기만 펼침');
    await page.locator('.chapters .memo-edit-tap').first().click();
    assert.equal(await page.locator('textarea[data-act="memotext"]').first().inputValue(), '짧은 메모');
    await page.locator('button.memo-done').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  });

  await step('메모를 모두 지우면 되돌리기로 복구', async () => {
    await editChapterMemo();
    const ta = page.locator('textarea[data-act="memotext"]').first();
    await ta.fill('지울 메모'); await page.locator('button.memo-done').click();
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').first().fill('');
    await page.locator('button.memo-done').click();
    await page.locator('#toast', { hasText: '메모를 지웠습니다' }).waitFor();
    await page.click('[data-undo]');
    await page.locator('.memo-tap', { hasText: '지울 메모' }).waitFor();
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
  });

  await step('서재 메모 검색 → 해당 챕터로 이동, 뒤로 가면 서재 스크롤 복원', async () => {
    const id = page.url().split('#book-')[1];
    await page.goto(page.url().replace(/#.*/, '#library'));
    await openSearch();
    await page.locator('input[data-act="search"]').fill('지울');
    await page.locator('.memo-hits a', { hasText: '지울 메모' }).click();
    await page.waitForURL(new RegExp('#book-' + id));
    await page.locator('.ch.flash .memo-tap', { hasText: '지울 메모' }).waitFor();
    await page.goto(page.url().replace(/#.*/, '#library'));
    await page.locator('input[data-act="search"]').fill('');
    await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 400); });
    await page.waitForTimeout(100);
    await page.evaluate(() => document.querySelector('a.tile, a.book').click()); // 스크롤을 건드리지 않고 누름(사용자가 보던 자리 그대로)
    await page.waitForURL(/#book-/);
    await page.goBack();
    await page.waitForURL(/#library/);
    await page.waitForFunction(() => Math.abs(window.scrollY - 400) < 5);
    await page.evaluate(() => { document.body.style.minHeight = ''; });
  });

  await step('다음 챕터가 바로 보이면 「읽던 곳으로」를 두지 않음', async () => {
    await page.locator('a.tile, a.book').first().click();
    await page.waitForURL(/#book-/);
    await page.locator('.ch.next').waitFor();
    assert.equal(await page.locator('.chapter-heading [data-act="jump"]').count(), 0);
  });

  await step('긴 메모 미리보기·펼치기·접기와 원문 보존', async () => {
    const long = '🙂 긴 메모의 앞부분입니다. '.repeat(15) + '\n마지막 문장 <img src=x onerror="window.__xss=1">';
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').first().fill(long);
    await page.locator('button.memo-done').first().click();
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    const preview = page.locator('.chapters .ch-memo .memo-preview').first();
    assert.ok((await preview.locator('.memo-excerpt').boundingBox()).height < 80, '목록 메모는 2줄 미리보기');
    assert.equal(await preview.locator('.memo-text').textContent(), long, '원문은 그대로');
    const checked = await page.locator('.ch.leaf .chk').first().getAttribute('aria-checked');
    await preview.locator('summary').click();
    assert.equal(await preview.locator('.memo-text').innerText(), long);
    assert.equal(await page.locator('textarea[data-act="memotext"]').count(), 0, '펼쳐 읽기는 편집을 열지 않음');
    assert.equal(await page.locator('.ch.leaf .chk').first().getAttribute('aria-checked'), checked, '메모를 펼쳐도 진도 불변');
    await preview.locator('summary').click();
    await editChapterMemo();
    assert.equal(await page.locator('textarea[data-act="memotext"]').first().inputValue(), long);
    await page.locator('button.memo-done').click();
    await page.locator('details.memos > summary').click();
    const collected = page.locator('details.memos .memo-preview').first();
    assert.equal(await collected.locator('.memo-text').isVisible(), false);
    await collected.locator('summary').click();
    assert.equal(await collected.locator('.memo-text').innerText(), long);
    await editNote( long);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.reload();
    await page.locator('.note-editor').waitFor({state:'attached'});
    assert.equal(await page.locator('#d-note').isVisible(), false);
    await editNote(long);
    assert.equal(await page.locator('#d-note').inputValue(), long);
    await page.locator('.note-editor > summary').click();
    assert.equal(await page.locator('#d-note').isVisible(), false);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (process.env.DESIGN_SCREENSHOT_DIR) {
      await page.locator('.ch-memo').first().scrollIntoViewIfNeeded();
      await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'memo-compact-mobile.png'),fullPage:false});
    }
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await view.locator('img').count(), 0);
  });

  await step('펼친 메모의 앞쪽 빈 줄 제거·원문 보존·본문 밀착', async () => {
    await editChapterMemo();
    const original = '첫 문장\n다음 문장';
    await page.locator('textarea[data-act="memotext"]').first().fill(original);
    await page.locator('button.memo-done').first().click();
    const preview = page.locator('.ch-memo .memo-preview').first();
    await preview.locator('summary').click();
    const display = preview.locator('.memo-edit-tap');
    assert.equal(await display.innerText(),'첫 문장\n다음 문장','읽기 화면의 문단 유지');
    const bounds = await Promise.all([preview.locator('summary').boundingBox(),display.boundingBox()]);
    assert.ok(bounds[1].y-bounds[0].y-bounds[0].height <= 8,'접기 라벨과 본문 사이 빈 공간 방지');
    await display.click();
    assert.equal(await page.locator('textarea[data-act="memotext"]').first().inputValue(),original,'편집 시 내부 줄바꿈 원문 보존');
    await page.locator('button.memo-done').first().click();
  });

  await step('같은 책은 서재에 한 권만: 추가하려 하면 기존 책을 알려 주고 막음', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    const title = (await view.locator('a.tile .cover b').first().innerText()).replace(/\s*예시$/, '').trim();
    const before = await shelfCount();
    await page.goto(page.url().replace(/#.*/, '#add'));
    await page.fill('#f-title', ' ' + title + ' ');
    await page.fill('#f-toc', '1장');
    await page.click('#f-submit');
    await page.locator('#f-lost', { hasText: '이미 같은 책' }).waitFor();
    assert.equal(await page.locator('#f-submit').innerText(), '책 추가');
    assert.match(page.url(), /#add/);
    await page.click('#f-submit'); await page.waitForTimeout(300);
    assert.match(page.url(), /#add/, '다시 눌러도 추가되지 않음');
    await page.fill('#f-title', title + ' 2');
    assert.equal(await page.locator('#f-lost').isVisible(), false, '제목을 고치면 경고 초기화');
    await page.goto(page.url().replace(/#.*/, '#library'));
    assert.equal(await shelfCount(), before);
  });

  await step('기기가 다크 모드여도 밝은 화면 유지, 본문·보조 글자·입력란 대비', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(page.url().replace(/#.*/, '#library'));
    await firstShelf(); await view.locator('a.tile, a.book').first().click();
    await page.waitForURL(/#book-/);
    await page.locator('.chapters .ch-title').first().waitFor();
    await page.locator('#d-rating').waitFor({ state: 'attached' });
    const r = await page.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const bg = getComputedStyle(document.body).backgroundColor;
      const pick = (sel, prop = 'color') => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
      return { bg, scheme: matchMedia('(prefers-color-scheme: dark)').matches, body: ratio(getComputedStyle(document.body).color, bg), muted: ratio(pick('.count') || pick('.pg') || pick('.by'), bg),
        title: ratio(pick('.ch-title'), bg), field: ratio(pick('#d-note', 'borderTopColor'), pick('.note-panel', 'backgroundColor')) };
    });
    assert.ok(r.scheme);
    assert.equal(r.bg, 'rgb(247, 248, 252)');
    assert.ok(r.body >= 4.5 && r.title >= 4.5 && r.muted >= 4.5, JSON.stringify(r));
    assert.ok(r.field >= 3, '입력란 테두리 ' + r.field);
    await page.emulateMedia({ colorScheme: 'light' });
  });

  await step('배포 하위 경로(/reading-notes/)에서도 같은 기록으로 동작', async () => {
    const sub = await ctx.newPage();
    await sub.goto(base + 'reading-notes/#library');
    await sub.locator('#view :is(a.tile, a.book)').first().waitFor();
    await sub.locator('#view :is(a.tile, a.book)').first().click();
    await sub.waitForURL(/\/reading-notes\/#book-/);
    await sub.locator('.chapters .ch').first().waitFor();
    assert.equal(new URL(sub.url()).pathname, '/reading-notes/');
    await sub.close();
  });

  await step('챕터 제목을 눌러도 체크·해제(누르는 영역 확대)', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    await firstShelf(); await view.locator('a.tile, a.book').first().click();
    await page.waitForURL(/#book-/);
    const row = page.locator('.ch.next');
    const title = await row.locator('.ch-hit').innerText();
    await row.locator('.ch-hit').click();
    const li = page.locator('.ch.leaf', { has: page.locator('.ch-hit', { hasText: title.replace(/\s*다음$/, '') }) }).first();
    assert.equal(await li.locator('.chk').getAttribute('aria-checked'), 'true');
    await li.locator('.ch-hit').click();
    assert.equal(await li.locator('.chk').getAttribute('aria-checked'), 'false');
    // 회귀 방지: CSS 후반의 모바일 미디어쿼리가 체크 버튼을 다시 축소하지 못하도록
    // 각 화면 너비에서 실제 계산된 렌더링 크기를 검증합니다.
    const originalViewport = page.viewportSize();
    try {
      for (const width of [320, 375, 390, 430, 600, 601, 768]) {
        await page.setViewportSize({ width, height: 844 });
        for (const selector of ['.ch.leaf .chk', '.ch.group .chk']) {
          const checks = page.locator(selector);
          if (!(await checks.count())) continue;
          const box = await checks.first().boundingBox();
          assert.ok(box && box.width >= 32 && box.height >= 32,
            `${width}px ${selector}: 체크 버튼의 실제 크기는 최소 32×32px이어야 합니다 (현재 ${box?.width}×${box?.height}px)`);
        }
      }
    } finally {
      await page.setViewportSize(originalViewport);
    }
  });

  await step('메모 삭제 버튼: 내용 삭제 후 닫힘, 되돌리기로 복구', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    await firstShelf(); await view.locator('a.tile, a.book').first().click();
    await page.waitForURL(/#book-/);
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').first().fill('삭제할 메모');
    await page.locator('button.memo-done').click();
    await page.locator('.memo-tap', { hasText: '삭제할 메모' }).waitFor();
    await editChapterMemo();
    await page.click('button.memo-del');
    assert.equal(await page.locator('textarea[data-act="memotext"]').count(), 0);
    assert.equal(await page.locator('.memo-tap', { hasText: '삭제할 메모' }).count(), 0);
    await page.locator('#toast', { hasText: '메모를 삭제했습니다' }).waitFor();
    await page.click('[data-undo]');
    await page.locator('.memo-tap', { hasText: '삭제할 메모' }).waitFor();
    await editChapterMemo();
    await page.click('button.memo-del');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    const left = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('e2e-books'))).some(b => b.chapters.some(c => c.memo === '삭제할 메모')));
    assert.equal(left, false, '서버에도 삭제됨');
  });

  await step('움직임: 퍼센트 숫자 세기, 메모 접힘·펼침, 책 추가 탭 미끄러짐, 움직임 줄이기에서는 바로', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const moving = reducedMotion === 'no-preference';
      await page.emulateMedia({ reducedMotion });
      await page.goto(page.url().replace(/#.*/, '#library'));
      await firstShelf(); await view.locator('a.tile, a.book').first().click();
      await page.waitForURL(/#book-/);
      await page.locator('.ch.leaf .chk').first().waitFor();
      await page.waitForTimeout(500);
      const chk = page.locator('.ch.leaf .chk').last(), was = await chk.getAttribute('aria-checked');
      const seen = await chk.evaluate(async el => {
        const pct = () => document.querySelector('.reading-progress .prog b').textContent, out = [pct()];
        el.click();
        for (let t = performance.now(); performance.now() - t < 900;) { out.push(pct()); await new Promise(requestAnimationFrame); }
        return { steps: [...new Set(out)], end: pct(), bar: document.querySelector('.reading-progress .bar > i').style.width };
      });
      assert.equal(seen.end, seen.bar, '마지막 숫자는 막대와 같음');
      if (moving) assert.ok(seen.steps.length > 3, '중간 숫자를 거침: ' + seen.steps); else assert.equal(seen.steps.length, 2, '바로 바뀜: ' + seen.steps);
      await page.locator('.ch.leaf .chk').last().click();
      assert.equal(await page.locator('.ch.leaf .chk').last().getAttribute('aria-checked'), was);
      await editChapterMemo();
      await page.locator('textarea[data-act="memotext"]').first().fill('움직임 메모');
      const fold = await page.evaluate(() => { document.querySelector('.memo-del').click(); const g = document.querySelector('.memo-row.ghost'); return g && { inert: g.inert, acts: g.querySelectorAll('[data-act]').length, text: g.querySelector('textarea').value }; });
      if (moving) assert.deepEqual(fold, { inert: true, acts: 0, text: '움직임 메모' }); else assert.equal(fold, null);
      await page.waitForFunction(() => !document.querySelector('.memo-row'));
      const open = await page.evaluate(() => { document.querySelector('[data-undo]').click(); const m = document.querySelector('.ch-memo'); return { n: m.getAnimations().length, has: m.textContent.includes('움직임 메모') }; });
      assert.deepEqual(open, { n: moving ? 1 : 0, has: true });
      await page.waitForTimeout(400);
      await editChapterMemo(); await page.click('button.memo-del');
      await page.goto(page.url().replace(/#.*/, '#add'));
      await page.locator('#tab-shelf').waitFor();
      const slides = await page.evaluate(() => { document.getElementById('tab-shelf').click(); return document.getElementById('tab-shelf').getAnimations({ subtree: true }).filter(a => a.effect.pseudoElement === '::before').length; });
      assert.equal(slides, moving ? 1 : 0);
    }
    await page.emulateMedia({ reducedMotion: null });
  });

  await step('체크할 때 바뀐 줄만 갱신(나머지 줄·펼침 상태는 그대로)', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    await firstShelf(); await view.locator('a.tile, a.book').first().click();
    await page.waitForURL(/#book-/);
    await page.locator('.ch.leaf .chk').first().waitFor();
    const n = await page.locator('.ch.leaf').count();
    assert.ok(n >= 3);
    await page.evaluate(() => { document.querySelectorAll('.chapters > li').forEach((li, i) => { li.__mark = 'm' + i; }); document.querySelector('a.back').dataset.keep = '1'; });
    const idx = await page.evaluate(() => { const lis = [...document.querySelectorAll('.chapters > li')]; return lis.findIndex(li => li.classList.contains('next')); });
    assert.ok(idx >= 0, '다음 챕터 줄이 있어야 함');
    await page.click('[data-act="nextdone"]');
    await page.locator('.ch.leaf .chk[aria-checked="true"]').first().waitFor();
    const kept = await page.evaluate(() => [...document.querySelectorAll('.chapters > li')].map(li => li.__mark || null));
    assert.equal(kept[idx], null, '체크한 줄은 새로 그려짐');
    const same = kept.filter((m, i) => m && i !== idx).length;
    assert.ok(same >= 1, '바뀌지 않은 줄은 그대로 유지: ' + JSON.stringify(kept));
    assert.equal(await page.evaluate(() => document.querySelector('a.back').dataset.keep), '1', '바뀌지 않은 위쪽 영역도 그대로');
  });

  await step('묶음 책에서 여러 줄이 한꺼번에 바뀌어도 줄이 중복·뒤섞이지 않음(화면 = 새로 그린 결과)', async () => {
    await page.goto(page.url().replace(/#.*/, '#add'));
    await page.fill('#f-title', '묶음 점검용 책');
    const toc = [1, 2, 3, 4].map(g => g + '부 그룹\n' + [1, 2, 3, 4, 5].map(i => '  ' + g + '부 ' + i + '장').join('\n')).join('\n');
    await page.fill('#f-toc', toc);
    await page.click('#f-submit');
    await page.waitForURL(/#book-/);
    await page.locator('.chapters > li.leaf').first().waitFor();
    const id = page.url().split('#book-')[1];
    const rowsOf = () => page.evaluate(() => [...document.querySelectorAll('.chapters > li')].map(li => (li.querySelector('.ch-title') || {}).textContent.replace(/\s*다음$/, '').trim() + ':' + li.querySelector('.chk').getAttribute('aria-checked')));
    const expectedRows = () => page.evaluate(async (id) => {
      const v = '?v=' + /app\.js\?v=(\d+)/.exec(document.querySelector('script[src*="app.js"]').src)[1];
      const { bookView } = await import('/js/view-book.js' + v);
      const t = document.createElement('template'); t.innerHTML = bookView(id);
      return [...t.content.querySelectorAll('.chapters > li')].map(li => (li.querySelector('.ch-title') || {}).textContent.replace(/\s*다음$/, '').trim() + ':' + li.querySelector('.chk').getAttribute('aria-checked'));
    }, id);
    for (const act of ['leaf', 'leaf', 'group', 'next', 'leaf', 'fold', 'again']) {
      if (act === 'leaf') await page.locator('.chapters > li.leaf .chk').nth(1).click();
      if (act === 'group') await page.locator('.chapters > li.group .chk').nth(1).click();
      if (act === 'next') await page.click('[data-act="nextdone"]');
      if (act === 'fold') await page.locator('.fold-btn').first().click();
      if (act === 'again') await page.locator('.chapters > li.leaf .chk[aria-checked="true"]').first().click();
      await page.waitForTimeout(150);
      assert.deepEqual(await rowsOf(), await expectedRows(), act + ' 뒤 줄이 새로 그린 결과와 다름');
    }
  });

  await step('목표 완독일 2주·4주 프리셋과 직접 입력 및 저장', async () => {
    const stats = page.locator('.quick-insights');
    if (!(await stats.evaluate(el => el.open))) await stats.locator('summary').click();
    const presets = page.locator('.goal-presets > button');
    assert.equal(await presets.count(), 2, '정확히 두 개의 프리셋');
    assert.deepEqual(await presets.allInnerTexts(), ['2주 후','4주 후']);
    const expected = days => page.evaluate(days => {
      const now = new Date(), day = new Date(now.getFullYear(),now.getMonth(),now.getDate());
      day.setDate(day.getDate() + days);
      const pad = n => String(n).padStart(2,'0');
      return day.getFullYear() + '-' + pad(day.getMonth()+1) + '-' + pad(day.getDate());
    },days);
    await presets.nth(0).click();
    assert.equal(await page.locator('#d-goal').inputValue(), await expected(14));
    assert.equal(await presets.nth(0).getAttribute('aria-pressed'),'true');
    await presets.nth(1).click();
    assert.equal(await page.locator('#d-goal').inputValue(), await expected(28));
    assert.equal(await presets.nth(1).getAttribute('aria-pressed'),'true');
    assert.equal(await presets.nth(0).getAttribute('aria-pressed'),'false');
    await page.locator('#d-goal').fill('2027-01-01');
    await page.locator('#d-goal').dispatchEvent('change');
    assert.equal(await page.locator('#d-goal').inputValue(),'2027-01-01');
    assert.equal(await page.locator('.goal-presets [aria-pressed="true"]').count(),0);
    await page.waitForTimeout(900);
    await page.reload();
    await page.locator('.quick-insights summary').click();
    assert.equal(await page.locator('#d-goal').inputValue(),'2027-01-01','수동 입력 목표일은 새로고침 후 유지');
  });

  await step('장만 보기(전체 접기)와 전부 보기(전체 펼치기): 기기 상태 보존·개별 접기 호환', async () => {
    await page.setViewportSize({width:390,height:844});
    const all = page.locator('[data-act="foldall"]');
    assert.equal(await all.count(),1,'그룹이 있는 책에는 전체 접기 버튼이 하나');
    await all.click();
    assert.equal(await all.innerText(),'전체 펼치기');
    assert.equal(await page.locator('.chapters > li.leaf').count(),0,'접으면 장 제목만 표시');
    assert.equal(await page.locator('.chapters > li.group').count(),4,'상위 장은 표시');
    await page.reload();
    await page.locator('.chapters > li.group').first().waitFor();
    assert.equal(await page.locator('.chapters > li.leaf').count(),0,'접기 상태는 새로고침 후에도 유지');
    await all.click();
    assert.equal(await all.innerText(),'전체 접기');
    assert.equal(await page.locator('.chapters > li.leaf').count(),20,'펼치면 모든 하위 챕터 표시');
    await page.locator('.chapters > li.group .fold-btn').first().click();
    assert.ok((await page.locator('.chapters > li.leaf').count())<20,'개별 접기 유지');
    await all.click();
    assert.equal(await page.locator('.chapters > li.leaf').count(),0,'부분적으로 접혀 있어도 전체 접기');
    await all.click();
    assert.equal(await page.locator('.chapters > li.leaf').count(),20,'개별 접기 상태까지 모두 해제');
    await page.locator('[data-act="remaining"]').click();
    assert.equal(await page.locator('[data-act="foldall"]').count(),1,'남은 챕터 필터에서도 접기 제어 유지');
    await page.locator('[data-act="remaining"]').click();
  });

  await step('체크·읽음 표시·취소 때 알림창이 뜨지 않고, 줄의 빈 곳을 눌러도 체크됨', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(page.url().replace(/#.*/, '#library'));
    await (await inShelf('묶음 점검용 책')).evaluate(el => el.click());
    await page.waitForURL(/#book-/);
    await page.click('[data-act="nextdone"]');
    assert.equal(await page.locator('#toast').isVisible(), false);
    const before = await page.locator('.chapters > li.leaf .chk[aria-checked="true"]').count();
    const li = page.locator('.chapters > li.leaf:not(.done)').first();
    await li.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const bb = await li.boundingBox();
    await page.mouse.click(bb.x + bb.width - 80, bb.y + bb.height - 8); // 쪽수 줄 오른쪽 빈 곳
    assert.equal(await page.locator('.chapters > li.leaf .chk[aria-checked="true"]').count(), before + 1, '빈 곳을 눌러도 체크');
    assert.equal(await page.locator('#toast').isVisible(), false);
    await page.locator('.chapters > li.leaf.done').first().locator('.ch-hit').click();
    assert.equal(await page.locator('.chapters > li.leaf .chk[aria-checked="true"]').count(), before, '다시 누르면 취소');
    assert.equal(await page.locator('#toast').isVisible(), false);
    // 메모 삭제 되돌리기 알림창은 좁은 화면에서도 한 줄 막대
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').first().fill('알림창 확인');
    await page.locator('button.memo-done').click();
    await editChapterMemo();
    await page.click('button.memo-del');
    const box = await page.locator('#toast').boundingBox();
    assert.ok(box.height < 72 && box.width > 330 && box.x >= 0 && box.x + box.width <= 390, '알림창 ' + JSON.stringify(box));
    await page.click('[data-undo]');
  });

  await step('빠른 저장에서는 상단 저장 표시가 바뀌지 않고(깜박임 없음), 오래 걸리면 저장 중… 표시', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    await (await inShelf('묶음 점검용 책')).evaluate(el => el.click());
    await page.waitForURL(/#book-/);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.evaluate(() => { window.__syncTexts = []; new MutationObserver(() => window.__syncTexts.push(document.getElementById('sync').textContent)).observe(document.getElementById('sync'), { childList: true, characterData: true, subtree: true }); });
    await page.locator('.chapters > li.leaf .chk').first().click();
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.waitForTimeout(1000);
    assert.ok(!(await page.evaluate(() => window.__syncTexts)).includes('저장 중…'), '빠른 저장에서 저장 중… 이 깜박이지 않음');
    await page.evaluate(() => { window.__writeDelay = 1500; window.__syncTexts = []; });
    await page.locator('.chapters > li.leaf .chk').first().click();
    await page.locator('#sync', { hasText: '저장 중…' }).waitFor({ timeout: 3000 });
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached', timeout: 8000 });
    await page.evaluate(() => { window.__writeDelay = 0; });
  });

  await step('서버 응답이 늦거나 오래된 내용이 먼저 와도 체크·해제가 한 번만 바뀜(깜박임 없음)', async () => {
    await page.goto(page.url().replace(/#.*/, '#library'));
    await (await inShelf('묶음 점검용 책')).evaluate(el => el.click());
    await page.waitForURL(/#book-/);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    await page.locator('.chapters > li.leaf .chk').first().waitFor();
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.__realisticSnapshots = true;
      window.__seq = []; window.__rows = 0;
      const chk = () => { const c = document.querySelector('.chapters > li.leaf .chk'); return c ? c.getAttribute('aria-checked') : '-'; };
      window.__chk = chk;
      new MutationObserver((ms) => { const v = chk(); const last = window.__seq[window.__seq.length - 1]; if (last !== v) window.__seq.push(v); ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.matches && n.matches('.chapters > li')) window.__rows++; })); })
        .observe(document.getElementById('view'), { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
    });
    const first = page.locator('.chapters > li.leaf .chk').first();
    for (const [i, want] of [[0, 'true'], [1, 'false'], [2, 'true'], [3, 'false']]) {
      await page.evaluate(() => { window.__seq = [window.__chk()]; window.__rows = 0; });
      await first.click();
      await page.waitForTimeout(1200);
      const seq = await page.evaluate(() => window.__seq);
      assert.deepEqual(seq, [want === 'true' ? 'false' : 'true', want], '누른 ' + (i + 1) + '번째 변화 순서가 한 번에 끝나야 함: ' + JSON.stringify(seq));
      const rows = await page.evaluate(() => window.__rows);
      assert.ok(rows <= 3, '한 번 누를 때 새로 그려진 줄 ' + rows);
    }
    // 빠르게 연타: 눌린 횟수만큼만 뒤집혀야 하고 마지막 상태가 유지됨
    await page.evaluate(() => { window.__seq = [window.__chk()]; });
    for (let k = 0; k < 5; k++) { await first.click(); await page.waitForTimeout(90); }
    await page.waitForTimeout(1500);
    const seq = await page.evaluate(() => window.__seq);
    assert.equal(seq.length, 6, '5번 누르면 5번만 바뀜: ' + JSON.stringify(seq));
    assert.equal(await first.getAttribute('aria-checked'), 'true');
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    const ui = Number(/중 (\d+)챕터/.exec(await page.locator('.reading-progress .of').innerText())[1]); // 접힌 묶음과 무관한 '읽은 수'
    const server = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('e2e-books'))).find(b => b.title === '묶음 점검용 책').chapters.filter(c => c.done).length);
    assert.equal(server, ui, '화면과 서버의 체크 수가 같음(화면 ' + ui + ', 서버 ' + server + ')');
    await first.click(); // 원래대로
    await page.waitForTimeout(800);
  });

  await step('저장 직후에도 다른 기기의 새 변경은 반영되고, 삭제한 책은 되살아나지 않음', async () => {
    await page.evaluate(() => { window.__realisticSnapshots = true; });
    // 다른 기기의 변경(더 최신 updatedAt)을 흉내: 저장 직후 7번째 줄에 완료일을 넣음
    await page.locator('.chapters > li.leaf .chk').first().click();
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('e2e-books'));
      const b = Object.values(docs).find(x => x.title === '묶음 점검용 책');
      b.chapters[8].done = '2026-10-29'; b.updatedAt = Date.now() + 5000;
      localStorage.setItem('e2e-books', JSON.stringify(docs));
      window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' }));
    });
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('.chapters > li.leaf .chk[aria-checked="true"]').count() >= 2, true, '다른 기기의 변경도 반영됨');
    // 되돌려 두기
    await page.evaluate(() => { const docs = JSON.parse(localStorage.getItem('e2e-books')); const b = Object.values(docs).find(x => x.title === '묶음 점검용 책'); b.chapters.forEach(c => { c.done = null; }); b.updatedAt = Date.now() + 8000; localStorage.setItem('e2e-books', JSON.stringify(docs)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' })); });
    await page.waitForTimeout(800);
    // 책을 삭제해도 오래된 응답이 다시 살리지 않음
    await page.evaluate(() => { window.__realisticSnapshots = true; });
    await page.locator('.book-menu > summary').click();
    await page.click('[data-act="del"]');
    await page.evaluate(() => {
      window.__resurrected = false;
      new MutationObserver(() => { if (/묶음 점검용 책/.test(document.getElementById('view').innerText) && location.hash === '#library') window.__resurrected = true; })
        .observe(document.getElementById('view'), { childList: true, subtree: true });
    });
    await page.click('[data-act="delyes"]');
    await page.waitForURL(/#library/);
    await page.waitForTimeout(1500);
    assert.equal(await shelfCount('묶음 점검용 책'), 0, '삭제한 책이 되살아나지 않음');
    assert.equal(await page.evaluate(() => window.__resurrected), false, '삭제한 책이 잠깐이라도 다시 나타나지 않음');
    await page.evaluate(() => { window.__realisticSnapshots = false; });
  });

  await step('휴지통은 새로고침 뒤에도 남고 삭제한 책을 새 복구본으로 보존', async () => {
    await page.goto(base + '#records');
    await page.locator('.trash-list').waitFor();
    const item = page.locator('.trash-list li', {hasText:'묶음 점검용 책'}).first();
    await page.reload();
    await item.locator('[data-act="trash-restore"]').click();
    await page.waitForURL(/#book-/);
    assert.match(await page.locator('.head h1').innerText(), /묶음 점검용 책.*복구본/);
    assert.ok(await page.locator('.ch.leaf').count() > 0);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
  });

  await step('메모 삭제의 6초 되돌리기가 지나도 휴지통에서 복구', async () => {
    await editChapterMemo();
    await page.locator('textarea[data-act="memotext"]').fill('휴지통에서 찾을 메모 🙂 <태그>');
    await page.click('button.memo-del');
    await page.waitForTimeout(6100);
    assert.equal(await page.locator('#toast').isVisible(),false);
    await page.goto(base + '#records');
    const entry = page.locator('.trash-list li',{hasText:'휴지통에서 찾을 메모'}).first();
    await entry.locator('[data-act="trash-restore"]').click();
    await page.waitForURL(/#book-/);
    await page.locator('.ch-memo', {hasText:'휴지통에서 찾을 메모 🙂 <태그>'}).waitFor();
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
  });

  await step('검색어 공백 무시 강조·백업과 Markdown 원문 보존', async () => {
    await page.goto(base + '#library');
    await openSearch();
    await page.locator('[data-act="search"]').fill('찾 을 메 모');
    await page.locator('.memo-hit-t mark',{hasText:'찾을 메모'}).first().waitFor();
    await page.goto(base + '#records');
    const jsonEvent = page.waitForEvent('download');
    await page.click('[data-act="export-json"]');
    const jsonDownload = await jsonEvent;
    const data = JSON.parse(await readFile(await jsonDownload.path(),'utf8'));
    assert.equal(data.format,'chaekgalpi'); assert.equal(data.version,1);
    assert.ok(data.books.some(b => b.chapters.some(c => c.memo === '휴지통에서 찾을 메모 🙂 <태그>')));
    assert.equal(data.books.length,await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('e2e-books'))).length));
    const mdEvent = page.waitForEvent('download');
    await page.click('[data-act="export-md"]');
    const mdDownload = await mdEvent;
    assert.match(await readFile(await mdDownload.path(),'utf8'), /휴지통에서 찾을 메모 🙂 <태그>/);
    for (const width of [320,390,1280]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    if (process.env.DESIGN_SCREENSHOT_DIR) await page.screenshot({path:join(process.env.DESIGN_SCREENSHOT_DIR,'records.png'),fullPage:true});
  });

  await step('책 추가 보관 실패 시 입력을 보존하고 재시도 가능', async () => {
    await page.goto(base + '#add');
    await page.locator('#f-title').fill('보관 실패 재시도 책');
    await page.locator('#f-toc').fill('1장. 시작\n2장. 마침');
    await page.evaluate(() => {
      window.__quotaSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (k.startsWith('chaekgalpi-pending-v1:')) throw new DOMException('quota','QuotaExceededError');
        return window.__quotaSet.call(this,k,v);
      };
    });
    try {
      await page.click('#f-submit');
      await page.locator('#f-err:visible').waitFor();
      assert.match(page.url(), /#add$/, '보관 실패 시 폼을 떠나면 안 됨');
      assert.equal(await page.locator('#f-title').inputValue(), '보관 실패 재시도 책');
    } finally {
      await page.evaluate(() => { Storage.prototype.setItem = window.__quotaSet; });
    }
    await page.click('#f-submit');
    await page.waitForURL(/#book-/);
    await page.locator('#sync[data-state="saved"]').waitFor({state:'attached'});
    assert.equal(await page.locator('.chapters > li.leaf').count(), 2);
  });

  await step('서점 페이지를 붙여 넣으면 제목·저자·쪽수·목차를 채우고 그대로 추가', async () => {
    await page.goto(base + '#add');
    assert.equal(await page.locator('#tab-paste').getAttribute('aria-selected'), 'true');
    const pageText = ['로그인', '장바구니', '붙여넣기 시험책 당신을 위한 부제 [ 양장 ]', '김시험 저/이번역 역 | 시험출판 | 2024년 03월 02일',
      '카트에 넣기', '붙여넣기 시험책', '도서정보', '쪽수, 무게, 크기\t212쪽 | 300g', 'ISBN13\t9791100000001',
      '목차', '프롤로그', '1장 첫 번째 이야기', '2장 두 번째 이야기', '에필로그', '접어보기', '저자 소개'].join('\n');
    await page.locator('#f-paste').fill(pageText);
    await page.locator('#paste-result').waitFor();
    assert.equal(await page.locator('#f-title').inputValue(), '붙여넣기 시험책');
    assert.equal(await page.locator('#f-author').inputValue(), '김시험');
    assert.equal(await page.locator('#f-pages').inputValue(), '212');
    assert.equal(await page.locator('#f-more').getAttribute('open'), null, '선택 칸은 접어 둠');
    assert.match(await page.locator('#f-more-sum').innerText(), /김시험 · 212쪽/, '채운 값은 접힌 줄에 보임');
    assert.match(await page.locator('#toc-preview summary').innerText(), /챕터.*인식했습니다/);
    assert.equal(await page.locator('.pv-list').isVisible(), false);
    assert.equal(await page.locator('#f-toc').inputValue(), '프롤로그\n1장 첫 번째 이야기\n2장 두 번째 이야기\n에필로그');
    assert.match(await page.locator('#paste-result').innerText(), /목차\(4챕터\)/);
    assert.equal(await page.locator('#f-paste').inputValue(), '', '다 채우면 붙여 넣은 원문은 비움');
    await page.locator('#f-submit').click();
    await page.waitForURL(/#book-/);
    await page.locator('.chapters > li').first().waitFor();
    assert.equal(await page.locator('h1').innerText(), '붙여넣기 시험책');
    assert.equal(await page.locator('.chapters > li').count(), 4);
    // 목차 칸에 페이지 전체를 붙여 넣어도 목차만 남습니다.
    await page.goto(base + '#add');
    await page.locator('#f-toc').focus();
    await page.evaluate(t => { const ta = document.getElementById('f-toc'); ta.value = t; ta.dispatchEvent(new Event('paste')); ta.dispatchEvent(new Event('input', { bubbles: true })); }, pageText.replace('붙여넣기 시험책', '두 번째 시험책').replace('붙여넣기 시험책', '두 번째 시험책'));
    await page.waitForFunction(() => document.getElementById('f-title').value === '두 번째 시험책');
    assert.equal(await page.locator('#f-toc').inputValue(), '프롤로그\n1장 첫 번째 이야기\n2장 두 번째 이야기\n에필로그');
    // 탭: 준비된 책으로 바꿔도 입력은 남아 있습니다.
    await page.locator('#tab-shelf').click();
    assert.equal(await page.locator('#bookForm').isVisible(), false);
    assert.equal(await page.locator('#add-shelf').isVisible(), true);
    await page.locator('#tab-paste').click();
    assert.equal(await page.locator('#f-title').inputValue(), '두 번째 시험책');
    // 쪽수가 없는 다른 책 페이지를 붙여 넣으면 앞 책의 쪽수가 남지 않습니다.
    await page.locator('#f-more').evaluate((d) => { d.open = true; });
    await page.locator('#f-pages').fill('999');
    await page.locator('#f-paste').fill(['로그인', '세 번째 시험책', '박셋 저 | 셋출판 | 2024년 01월 01일', '목차', '1장 하나', '2장 둘', '접어보기'].join('\n'));
    await page.waitForFunction(() => document.getElementById('f-title').value === '세 번째 시험책');
    assert.equal(await page.locator('#f-author').inputValue(), '박셋');
    assert.equal(await page.locator('#f-pages').inputValue(), '');
    // 목차만 붙여 넣으면 소제목 줄을 지우지 않고, 마지막 줄의 'N쪽'을 전체 쪽수로 읽지 않습니다.
    await page.locator('#f-more').evaluate((d) => { d.open = true; });
    await page.locator('#f-pages').fill('300');
    await page.locator('#f-paste').fill('1장 습관의 힘\n습관이란 무엇인가\n2장 정체성 ........ 120쪽');
    await page.locator('#paste-result').waitFor();
    await page.waitForFunction(() => document.getElementById('f-toc').value.includes('습관이란'));
    assert.equal(await page.locator('#f-toc').inputValue(), '1장 습관의 힘\n습관이란 무엇인가\n2장 정체성 ........ 120쪽');
    assert.equal(await page.locator('#f-pages').inputValue(), '300');
  });

  await step('직접 책 추가도 시작일을 비워 독서 예정으로 등록', async () => {
    await page.goto(base + '#add');
    assert.equal(await page.locator('#f-start').inputValue(), '', '새 책의 시작일은 기본 공란');
    await page.locator('#f-title').fill('예정으로 담는 새 책');
    await page.locator('#f-toc').fill('제1장 시작\n제2장 다음');
    await page.locator('#f-submit').click();
    await page.waitForURL(/#book-/);
    assert.match(await page.locator('.prog .of').innerText(), /중 0챕터/);
    await page.locator('.quick-insights > summary').click();
    assert.equal(await page.locator('#d-start').inputValue(), '', '독서 시작일 공란 유지');
  });

  await step('직접 추가한 책은 책 찾기 목록에서 빠짐(중복 방지)', async () => {
    await page.goto(base + '#catalog');
    const row = view.locator('div.book', { has: page.locator('[data-act="catadd"]') }).first();
    await row.waitFor();
    const title = (await row.locator('.book-title').innerText()).trim();
    const addable = await view.locator('[data-act="catadd"]').count();
    await page.goto(base + '#add');
    await page.fill('#f-title', title);
    await page.fill('#f-toc', '1장\n2장');
    await page.click('#f-submit');
    await page.waitForURL(/#book-/);
    const id = page.url().split('#book-')[1];
    await page.goto(base + '#catalog');
    await page.waitForTimeout(300);
    assert.equal(await view.locator('div.book', { hasText: title }).count(), 0, '서재에 이미 있는 책은 책 찾기 목록에 나오지 않음');
    assert.equal(await view.locator('[data-act="catadd"]').count(), addable - 1);
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    assert.equal(await shelfCount(title), 1, '서재에는 한 권만');
  });

  await step('책 추가 버튼을 연달아 눌러도 한 권만 추가', async () => {
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    const before = await shelfCount();
    await page.goto(base + '#add');
    await page.fill('#f-title', '연타 확인용 책');
    await page.fill('#f-toc', '1장');
    await page.evaluate(() => { const f = document.getElementById('bookForm'); for (let i = 0; i < 3; i++) f.requestSubmit(); });
    await page.waitForURL(/#book-/);
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    assert.equal(await shelfCount(), before + 1);
  });

  await step('필터 탭을 누르면 누른 탭에 포커스가 남음', async () => {
    await page.goto(base + '#library');
    await page.locator('[data-act="filter"][data-v="todo"]').click();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.v), 'todo');
    await page.locator('[data-act="filter"][data-v="reading"]').click();
  });

  await step('읽는 중인 책과 제목·저자 표기만 다른 준비된 책은 책 찾기 목록에서 빠짐', async () => {
    await page.goto(base + '#add');
    await page.fill('#f-title', '실용주의 프로그래머');
    await page.locator('#f-more').evaluate((d) => { d.open = true; });
    await page.fill('#f-author', '데이비드 토머스 · 앤드루 헌트');
    await page.fill('#f-toc', '1장\n2장');
    await page.fill('#f-start', '2026-11-01');
    assert.match(await page.locator('#f-more-sum').textContent(), /시작 11\.01/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '선택 칸을 펼쳐도 가로로 넘치지 않음');
    await page.click('#f-submit');
    await page.waitForTimeout(500); // 이미 같은 책이 있으면 추가되지 않고, 없으면 추가됩니다. 어느 쪽이든 책 찾기에서 다시 담기면 안 됩니다.
    await page.goto(base + '#catalog');
    await view.locator('h1.page').waitFor();
    assert.equal(await view.locator('div.book', { hasText: '실용주의 프로그래머(20주년' }).count(), 0, '서재에 같은 책이 있으면 책 찾기에 나오지 않음');
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    assert.equal(await shelfCount('실용주의 프로그래머') <= 1, true, '같은 책은 한 권만');
  });

  await step('완독한 책의 다시 읽기: 확인 후 진도 초기화, 메모 유지, 휴지통 보관', async () => {
    await page.goto(base + '#add');
    await page.fill('#f-title', '다시 읽기 확인용 책');
    await page.fill('#f-toc', '1장\n2장');
    await page.click('#f-submit');
    await page.waitForURL(/#book-/);
    const bid = page.url().split('#book-')[1];
    await page.locator('.chapters .chk').first().waitFor();
    assert.equal(await page.locator('[data-act="reread"]').count(), 0, '완독 전에는 다시 읽기 버튼이 없음');
    await page.locator('.chapters .chk').nth(0).click();
    await page.locator('.chapters .chk').nth(1).click();
    await page.locator('.done-banner').waitFor();
    await page.locator('[data-act="to-note"]').click();
    assert.ok(await page.evaluate(() => document.activeElement.classList.contains('star')), '평점으로 바로 이동');
    await page.waitForFunction(() => { const r = document.querySelector('.note-panel .star').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    await page.locator('.star').nth(3).click();
    await page.locator('[data-act="to-note"]').waitFor({ state: 'detached' });
    await page.locator('[data-act="reread"]').click();
    await page.locator('[data-act="rereadno"]').click();
    assert.equal(await page.locator('.done-banner').count(), 1, '취소하면 그대로');
    await page.locator('[data-act="reread"]').click();
    await page.locator('[data-act="rereadyes"]').click();
    await page.locator('.done-banner').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.chapters .chk[aria-pressed="true"], .chapters li.done').count(), 0, '챕터 완료 표시가 모두 해제됨');
    await page.goto(base + '#library'); await page.reload();
    await (await inShelf('다시 읽기 확인용 책')).waitFor();
    assert.equal(await shelfCount('다시 읽기 확인용 책'), 1, '책은 한 권만 유지');
    await page.goto(base + '#records');
    await page.locator('text=다시 읽기 확인용 책').first().waitFor();
  });

  await step('책 수정 중 그 책이 목록에서 빠져도 새 책이 생기지 않음', async () => {
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    const href = await view.locator('a.tile, a.book').first().getAttribute('href');
    const bid = href.replace('#book-', '');
    const before = await shelfCount();
    await page.goto(base + '#edit-' + bid);
    await page.locator('#f-title').waitFor();
    await page.evaluate((i) => { const d = JSON.parse(localStorage.getItem('e2e-books')); delete d[i]; localStorage.setItem('e2e-books', JSON.stringify(d)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' })); }, bid);
    await page.waitForFunction((i) => !localStorage.getItem('e2e-books').includes('"' + i + '"'), bid);
    await page.locator('#f-submit').click();
    await page.waitForTimeout(400);
    assert.ok(page.url().includes('#edit-'), '새 책 화면으로 넘어가지 않음');
    await page.goto(base + '#library'); await page.reload();
    await view.locator('a.tile, a.book').first().waitFor();
    assert.equal(await shelfCount(), before - 1, '삭제된 책이 새 책으로 되살아나지 않음');
    await page.evaluate(() => localStorage.removeItem('e2e-books')); // 이후 단계에 영향이 없게 원상 복구는 다음 단계의 새로고침에 맡기지 않음
  });

  await step('체크 실수 복구·미래 날짜 방지·책 사이 펼침 상태 분리·연간 평점', async () => {
    const day = (n) => { const t = new Date(Date.now() - n * 864e5); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
    const ch = (t, done, memo) => ({ t, lv: 0, p: null, done: done || null, memo: memo || '' });
    await page.evaluate((books) => { localStorage.setItem('e2e-books', JSON.stringify(books)); }, {
      qa1: { id: 'qa1', title: '검수 첫째 책', author: '', createdAt: 1, startDate: day(9), note: '첫째 책의 독서 메모', rating: 0, chapters: [ch('하나', day(9), '첫째 책 메모'), ch('둘', day(5)), ch('셋')] },
      qa2: { id: 'qa2', title: '검수 둘째 책', author: '', createdAt: 2, startDate: day(30), endDate: day(20), rating: 4, note: '', chapters: [ch('가', day(30), '둘째 책 메모'), ch('나', day(20))] },
    });
    await page.goto(base + '#book-qa1'); await page.reload();
    await page.locator('#ch-1').waitFor();
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('e2e-books')));
    // 실수로 체크를 풀었다가 다시 누르면 원래 읽은 날이 유지됩니다.
    await page.locator('#ch-1 .chk').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('e2e-books')).qa1.chapters[1].done === null);
    await page.locator('#ch-1 .chk').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('e2e-books')).qa1.chapters[1].done !== null);
    assert.equal((await stored()).qa1.chapters[1].done, day(5), '다시 체크하면 원래 날짜로 복구');
    // 읽은 날은 오늘까지만 받습니다.
    await page.locator('#ch-1 .chapter-options > summary').click();
    const dateInput = page.locator('#ch-1 input[type=date]');
    assert.equal(await dateInput.getAttribute('max'), day(0));
    await dateInput.fill(day(-30)); await dateInput.dispatchEvent('change');
    await page.waitForFunction((t) => JSON.parse(localStorage.getItem('e2e-books')).qa1.chapters[1].done === t, day(0));
    // 날짜 칸을 비워도(iOS '지우기') 체크가 풀리지 않고 원래 날짜로 돌아옵니다.
    await page.locator('#ch-1 input[type=date]').fill(''); await page.locator('#ch-1 input[type=date]').dispatchEvent('change');
    await page.waitForTimeout(150);
    assert.equal((await stored()).qa1.chapters[1].done, day(0), '빈 날짜로 체크가 풀리지 않음');
    assert.equal(await page.locator('#ch-1 .chk').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('#ch-1 input[type=date]').inputValue(), day(0));
    await page.keyboard.press('Escape');
    // 새 메모 입력창에는 지울 내용이 생기기 전까지 삭제 버튼이 없습니다.
    await page.locator('#ch-2 .chapter-options > summary').click();
    await page.locator('#ch-2 [data-act="memo"]').click();
    assert.equal(await page.locator('button.memo-del').isVisible(), false);
    await page.locator('textarea[data-act="memotext"]').fill('새 메모');
    assert.equal(await page.locator('button.memo-del').isVisible(), true);
    await page.locator('.memo-done').click();
    // 평점은 별을 눌러 고르고, 고른 별을 다시 누르면 지웁니다.
    await page.locator('#d-rating .star').nth(3).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('e2e-books')).qa1.rating === 4);
    assert.equal(await page.locator('#d-rating .star.on').count(), 4);
    assert.equal(await page.locator('#d-rating .star[aria-checked="true"]').count(), 1);
    assert.ok((await page.locator('#d-rating .star').first().boundingBox()).width >= 44, '별 터치 영역 44px');
    await page.locator('#d-rating .star').nth(3).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('e2e-books')).qa1.rating === 0);
    assert.equal(await page.locator('#d-rating .star.on').count(), 0);
    // 첫째 책에서 펼친 메모·편집 상태가 둘째 책의 같은 번호 챕터로 옮겨 가지 않습니다.
    await page.locator('#ch-0 .memo-preview > summary').click();
    assert.equal(await page.locator('#ch-0 .memo-preview').evaluate(el => el.open), true);
    assert.equal(await page.locator('.note-editor').evaluate(el => el.open), false);
    await page.evaluate(() => { location.hash = 'book-qa2'; });
    await page.locator('h1', { hasText: '검수 둘째 책' }).waitFor();
    assert.equal(await page.locator('#ch-0 .memo-preview').evaluate(el => el.open), false, '다른 책의 메모는 접힌 채로 시작');
    assert.equal(await page.locator('#d-note').isVisible(), true, '독서 메모가 없는 책은 입력란이 바로 보임');
    // 연간 기록: 평점이 책 정보 안에 있어 좁은 화면에서도 표지 아래로 떨어지지 않습니다.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '#year-' + day(20).slice(0, 4));
    const row = view.locator('a.tile, a.book', { hasText: '검수 둘째 책' });
    await row.waitFor();
    const rating = await row.locator('.rating').boundingBox(), cover = await row.locator('.cover').boundingBox();
    assert.ok(rating.x >= cover.x + cover.width, '평점은 표지 오른쪽 정보 영역에 표시');
    assert.equal(await row.locator('.rating').getAttribute('aria-label'), '평점 5점 중 4점');
    await row.evaluate(el => el.click());
    await page.locator('a.back[href^="#year"]').waitFor();
    await page.goto(base + '#activity');
    const heat = await page.locator('.heat').boundingBox();
    assert.ok(heat.width <= 390 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '히트맵이 화면을 넘지 않음');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => localStorage.removeItem('e2e-books'));
  });

  await step('긴 책: 오늘은 다섯 챕터씩, 책은 읽던 묶음만 펼침', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base);
    await page.evaluate(() => {
      const d = new Date(); d.setDate(d.getDate() + 3);
      const goal = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), chapters = [];
      for (let g = 0; g < 3; g++) { chapters.push({ t: '묶음 ' + g, lv: 0, p: null, done: null, memo: '' }); for (let i = 0; i < 8; i++) chapters.push({ t: g + '-' + i, lv: 1, p: null, done: null, memo: '' }); }
      localStorage.setItem('e2e-books', JSON.stringify({ long: { id: 'long', title: '긴 책', author: '', totalPages: null, startDate: goal.slice(0, 4) - 1 + '-01-01', endDate: null, endAuto: false, goalDate: goal, rating: 0, note: '', createdAt: 1, updatedAt: 1, chapters } }));
    });
    await page.goto(base + '#today'); await page.reload();
    const rows = page.locator('.t-row'), open = page.locator('.t-row[aria-checked="false"]'), more = page.locator('[data-act="today-more"]');
    await page.locator('.t-hero', { hasText: '긴 책' }).waitFor();
    await open.first().waitFor();
    assert.equal(await rows.count(), 5);
    assert.equal(await more.innerText(), '3챕터 더 보기', '오늘 몫(8챕터)에서 남은 만큼만');
    for (let k = 4; k >= 0; k--) { await open.first().click(); await page.waitForFunction((n) => document.querySelectorAll('.t-row[aria-checked="false"]').length === n, k); }
    assert.equal(await rows.count(), 5, '다 읽어도 줄이 저절로 바뀌지 않음');
    assert.equal(await more.innerText(), '다음 3챕터 보기');
    await more.click();
    assert.deepEqual(await page.locator('.t-row .t-name').allInnerTexts(), ['0-5', '0-6', '0-7']);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.i), '6', '새로 보인 첫 챕터로 초점 이동');
    // 책 화면: 읽던 묶음만 펼쳐 두고, 그 묶음을 다 읽으면 다음 묶음을 폅니다.
    await page.click('.t-hero a');
    const shown = page.locator('.chapters > li.leaf');
    await shown.first().waitFor();
    assert.equal(await shown.count(), 8);
    for (const i of [6, 7, 8]) await page.locator('#ch-' + i + ' .chk').click();
    await page.locator('#ch-10').waitFor();
    assert.equal(await shown.count(), 16);
    assert.equal(await page.locator('#ch-19').count(), 0);
    const g = page.locator('.chapters > li.group').last(), arrow = g.locator('.fold-btn');
    await g.locator('.ch-title').click();
    await page.locator('#ch-19').waitFor();
    assert.equal(await arrow.getAttribute('aria-expanded'), 'true', '묶음 제목을 눌러도 펼쳐짐');
    assert.equal(await g.locator('.chk').getAttribute('aria-checked'), 'false', '묶음 제목은 체크하지 않음');
    // 저장이 끝나기 전에 책을 지우면 다음 시험에서 「삭제한 책」 안내가 뜹니다.
    await page.waitForFunction(() => document.getElementById('sync').dataset.state === 'saved' && !Object.keys(localStorage).some((k) => /pending/i.test(k)));
    await page.evaluate(() => localStorage.removeItem('e2e-books'));
  });

  await step('읽은 챕터는 한 줄로 접고, 체크하는 동안 줄이 움직이지 않음', async () => {
    await page.goto(base);
    await page.evaluate(() => {
      const mk = (id, read, memoAt) => ({ id, title: id, author: '', totalPages: null, startDate: '2026-01-01', endDate: read === 10 ? '2026-01-02' : null, endAuto: false, goalDate: null, rating: 0, note: '', createdAt: 1, updatedAt: 1,
        chapters: Array.from({ length: 10 }, (_, i) => ({ t: '챕터 ' + i, lv: 0, p: null, done: i < read ? '2026-01-02' : null, memo: i === memoAt ? '앞쪽 메모' : '' })) });
      localStorage.setItem('e2e-books', JSON.stringify({ half: mk('half', 6, 1), full: mk('full', 10, -1), few: mk('few', 3, -1) }));
    });
    const rows = page.locator('.chapters > li.leaf'), fold = page.locator('[data-act="read-fold"]');
    await page.goto(base + '#book-half'); await page.reload(); await fold.waitFor();
    assert.equal(await fold.innerText(), '읽은 5챕터 보기');
    assert.equal(await rows.first().getAttribute('id'), 'ch-5', '바로 앞 한 줄은 남김');
    await page.locator('#ch-6 .chk').click(); await page.locator('#ch-6.done').waitFor();
    assert.equal(await rows.count(), 5, '체크해도 줄 수가 그대로');
    await fold.click(); await page.locator('#ch-0').waitFor();
    assert.equal(await rows.count(), 10);
    assert.equal(await fold.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'read-fold', '초점 유지');
    const top = () => page.locator('#ch-0').evaluate((el) => Math.round(el.getBoundingClientRect().top + scrollY)), y = await top();
    await page.locator('#ch-0 .chk').click(); await page.locator('#ch-0:not(.done)').waitFor();
    assert.equal(await top(), y, '펼친 채 체크를 풀어도 줄이 밀리지 않음');
    await page.locator('#ch-0 .chk').click(); await page.locator('#ch-0.done').waitFor();
    await fold.click(); assert.equal(await rows.count(), 5);
    // 「남은 것만」을 켠 채 메모 목록에서 접힌 챕터로 와도 그 줄이 보입니다.
    await page.click('[data-act="remaining"]');
    await page.goto(base + '#memos'); await page.locator('.quote', { hasText: '앞쪽 메모' }).click();
    await page.locator('#ch-1 .memo-preview[open]').waitFor();
    await page.goto(base + '#book-full'); await fold.waitFor();
    assert.equal(await fold.innerText(), '읽은 10챕터 보기'); assert.equal(await rows.count(), 0);
    await page.goto(base + '#book-few'); await page.locator('#ch-0').waitFor();
    assert.equal(await fold.count(), 0, '조금 읽은 책은 접지 않음');
    // 저장이 끝나기 전에 책을 지우면 다음 시험에서 「삭제한 책」 안내가 뜹니다.
    await page.waitForFunction(() => document.getElementById('sync').dataset.state === 'saved' && !Object.keys(localStorage).some((k) => /pending/i.test(k)));
    await page.evaluate(() => localStorage.removeItem('e2e-books'));
  });

  await step('옆으로 밀어 이동: 옆 탭, 뒤로 가기, 잘못 눌림 방지', async () => {
    const c2 = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await c2.route('**/js/config.js*', route => route.fulfill({ contentType: 'text/javascript', body: 'export const firebaseConfig = {apiKey:"test",projectId:"test"}; export const allowedEmails = ["owner@example.com"];' }));
    await c2.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({ contentType: 'text/javascript', body: 'export * from ' + JSON.stringify(base + 'e2e/firebase-fixture.js') + ';' }));
    await c2.addInitScript(() => {
      if (localStorage.getItem('e2e-books')) return;
      localStorage.setItem('e2e-signed-in', 'yes');
      localStorage.setItem('e2e-books', JSON.stringify({ sw: { id: 'sw', title: '밀기 책', author: '', totalPages: null, startDate: '2026-01-01', endDate: null, endAuto: false, goalDate: null, rating: 0, note: '', createdAt: 1, updatedAt: 1, chapters: Array.from({ length: 30 }, (_, i) => ({ t: '챕터 ' + i, lv: 0, p: null, done: i < 2 ? '2026-01-02' : null, memo: '' })) } }));
    });
    const p = await c2.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    const cdp = await c2.newCDPSession(p);
    const swipe = async (x1, y1, x2, y2) => {
      const at = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await at('touchStart', x1, y1);
      for (let k = 1; k <= 6; k++) { await at('touchMove', x1 + (x2 - x1) * k / 6, y1 + (y2 - y1) * k / 6); await p.waitForTimeout(16); }
      await at('touchEnd');
    };
    const on = (screen) => p.waitForFunction((s) => document.getElementById('view').dataset.screen === s && !document.documentElement.classList.contains('swiping'), screen);
    const stays = async (screen, why) => { await p.waitForTimeout(400); assert.equal(await p.evaluate(() => document.getElementById('view').dataset.screen), screen, why); assert.equal(await p.evaluate(() => document.getElementById('view').style.translate), '', why); };
    await p.goto(base + '#today'); await p.locator('.t-row').first().waitFor(); await p.waitForFunction(() => !document.getElementById('splash'));
    await swipe(200, 500, 330, 505); await stays('today', '첫 탭에서는 더 갈 곳이 없음');
    await swipe(300, 420, 120, 430); await on('library');
    assert.equal(await p.locator('#tabbar a[aria-current]').getAttribute('data-tab'), 'library');
    await swipe(300, 420, 120, 430); await on('log');
    await swipe(300, 420, 120, 430); await stays('log', '마지막 탭');
    await swipe(100, 300, 280, 300); await on('library');
    await swipe(10, 420, 220, 420); await stays('library', '화면 끝에서 시작하면 휴대폰에 맡김');
    await p.locator('a.tile').first().click(); await on('book');
    await swipe(100, 420, 300, 425); await p.locator('a.tile').first().tap(); await on('book'); // 민 직후에 눌러도 바로 열림
    await swipe(200, 700, 240, 670); await stays('book', '비스듬하면 세로로 봄');
    const checked = () => p.locator('.chk[aria-checked="true"]').count(), n = await checked(), row = await p.locator('#ch-4').boundingBox();
    await swipe(300, row.y + 20, 120, row.y + 22); await stays('book', '책 화면에서 왼쪽으로는 이동하지 않음');
    await swipe(200, row.y + 20, 240, row.y + 22 + 0); await stays('book', '조금만 밀면 제자리');
    await swipe(200, 700, 230, 400); await stays('book', '세로 스크롤은 그대로');
    assert.ok(await p.evaluate(() => scrollY) > 100);
    assert.equal(await checked(), n, '밀어도 챕터가 체크되지 않음');
    await swipe(100, 420, 300, 425); await on('library');
    await p.goto(base + '#add'); await p.locator('#f-title').waitFor();
    await p.fill('#f-title', '쓰던 책'); await p.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
    await swipe(120, 75, 320, 75); await stays('form', '입력한 내용이 있으면 나가지 않음');
    await p.fill('#f-title', ''); await p.evaluate(() => document.activeElement.blur());
    await swipe(120, 75, 320, 75); await on('library');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await c2.close();
  });

  await step('마무리 점검: 다른 기기의 글 보존, 초점 유지, 메뉴와 연도 이동', async () => {
    const c3 = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await c3.route('**/js/config.js*', route => route.fulfill({ contentType: 'text/javascript', body: 'export const firebaseConfig = {apiKey:"test",projectId:"test"}; export const allowedEmails = ["owner@example.com"];' }));
    await c3.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({ contentType: 'text/javascript', body: `export * from ${JSON.stringify(base + 'e2e/firebase-fixture.js')};` }));
    await c3.addInitScript(() => {
      if (localStorage.getItem('e2e-books')) return;
      const ch = (t, done = null, memo = '') => ({ t, lv: 0, done, memo }), mk = (id, title, chapters, x) => ({ id, title, author: '', createdAt: 1, updatedAt: 1, note: '', rating: 0, startDate: '2025-03-01', chapters, ...x });
      localStorage.setItem('e2e-signed-in', 'yes');
      localStorage.setItem('e2e-books', JSON.stringify({ x: mk('x', '읽는 책', [ch('하나', '2026-10-01'), ch('둘', null, '원래 글'), ch('셋'), ch('넷')], { note: '처음 메모' }), y: mk('y', '로마인 이야기 1', [ch('하나', '2025-03-01'), ch('둘', '2025-03-04')], { endDate: '2025-03-04' }) }));
    });
    const p = await c3.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000);
    const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('e2e-books')));
    const remote = (id, patch) => p.evaluate(([id, patch]) => {
      const d = JSON.parse(localStorage.getItem('e2e-books')); Object.assign(d[id], patch, { updatedAt: Date.now() + 1000 });
      if (patch.memo1) { d[id].chapters[1].memo = patch.memo1; delete d[id].memo1; }
      localStorage.setItem('e2e-books', JSON.stringify(d)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' }));
    }, [id, patch]);
    const saved = (fn, arg) => p.waitForFunction(fn, arg);
    const focused = () => p.evaluate(() => { const a = document.activeElement; return a.dataset.act || a.closest('li')?.id || a.className || a.tagName; });
    const hit = (sel) => p.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });

    await p.goto(base + '#book-x'); await p.locator('#ch-3').waitFor();
    await p.locator('#ch-3 .chapter-options > summary').click();
    assert.equal(await hit('#ch-3 .chapter-options [data-act="memo"]'), true, '마지막 챕터 메뉴도 잘리지 않음');
    await p.keyboard.press('Escape');
    // 초점이 메뉴를 벗어나면 닫힘
    await p.locator('#ch-2 .chapter-options > summary').click(); await p.locator('#ch-3 .chk').focus();
    assert.equal(await p.locator('.chapter-options[open]').count(), 0, '벗어난 메뉴는 닫힘');

    // 메모를 쓰는 중에 다른 기기에서 같은 메모를 고침
    await p.locator('#ch-1 .chapter-options > summary').click(); await p.locator('#ch-1 .chapter-options [data-act="memo"]').click();
    const ta = p.locator('textarea[data-act="memotext"]'); await ta.waitFor();
    await remote('x', { memo1: '휴대폰에서 쓴 글' });
    assert.equal(await ta.inputValue(), '원래 글', '쓰는 중인 칸은 그대로');
    await ta.pressSequentially(' 이어서');
    await saved(() => JSON.parse(localStorage.getItem('e2e-books')).x.chapters[1].memo === '원래 글 이어서');
    const trash = await p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /trash/i.test(k))));
    assert.match(trash, /휴대폰에서 쓴 글/, '덮인 다른 기기의 글은 휴지통에 보관');
    await p.locator('.memo-done').focus(); await p.keyboard.press('Enter');
    assert.equal(await focused(), 'ch-1', '완료 뒤에도 같은 줄에 초점');

    // 저장이 느린 사이 다른 기기가 평점을 바꾸면, 커밋 직후 옛 메모가 담긴 응답이 먼저 온다. 방금 쓴 글이 옛 글로 돌아가면 안 된다
    await p.locator('[data-act="edit-note"]').first().click(); const note = p.locator('textarea[data-act="note"]'); await note.evaluate((e) => { e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await p.evaluate(() => { window.__realisticSnapshots = true; window.__writeDelay = 700; });
    await note.pressSequentially(' 새로 쓴 글'); await p.waitForTimeout(300); await remote('x', { rating: 4 });
    await saved(() => JSON.parse(localStorage.getItem('e2e-books')).x.note.includes('새로 쓴 글'));
    await p.evaluate(() => { window.__writeDelay = 0; });
    for (let i = 0; i < 8; i++) { await note.pressSequentially('.'); await p.waitForTimeout(60); }
    assert.equal(await note.inputValue(), '처음 메모 새로 쓴 글........');
    await saved(() => { const x = JSON.parse(localStorage.getItem('e2e-books')).x; return x.note === '처음 메모 새로 쓴 글........' && x.rating === 4; });
    await p.waitForTimeout(400); await p.evaluate(() => { window.__realisticSnapshots = false; });

    assert.equal(await p.evaluate(() => Object.keys(localStorage).filter((k) => /trash/i.test(k)).map((k) => localStorage.getItem(k)).join().includes('"kind":"note"')), false, '저장 직후 오는 옛 글은 보관하지 않음');

    // 열어 두기만 한 메모 편집창의 완료가 다른 기기의 글을 덮지 않음(초점은 독서 메모에)
    const openMemo = async () => { await p.locator('#ch-1 .memo-preview > summary').click(); await p.locator('#ch-1 .memo-edit-tap').click(); await ta.waitFor(); };
    await openMemo(); await note.focus(); await remote('x', { memo1: '폰에서 다시 쓴 글' });
    await p.locator('.memo-done').click(); await p.waitForTimeout(500);
    assert.equal((await db()).x.chapters[1].memo, '폰에서 다시 쓴 글');
    // 내가 쓴 뒤 다른 기기가 고쳤으면 새 글을 두고, 내 글은 휴지통에 남김
    await openMemo(); await ta.pressSequentially(' 내가 덧붙임'); await saved(() => JSON.parse(localStorage.getItem('e2e-books')).x.chapters[1].memo.endsWith('내가 덧붙임'));
    await p.waitForTimeout(400); await remote('x', { memo1: '폰에서 다시 쓴 글' + '!' }); await p.locator('.memo-done').click(); await p.waitForTimeout(400);
    assert.equal((await db()).x.chapters[1].memo, '폰에서 다시 쓴 글!');
    assert.match(await p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /trash/i.test(k)))), /내가 덧붙임/);
    await remote('x', { memo1: '폰에서 다시 쓴 글' });
    await openMemo(); await note.evaluate((e) => { e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    // 다른 기기에서 목차가 바뀌면 편집창을 닫아 다른 챕터에 저장되지 않게 함
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('e2e-books')); d.x.chapters.unshift({ t: '머리말', lv: 0, done: null, memo: '' }); d.x.updatedAt = Date.now() + 1000; localStorage.setItem('e2e-books', JSON.stringify(d)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' })); });
    await p.waitForFunction(() => /머리말/.test(document.getElementById('ch-0').innerText)); assert.equal(await ta.count(), 0);
    await p.keyboard.type('!'); assert.equal(await note.inputValue(), '처음 메모 새로 쓴 글........!', '다시 그려도 커서 자리를 유지');
    await saved(() => JSON.parse(localStorage.getItem('e2e-books')).x.note.endsWith('!'));
    assert.equal((await db()).x.chapters[2].memo, '폰에서 다시 쓴 글');
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('e2e-books')); d.x.chapters.shift(); d.x.updatedAt = Date.now() + 2000; localStorage.setItem('e2e-books', JSON.stringify(d)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' })); });
    await p.waitForFunction(() => !/머리말/.test(document.getElementById('ch-0').innerText));

    // 수정 화면: 손대지 않은 칸은 다른 기기의 값을 유지
    await p.goto(base + '#edit-x'); await p.locator('#f-title').waitFor();
    await remote('x', { author: '폰 저자', goalDate: '2027-01-10', totalPages: 300 });
    await p.fill('#f-title', '읽는 책 둘째 판'); await p.click('#f-submit');
    await saved(() => JSON.parse(localStorage.getItem('e2e-books')).x.title === '읽는 책 둘째 판');
    const x = (await db()).x;
    assert.deepEqual([x.author, x.goalDate, x.totalPages, x.chapters[0].done], ['폰 저자', '2027-01-10', 300, '2026-10-01']);

    // 여기까지 읽음: 메뉴가 닫히고 초점은 같은 줄
    await p.locator('#ch-2 .chapter-options > summary').click(); await p.locator('#ch-2 [data-act="upto"]').click();
    assert.equal(await p.locator('.chapter-options[open]').count(), 0); assert.equal(await focused(), 'ch-2');
    // 남은 것만은 다른 책으로 이어지지 않음
    await p.click('[data-act="remaining"]'); await p.goto(base + '#book-y'); await p.locator('.done-banner').waitFor();
    assert.equal(await p.locator('[data-act="read-fold"], #ch-0').first().isVisible(), true, '완독한 책의 챕터가 비어 보이지 않음');
    await p.locator('[data-act="reread"]').click(); assert.equal(await focused(), 'rereadno');
    const colors = await p.locator('[data-act="rereadyes"]').evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
    assert.notEqual(colors[1], 'rgb(230, 230, 235)', '확인 단추 글자가 보임');

    // 연간 기록: 고른 해가 보이고, 책에서 그 해로 돌아옴
    await p.goto(base + '#year-2025'); await p.locator('.tabs a.tab').first().waitFor();
    assert.notEqual(await p.locator('.tabs a[aria-current="page"]').evaluate((e) => getComputedStyle(e, '::before').content), 'none');
    await p.locator('a.book').first().click(); await p.locator('.done-banner').waitFor();
    assert.equal((await p.locator('a.back').innerText()).trim(), '‹ 연간 기록'); await p.locator('a.back').click();
    await p.waitForFunction(() => location.hash === '#year-2025');

    // 붙여 넣기 칸에 손으로 쳐도 이미 넣은 목차를 덮지 않음. 다른 권은 추가할 수 있음
    await p.goto(base + '#add'); await p.fill('#f-toc', '1장 가\n2장 나'); await p.locator('#f-paste').pressSequentially('첫 장 이름', { delay: 150 });
    await p.fill('#f-title', '로마인 이야기 10'); assert.equal(await p.inputValue('#f-toc'), '1장 가\n2장 나');
    await p.fill('#f-toc', ''); await p.fill('#f-paste', ''); await p.locator('#f-paste').pressSequentially('첫째 장'); // 손으로 친 목차도 단추 한 번에 저장
    await p.click('#f-submit'); await p.locator('.chapters').waitFor();
    await saved(() => Object.values(JSON.parse(localStorage.getItem('e2e-books'))).some((b) => b.title === '로마인 이야기 10'));
    // 메모를 쓰는 중에 책이 지워지면 바로 알림
    await p.goto(base + '#book-x'); await p.locator('[data-act="edit-note"]').first().click(); await p.locator('textarea[data-act="note"]').focus();
    await p.waitForTimeout(10500); // 방금 저장한 책은 10초 동안 지우지 않음
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('e2e-books')); delete d.x; localStorage.setItem('e2e-books', JSON.stringify(d)); window.dispatchEvent(new StorageEvent('storage', { key: 'e2e-books' })); });
    await p.getByText('이 책을 찾을 수 없습니다').waitFor();
    await c3.close();
  });

  await step("화면 오류 없음", async () => { assert.deepEqual(errors, []); });
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) process.exit(1);

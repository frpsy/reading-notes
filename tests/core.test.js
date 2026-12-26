import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as C from "../js/core.js";
import {
  escapeHtml, dnum, dstr, parseToc, tocText, isGroup, leavesOf, descLeaves, metrics,
  autoDates, toggleChapter, nextLeafIndex, completeThrough, activityByDate, currentStreak, longestStreak, streakStatus, heatmapWeeks, goalInfo, chartGeometry, normalizeBook, parseCatalogText,
  agoText,
} from "../js/core.js";

const book = (extra = {}) => Object.assign({
  id: "x", title: "t", author: "", totalPages: null, startDate: null, endDate: null, endAuto: false,
  goalDate: null, rating: 0, note: "", createdAt: 0, updatedAt: 0,
  chapters: parseToc("1부\n  1장\n  2장\n2부\n  3장\n  4장"),
}, extra);

test("escapeHtml", () => {
  assert.equal(escapeHtml('<a href="x">&\'</a>'), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  assert.equal(escapeHtml(null), "");
});

test("날짜 변환", () => {
  assert.equal(dstr(dnum("2026-10-30")), "2026-10-30");
  for (const s of ["2026-13-01", "2026-00-10", "2026-02-31", "2026-04-31", "2026-1-1", "", null]) assert.equal(dnum(s), null, String(s));
  assert.equal(dstr(dnum("2024-02-29")), "2024-02-29"); // 윤일
  assert.equal(dnum("2026-02-29"), null);
  assert.equal(dnum("abc"), null);
  assert.equal(agoText("2026-10-29", "2026-10-30"), "어제");
  assert.equal(agoText("2026-10-30", "2026-10-30"), "오늘");
  assert.equal(agoText("2026-10-20", "2026-10-30"), "10일 전");
});

test("목차: 들여쓰기·쪽수", () => {
  const it = parseToc("1부 시작 ........ 9\n  1장 왜 ........ 11\n  2장 무엇 … 27\n2부\n  3장\t45");
  assert.deepEqual(it.map((c) => [c.t, c.lv, c.p]), [
    ["1부 시작", 0, 9], ["1장 왜", 1, 11], ["2장 무엇", 1, 27], ["2부", 0, null], ["3장", 1, 45],
  ]);
});

test("목차: 번호 단계와 단계 점프 보정", () => {
  const it = parseToc("1 개요\n1.1 배경\n1.1.1 세부\n3.1.1.1.1 깊은");
  assert.deepEqual(it.map((c) => c.lv), [0, 1, 2, 3]);
  const jump = parseToc("가\n      나");
  assert.equal(jump[1].lv, 1);
});

test("목차 왕복", () => {
  const b = book();
  b.chapters[1].p = 11;
  const again = parseToc(tocText(b));
  assert.deepEqual(again.map((c) => [c.t, c.lv, c.p]), b.chapters.map((c) => [c.t, c.lv, c.p]));
});

test("묶음·읽을 단위", () => {
  const ch = book().chapters;
  assert.equal(isGroup(ch, 0), true);
  assert.equal(isGroup(ch, 1), false);
  assert.deepEqual(leavesOf(ch), [1, 2, 4, 5]);
  assert.deepEqual(descLeaves(ch, 3), [4, 5]);
});

test("체크·종료일 자동 입력/해제", () => {
  const b = book();
  toggleChapter(b, 0, "2026-10-01");
  assert.equal(b.startDate, "2026-10-01");
  assert.equal(b.endDate, null);
  toggleChapter(b, 3, "2026-10-05");
  assert.equal(b.endDate, "2026-10-05");
  assert.equal(b.endAuto, true);
  toggleChapter(b, 4, "2026-10-06"); // 하나 풀기
  assert.equal(b.endDate, null);
  assert.equal(b.endAuto, false);
});

test("수동 종료일은 다 읽었을 때만 유지", () => {
  const b = book({ endDate: "2026-11-01", endAuto: false });
  toggleChapter(b, 1, "2026-10-01");
  autoDates(b);
  assert.equal(b.endDate, null); // 아직 다 안 읽음 → 종료일 없음
});

test("종료일만 있고 안 읽은 책은 완독이 아님", () => {
  const b = book({ endDate: "2026-10-31" });
  assert.notEqual(metrics(b, "2026-10-31").status, "done");
});

test("진척·속도·예상일", () => {
  const b = book({ startDate: "2026-10-01" });
  toggleChapter(b, 1, "2026-10-02");
  const m = metrics(b, "2026-10-04");
  assert.equal(m.L, 4);
  assert.equal(m.D, 1);
  assert.equal(m.pct, 0.25);
  assert.equal(m.status, "reading");
  assert.equal(m.days, 4);
  assert.equal(m.etaIn, null, "기록이 1챕터뿐이면 예상일을 계산하지 않음");
  toggleChapter(b, 2, "2026-10-03"); toggleChapter(b, 4, "2026-10-04");
  const m3 = metrics(b, "2026-10-04"); // 3챕터 / 4일
  assert.equal(m3.etaIn, 2);
  assert.equal(m3.etaStr, "2026-10-06");
  assert.equal(metrics(book(), "2026-10-04").status, "todo");
});

test("분량 기준 진행률", () => {
  const b = book({ totalPages: 100 });
  [10, 20, 50, 60].forEach((p, i) => { b.chapters[[1, 2, 4, 5][i]].p = p; });
  b.chapters[0].p = 10; b.chapters[3].p = 50;
  toggleChapter(b, 1, "2026-10-01");
  const m = metrics(b, "2026-10-02");
  assert.equal(m.pagesTotal, 91);
  assert.equal(m.pagesRead, 10);
  assert.ok(Math.abs(m.pagePct - 10 / 91) < 1e-9);
});

test("분량 계산: 중간 쪽수 누락·묶음 경계·마지막 쪽수", () => {
  const b = book({ totalPages: 100 });
  const indices = [1, 2, 4, 5];
  [10, 25, 50, 70].forEach((p, i) => { b.chapters[indices[i]].p = p; });
  b.chapters[3].p = 45; // 다음 묶음의 시작 쪽수 역시 경계로 사용
  const m = metrics(b, "2026-10-02");
  assert.equal(m.pagesTotal, 86); // 15 + 20 + 20 + 31
  assert.equal(m.pagesRead, 0);
  b.chapters[1].done = "2026-10-01";
  assert.equal(metrics(b, "2026-10-02").pagesRead, 15);
  b.chapters[2].p = null;
  assert.equal(metrics(b, "2026-10-02").pagePct, null, "읽을 단위의 시작 쪽수가 없으면 계산하지 않음");
  b.chapters[2].p = 25;
  b.totalPages = null;
  assert.equal(metrics(b, "2026-10-02").pagesTotal, null, "마지막 쪽수를 알 수 없으면 계산하지 않음");
});

test("분량 계산: 3,000개 챕터의 일관성", () => {
  const chapters = Array.from({ length: 3000 }, (_, i) => ({
    t: String(i + 1), lv: 0, p: i + 1,
    done: i < 1500 ? "2026-10-01" : null, memo: "",
  }));
  const m = metrics(book({ chapters, totalPages: 3000 }), "2026-10-02");
  assert.equal(m.L, 3000);
  assert.equal(m.pagesTotal, 3000);
  assert.equal(m.pagesRead, 1500);
  assert.equal(m.pagePct, 0.5);
});

test("연속 stale 표시", () => {
  const b = book({ startDate: "2026-10-01" });
  toggleChapter(b, 1, "2026-10-02");
  assert.equal(metrics(b, "2026-10-08").stale, false);
  assert.equal(metrics(b, "2026-10-09").stale, true);
});

test("목표일 안내", () => {
  const b = book({ startDate: "2026-10-01", goalDate: "2026-10-20" });
  toggleChapter(b, 1, "2026-10-02");
  assert.equal(goalInfo(b, metrics(b, "2026-10-04"), "2026-10-04").cmp, null, "기록이 부족하면 속도 비교 생략");
  toggleChapter(b, 2, "2026-10-03"); toggleChapter(b, 4, "2026-10-04");
  const m = metrics(b, "2026-10-04");
  const g = goalInfo(b, m, "2026-10-04");
  assert.match(g.text, /16일/);
  assert.equal(g.short, "목표까지 16일 · 16일에 1챕터");
  assert.equal(goalInfo({ ...b, goalDate: "2026-10-05" }, m, "2026-10-04").short, "목표까지 1일 · 하루 1챕터");
  assert.equal(goalInfo({ ...b, goalDate: "2026-10-01" }, m, "2026-10-04").short, "목표일 3일 지남 · 남은 1챕터");
  assert.equal(g.cmp.tone, "done");
  const late = goalInfo({ ...b, goalDate: "2026-10-05" }, m, "2026-10-04");
  assert.match(late.cmp.text, /목표보다 1일 뒤/); assert.notEqual(late.cmp.tone, "warn");
  assert.equal(goalInfo(book(), m, "2026-10-04"), null);
});

test("누적 그래프 좌표", () => {
  const b = book({ startDate: "2026-10-01" });
  assert.equal(chartGeometry(b, metrics(b, "2026-10-04"), "2026-10-04"), null);
  toggleChapter(b, 1, "2026-10-02");
  const g = chartGeometry(b, metrics(b, "2026-10-04"), "2026-10-04");
  assert.ok(g.path.startsWith("M"));
  assert.equal(g.D, 1);
  assert.equal(g.today.show, true);
});

test("정규화", () => {
  const b = normalizeBook({ title: "a", chapters: [{ t: "x", lv: 5, done: "bad" }, { t: "" }], rating: 9, totalPages: -3 });
  assert.equal(b.chapters.length, 1);
  assert.equal(b.chapters[0].lv, 0);
  assert.equal(b.chapters[0].done, null);
  assert.equal(b.rating, 5);
  assert.equal(b.totalPages, null);
});

test("준비된 책 문안", () => {
  const c = parseCatalogText("제목: A\n저자: B\n쪽수: 120\n출처: S\n목차:\n1장 ........ 5\n  1.1 ........ 6\n");
  assert.equal(c.title, "A");
  assert.equal(c.totalPages, 120);
  assert.equal(parseToc(c.toc).length, 2);
});

test("catalog 파일이 모두 읽힘", () => {
  const idx = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url)));
  assert.ok(idx.length >= 1);
  for (const x of idx) {
    const c = parseCatalogText(fs.readFileSync(new URL("../catalog/" + x.file, import.meta.url), "utf8"));
    const items = parseToc(c.toc);
    assert.ok(c.title && items.length > 5, x.file);
    if (items.some((i) => i.p != null)) assert.ok(items.every((i) => i.p != null), x.file + " 쪽수");
    const m = metrics({ chapters: items, totalPages: c.totalPages });
    assert.ok(m.L > 0, x.file + " 읽을 챕터 계산");
    if (items.every((i) => i.p != null)) assert.ok(m.pagesTotal > 0, x.file + " 분량 계산");
  }
});

test("책을 담기만 하면 독서 예정, 첫 챕터를 읽어야 읽는 중", () => {
  const b = C.normalizeBook({title:"새 책", chapters:C.parseToc("1장\n2장")});
  assert.equal(b.startDate,null);
  assert.equal(C.metrics(b, "2026-11-04").status,"todo");
  C.toggleChapter(b,0,"2026-11-04");
  assert.equal(b.startDate,"2026-11-04");
  assert.equal(C.metrics(b, "2026-11-04").status,"reading");
});

test("이어 읽기: 다음 읽을 단위", () => {
  const b = book();
  assert.equal(nextLeafIndex(b), 1);
  toggleChapter(b, 1, "2026-10-01");
  assert.equal(nextLeafIndex(b), 2);
  toggleChapter(b, 0, "2026-10-02"); // 묶음 전체 체크
  assert.equal(nextLeafIndex(b), 4);
  toggleChapter(b, 3, "2026-10-02");
  assert.equal(nextLeafIndex(b), -1);
  assert.equal(nextLeafIndex({ chapters: [] }), -1);
});

test("독서 기록: 날짜별 집계·연속 일수", () => {
  const a = book(), b = book();
  toggleChapter(a, 1, "2026-10-27");
  toggleChapter(a, 2, "2026-10-28");
  toggleChapter(b, 1, "2026-10-28");
  toggleChapter(b, 2, "2026-10-30");
  const m = activityByDate([a, b]);
  assert.deepEqual(m, { "2026-10-27": 1, "2026-10-28": 2, "2026-10-30": 1 });
  assert.equal(currentStreak(m, "2026-10-30"), 1);
  assert.equal(currentStreak(m, "2026-10-31"), 1); // 오늘 기록이 없으면 어제부터
  assert.equal(currentStreak(m, "2026-11-02"), 0);
  assert.equal(currentStreak({ "2026-10-29": 1, "2026-10-30": 1 }, "2026-10-30"), 2);
  assert.equal(longestStreak(m), 2);
  assert.equal(longestStreak({}), 0);
});

test("히트맵: 주 단위 열·오늘 위치", () => {
  const m = { "2026-10-30": 2, "2026-10-26": 5 };
  const cols = heatmapWeeks(m, "2026-10-30", 12); // 2026-10-30 은 금요일
  assert.equal(cols.length, 12);
  assert.ok(cols.every((c) => c.length === 7));
  const last = cols[11];
  assert.equal(last[0].date, "2026-10-25"); // 일요일 시작
  assert.equal(last[5].date, "2026-10-30");
  assert.equal(last[5].count, 2);
  assert.equal(last[5].level, 2);
  assert.equal(last[1].level, 3);
  assert.equal(last[6].future, true);
  assert.equal(last[5].future, false);
});

test("여기까지 읽음: 앞 단위 일괄 완료, 기존 날짜 유지", () => {
  const b = book();
  toggleChapter(b, 1, "2026-10-01");
  completeThrough(b, 4, "2026-10-05"); // 3장까지
  assert.equal(b.chapters[1].done, "2026-10-01");
  assert.equal(b.chapters[2].done, "2026-10-05");
  assert.equal(b.chapters[4].done, "2026-10-05");
  assert.equal(b.chapters[5].done, null);
  assert.equal(b.startDate, "2026-10-01");
  completeThrough(b, 5, "2026-10-06");
  assert.equal(b.endDate, "2026-10-06");
  assert.equal(b.endAuto, true);
});

test("정규화: 달력에 없는 날짜는 버림", () => {
  const b = normalizeBook({ title: "a", startDate: "2026-02-31", goalDate: "2026-12-31", chapters: [{ t: "x", done: "2026-04-31" }] });
  assert.equal(b.startDate, null);
  assert.equal(b.goalDate, "2026-12-31");
  assert.equal(b.chapters[0].done, null);
});

test("메모 모아보기·검색", () => {
  const b = C.normalizeBook({ title: "인생의 역사", author: "신형철", chapters: [
    { t: "1부", lv: 0, memo: "" }, { t: "1장", lv: 1, memo: "좋은 문장", done: "2026-01-02" }, { t: "2장", lv: 1, memo: "질문" },
  ] });
  assert.deepEqual(C.memosOf(b).map((x) => [x.i, x.t, x.memo, x.done]), [[1, "1장", "좋은 문장", "2026-01-02"], [2, "2장", "질문", null]]);
  assert.ok(C.matchBook(b, "인생 의"));
  assert.ok(C.matchBook(b, "신형"));
  assert.ok(C.matchBook(b, ""));
  assert.ok(!C.matchBook(b, "실용"));
  assert.ok(C.matchBook({ title: "The Pragmatic Programmer" }, "pragmatic"));
});

test("연간 기록 요약", () => {
  const a = C.normalizeBook({ id: "a", title: "A", rating: 4, startDate: "2025-12-30", chapters: [
    { t: "1", done: "2025-12-31" }, { t: "2", done: "2026-01-03" }, { t: "3", done: "2026-01-03" },
  ] });
  const b = C.normalizeBook({ id: "b", title: "B", chapters: [{ t: "1", done: "2026-03-10" }, { t: "2" }] });
  const s = C.yearSummary([a, b], 2026, "2026-10-30");
  assert.deepEqual(s.years, ["2026", "2025"]);
  assert.deepEqual(s.done.map((x) => [x.id, x.end, x.rating, x.days]), [["a", "2026-01-03", 4, 5]]);
  assert.equal(s.months[0], 2);
  assert.equal(s.months[2], 1);
  assert.equal(s.chapters, 3);
  assert.equal(s.readDays, 2);
  const s25 = C.yearSummary([a, b], "2025", "2026-10-30");
  assert.equal(s25.done.length, 0);
  assert.equal(s25.chapters, 1);
});

test("읽기 알림: 오늘 읽음·끊길 위험·쉬는 중·기록 없음", () => {
  const m = { "2026-10-28": 1, "2026-10-29": 1, "2026-10-30": 2 };
  assert.deepEqual(streakStatus(m, "2026-10-30"), { state: "today", streak: 3, gap: 0 });
  assert.deepEqual(streakStatus(m, "2026-10-31"), { state: "risk", streak: 3, gap: 1 });
  assert.deepEqual(streakStatus(m, "2026-11-03"), { state: "lapsed", streak: 0, gap: 4 });
  assert.deepEqual(streakStatus({}, "2026-10-31"), { state: "none", streak: 0, gap: 0 });
});

test("오류 안내: Firebase 코드는 한국어로, 앱의 한국어 문장은 그대로", async () => {
  const { friendlyError } = await import("../js/core.js");
  assert.match(friendlyError({ code: "permission-denied", message: "Missing or insufficient permissions." }), /다시 로그인/);
  assert.match(friendlyError({ code: "unavailable", message: "Failed to get document because the client is offline." }), /연결/);
  assert.match(friendlyError({ code: "auth/popup-blocked" }), /팝업 차단/);
  assert.match(friendlyError(new Error("Failed to get document because the client is offline.")), /연결/);
  assert.equal(friendlyError(new Error("다른 기기에서 삭제한 책입니다.")), "다른 기기에서 삭제한 책입니다.");
  assert.equal(friendlyError(new Error("Something odd"), "기본 안내"), "기본 안내");
  assert.ok(!/[A-Za-z]{4,}/.test(friendlyError(undefined)), "영문 원문이 남지 않음");
});

test("목차 수정: 같은 제목으로 기록을 옮기고 사라지는 기록을 알려 줌", async () => {
  const { carryOver } = await import("../js/core.js");
  const old = [
    { t: "1장", lv: 0, p: 1, done: "2026-10-01", memo: "첫 메모" },
    { t: "2장", lv: 0, p: 5, done: "2026-10-02", memo: "" },
    { t: "같은 제목", lv: 0, p: 9, done: null, memo: "앞" },
    { t: "같은 제목", lv: 0, p: 12, done: null, memo: "뒤" },
    { t: "기록 없음", lv: 0, p: 15, done: null, memo: "" },
  ];
  const items = C.parseToc("1장\n두 번째 장\n같은 제목\n같은 제목\n새 장");
  const r = carryOver(old, items);
  assert.equal(r.items[0].memo, "첫 메모"); assert.equal(r.items[0].done, "2026-10-01");
  assert.equal(r.items[1].done, null);
  assert.deepEqual(r.items.slice(2, 4).map((x) => x.memo), ["앞", "뒤"]);
  assert.deepEqual(r.lost, [{ t: "2장", done: "2026-10-02", memo: "" }]); // 기록 없는 챕터는 경고 대상 아님
  assert.deepEqual(carryOver(old, C.parseToc(old.map((c) => c.t).join("\n"))).lost, []);
  assert.equal(old[0].memo, "첫 메모", "원본은 바꾸지 않음");
});

test("중복 책 확인: 제목(공백·문장부호 무시)과 저자", async () => {
  const { findDuplicate } = await import("../js/core.js");
  const books = [{ id: "a", title: "실용주의 프로그래머", author: "데이비드 토머스" }, { id: "b", title: "인생 역사", author: "" }];
  assert.equal(findDuplicate(books, "실용주의  프로그래머", "").id, "a");
  assert.equal(findDuplicate(books, "실용주의 프로그래머!", "데이비드 토머스").id, "a");
  assert.equal(findDuplicate(books, "실용주의 프로그래머", "다른 저자"), null);
  assert.equal(findDuplicate(books, "인생역사", "누군가").id, "b", "기존 책 저자가 비어 있으면 제목만 비교");
  assert.equal(findDuplicate(books, "다른 책", ""), null);
  assert.equal(findDuplicate(books, "인생 역사", "", "b"), null, "자기 자신 제외");
  assert.equal(findDuplicate(books, "", ""), null);
  assert.equal(findDuplicate(books, "인생 역사: 시를 읽는 마음", "").id, "b", "한쪽에만 부제가 있으면 같은 책");
  assert.equal(findDuplicate([{ id: "s", title: "사피엔스 - 유인원에서 사이보그까지", author: "" }], "사피엔스", "").id, "s");
  assert.equal(findDuplicate([{ id: "v", title: "토지: 1부", author: "" }], "토지: 2부", ""), null, "부제가 서로 다르면 다른 책");
  assert.equal(findDuplicate([{ id: "n", title: "인생", author: "" }], "인생 역사", ""), null, "앞부분만 같은 제목은 다른 책");
  assert.equal(findDuplicate([{ id: "p", title: "실용주의 프로그래머", author: "" }], "실용주의 프로그래머(20주년 기념판)", "").id, "p", "괄호 안 판본 표기는 무시");
});

test("책 찾기: 직접 추가·복구한 같은 책도 이미 있는 책으로 봄", async () => {
  const { findSimilarBook } = await import("../js/core.js");
  const books = [{ id: "a", title: "실용주의 프로그래머", author: "데이비드 토머스 · 앤드루 헌트" }, { id: "r", title: "도파민네이션 (복구본)", author: "" }, { id: "i", title: "인생", author: "" }];
  assert.equal(findSimilarBook(books, "실용주의 프로그래머(20주년 기념판)").id, "a", "저자 표기·판본 표기가 달라도 같은 책");
  assert.equal(findSimilarBook(books, "도파민네이션").id, "r", "복구본도 같은 책");
  assert.equal(findSimilarBook(books, "인생의 역사"), null, "짧은 제목의 앞부분만 같으면 다른 책");
  assert.equal(findSimilarBook(books, "내면소통"), null);
  const one = (title) => [{ id: "s", title, author: "" }];
  assert.equal(findSimilarBook(one("로마인 이야기 1"), "로마인 이야기 10"), null, "1권과 10권은 다른 책");
  assert.equal(findSimilarBook(one("해리 포터: 마법사의 돌"), "해리 포터: 비밀의 방"), null, "부제가 서로 다르면 다른 책");
  assert.equal(findSimilarBook(one("사피엔스: 유인원에서 사이보그까지"), "사피엔스").id, "s", "한쪽에만 부제가 있으면 같은 책");
  assert.equal(findSimilarBook(one("코스모스: 초판 (개정판)"), "코스모스: 초판").id, "s");
});


test("아주 작은 습관의 힘·도파민네이션: 공식 한국어판 목차와 쪽수", () => {
  const list = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url), "utf8"));
  for (const [file, title, author, pages, groups, chapterCount] of [
    ["atomic-habits-ko.txt", "아주 작은 습관의 힘", "제임스 클리어", 360, 6, 20],
    ["dopamine-nation-ko.txt", "도파민네이션", "애나 렘키", 316, 3, 9],
  ]) {
    assert.equal(list.filter((x) => x.file === file).length, 1, "목록에 한 번만 등록: " + file);
    const book = parseCatalogText(fs.readFileSync(new URL("../catalog/" + file, import.meta.url), "utf8"));
    const chapters = parseToc(book.toc);
    assert.equal(book.title, title);
    assert.equal(book.author, author);
    assert.equal(book.totalPages, pages);
    assert.equal(chapters.filter((x) => /^\d+부 /.test(x.t) && isGroup(chapters, chapters.indexOf(x))).length, groups);
    assert.equal(chapters.filter((x) => /^\d+장 /.test(x.t)).length, chapterCount);
    assert.ok(chapters.every((x) => x.p == null), "시작 페이지를 추측하지 않음: " + file);
  }
  const ah = parseToc(parseCatalogText(fs.readFileSync(new URL("../catalog/atomic-habits-ko.txt", import.meta.url), "utf8")).toc).map((x) => x.t);
  assert.deepEqual(ah.slice(-4), ["에필로그 100번만 반복하면 그게 당신의 무기가 된다", "부록 1 사람들의 행동에 관한 18가지 진실", "부록 2 이 책을 즐겁게 읽었다면", "주석"], "공식 목차의 뒷부분(주석 포함)");
});

test("글자 크기: 범위·단위·잘못된 값 처리", () => {
  assert.equal(C.clampFontScale(undefined), 100);
  assert.equal(C.clampFontScale(null), 100);
  assert.equal(C.clampFontScale(""), 100);
  assert.equal(C.clampFontScale("abc"), 100);
  assert.equal(C.clampFontScale(true), 100);
  assert.equal(C.clampFontScale("110"), 110);
  assert.equal(C.clampFontScale(112), 110);
  assert.equal(C.clampFontScale(50), 90);
  assert.equal(C.clampFontScale(500), 130);
  assert.equal(C.stepFontScale(100, 1), 105);
  assert.equal(C.stepFontScale(100, -1), 95);
  assert.equal(C.stepFontScale(130, 1), 130);
  assert.equal(C.stepFontScale(90, -1), 90);
});

test("읽은 날 입력: 미래 날짜는 오늘로, 틀린 형식은 비움", () => {
  assert.equal(C.clampPastDate("2026-11-10", "2026-11-14"), "2026-11-10");
  assert.equal(C.clampPastDate("2026-11-14", "2026-11-14"), "2026-11-14");
  assert.equal(C.clampPastDate("2026-12-01", "2026-11-14"), "2026-11-14");
  assert.equal(C.clampPastDate("", "2026-11-14"), null);
  assert.equal(C.clampPastDate("2026-02-31", "2026-11-14"), null);
});

test("recentDays: 오늘까지 최근 n일을 오래된 날부터 돌려줌", () => {
  const days = C.recentDays({ "2026-11-17": 2, "2026-11-15": 1, "2026-11-01": 9 }, "2026-11-17", 7);
  assert.equal(days.length, 7);
  assert.equal(days[0].date, "2026-11-11");
  assert.deepEqual(days.slice(-3).map((d) => d.count), [1, 0, 2]);
  assert.deepEqual(C.recentDays({}, "잘못된 날짜", 7), []);
});

test("heatmapMonths: 새 달이 시작되는 주에 'N월', 붙은 표시는 앞의 것을 뺌", () => {
  const cols = C.heatmapWeeks({}, "2026-11-18", 12);
  const labels = C.heatmapMonths(cols);
  assert.equal(labels.length, 12);
  assert.deepEqual(labels.filter(Boolean), ["9월", "10월", "11월"]);
  assert.equal(labels[0], "");
});

test("스트레스(새폴스키): 공식 한국어판 18장 목차와 쪽수", () => {
  const list = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url), "utf8"));
  assert.equal(list.filter((x) => x.file === "stress-sapolsky-ko.txt").length, 1);
  const book = parseCatalogText(fs.readFileSync(new URL("../catalog/stress-sapolsky-ko.txt", import.meta.url), "utf8"));
  const chapters = parseToc(book.toc);
  assert.equal(book.title, "스트레스");
  assert.equal(book.author, "로버트 M. 새폴스키");
  assert.equal(book.totalPages, 760);
  assert.equal(chapters.filter((x) => /^\d+장 /.test(x.t)).length, 18);
  assert.equal(chapters[0].t, "머리말");
  assert.deepEqual(chapters.slice(-3).map((x) => x.t), ["18장 스트레스 관리하기", "주(註)", "더 읽을거리"]);
  assert.deepEqual(chapters.slice(-3).map((x) => x.p), [569, 623, 645]);
});

test("새폴스키 한국어 번역서 5권: 목차, 쪽수, 서로 다른 책으로 구분", () => {
  const files = ["determined-ko.txt", "stress-sapolsky-ko.txt", "behave-ko.txt", "monkeyluv-ko.txt", "primates-memoir-ko.txt"];
  const list = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url), "utf8"));
  const books = files.map((file) => {
    assert.equal(list.filter((x) => x.file === file).length, 1, file);
    const c = parseCatalogText(fs.readFileSync(new URL("../catalog/" + file, import.meta.url), "utf8"));
    assert.equal(c.author, "로버트 M. 새폴스키");
    return { id: file, title: c.title, totalPages: c.totalPages, chapters: parseToc(c.toc) };
  });
  assert.deepEqual(books.map((b) => metrics(b).L), [19, 21, 25, 23, 29]);
  assert.deepEqual(books.map((b) => metrics(b).pagesTotal), [638, 754, 1032, 296, 456]);
  for (const b of books) assert.equal(C.findSimilarBook(books.filter((x) => x !== b), b.title), null, b.title);
});

test("기브 앤 테이크: 공식 한국어판 9장 목차와 시작 쪽수", () => {
  const list = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url), "utf8"));
  assert.equal(list.filter((x) => x.file === "give-and-take-ko.txt").length, 1);
  const book = parseCatalogText(fs.readFileSync(new URL("../catalog/give-and-take-ko.txt", import.meta.url), "utf8"));
  const chapters = parseToc(book.toc);
  assert.equal(book.title, "기브 앤 테이크");
  assert.equal(book.author, "애덤 그랜트");
  assert.equal(book.totalPages, 464);
  assert.equal(chapters.filter((x) => x.lv === 0 && /^\d장 /.test(x.t)).length, 9);
  assert.equal(chapters.filter((x) => x.lv === 1).length, 83);
  assert.ok(chapters.every((x) => x.p != null), "모든 항목에 시작 쪽수");
  assert.deepEqual(chapters.slice(-3).map((x) => x.p), [418, 431, 437]);
  assert.equal(metrics({ chapters, totalPages: book.totalPages }).pagesTotal, 460, "5쪽부터 464쪽까지");
});

test("고요한 읽기(이승우): 공식 차례 14항목과 시작 쪽수", () => {
  const list = JSON.parse(fs.readFileSync(new URL("../catalog/index.json", import.meta.url), "utf8"));
  assert.equal(list.filter((x) => x.file === "goyohan-ilgi-ko.txt").length, 1);
  const book = parseCatalogText(fs.readFileSync(new URL("../catalog/goyohan-ilgi-ko.txt", import.meta.url), "utf8"));
  const chapters = parseToc(book.toc);
  assert.equal(book.title, "고요한 읽기");
  assert.equal(book.author, "이승우");
  assert.equal(book.totalPages, 260);
  assert.equal(chapters.length, 14);
  assert.deepEqual([chapters[0].t, chapters[0].p], ["서문 감추어진 동굴", 5]);
  assert.deepEqual(chapters.slice(-2).map((x) => [x.t, x.p]), [["대기만성", 229], ["고요한 읽기의 목록", 253]]);
});

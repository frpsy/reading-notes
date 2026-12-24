// 책 상세 화면: 진척, 날짜, 그래프, 챕터 체크, 메모, 평점.
import { state } from "./state.js?v=106";
import { esc, fmt, ago } from "./util.js?v=106";
import { metrics as calcMetrics, dnum, dstr, todayStr, goalInfo, chartGeometry, fmtShort, isGroup, descLeaves, nextLeafIndex, memosOf } from "./core.js?v=106";
import { CHECK, DASH, CHEVRON, DOTS, coverHtml, notFound, paceText, backHtml } from "./view-common.js?v=106";

// 단추에는 챕터 번호만 짧게 적고, 번호가 없는 제목은 그대로 둡니다(길면 말줄임).
function shortName(t) { const m = /^(?:제\s*)?\d+\s*(?:장|강|부|화|편)(?=[\s.,:·]|$)/.exec(t); return m ? m[0] : t; }
function nextButton(b, m) {
  const i = m.status === 'done' ? -1 : nextLeafIndex(b);
  if (i < 0) return '';
  const t = b.chapters[i].t;
  return '<button type="button" class="btn primary next-btn" data-act="nextdone" aria-label="' + esc(t) + ' 읽음으로 표시"><span>' + esc(shortName(t)) + '</span> 읽음으로 표시</button>';
}
function doneBanner(b, m) {
  if (m.status !== 'done') return '';
  let s = (m.days ? m.days + '일 동안 ' : '') + m.L + '챕터';
  if (m.rate) s += ' · ' + paceText(m.rate);
  // 같은 책은 서재에 한 권만 두므로, 다시 읽으려면 이 책의 진도를 처음으로 되돌립니다.
  const again = state.ui.confirmReread === b.id ?
    '<div class="confirm"><span>챕터 완료일·시작일·종료일을 지우고 처음부터 다시 읽습니다. 메모와 평점은 그대로 두고, 지금 기록은 이 기기 휴지통에 30일 보관합니다.</span><button type="button" class="btn primary sm" data-act="rereadyes">다시 읽기 시작</button><button type="button" class="btn sm" data-act="rereadno">취소</button></div>' :
    // 다 읽은 직후에는 느낌을 남기는 일이 먼저입니다. 평점이나 메모를 남기면 이 단추는 사라집니다.
    (b.rating || b.note ? '' : '<button type="button" class="btn" data-act="to-note">평점·메모 남기기</button>') + '<button type="button" class="btn" data-act="reread">다시 읽기</button>';
  return '<section class="panel done-banner" aria-label="완독"><b>완독했습니다</b><span>' + esc(s) + '</span><div class="reread">' + again + '</div></section>';
}
function goalHtml(b, m) {
  const g = goalInfo(b, m);
  if (!g) return "";
  const cmp = g.cmp ? ' <span class="chip ' + g.cmp.tone + '">' + esc(g.cmp.text) + "</span>" : "";
  return '<p class="goal">' + esc(g.text) + cmp + "</p>";
}

// 세로 표시선 라벨이 축 숫자나 오른쪽 끝에 겹치지 않도록 정렬을 고릅니다
function anchorAt(x, W, ml) { return x > W - 50 ? "end" : (x < ml + 24 ? "start" : "middle"); }
function chartSvg(b, m) {
  const g = chartGeometry(b, m);
  if (!g) return '<p class="empty-note">챕터를 완료하면 누적 그래프가 그려집니다.</p>';
  const W = g.W, H = g.H, ml = g.ml, mr = g.mr, mt = g.mt, mb = g.mb;
  let s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="누적 완료 챕터 ' + g.D + "개, 전체 " + g.L + '개">';
  g.ticks.forEach(function (t) {
    s += '<line class="ch-grid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + t.y.toFixed(1) + '" y2="' + t.y.toFixed(1) + '"/>';
    s += '<text class="ch-lbl" x="' + (ml - 6) + '" y="' + (t.y + 4).toFixed(1) + '" text-anchor="end">' + t.v + "</text>";
  });
  s += '<path class="ch-area" d="' + g.area + '"/><path class="ch-line" d="' + g.path + '"/>';
  if (g.today.show) {
    s += '<line class="ch-mark" x1="' + g.today.x.toFixed(1) + '" x2="' + g.today.x.toFixed(1) + '" y1="' + mt + '" y2="' + (H - mb) + '"/>';
    s += '<text class="ch-lbl" x="' + g.today.x.toFixed(1) + '" y="11" text-anchor="' + anchorAt(g.today.x, W, ml) + '">오늘</text>';
  }
  if (g.goal.show) {
    s += '<line class="ch-mark" x1="' + g.goal.x.toFixed(1) + '" x2="' + g.goal.x.toFixed(1) + '" y1="' + mt + '" y2="' + (H - mb) + '"/>';
    if (!g.today.show || Math.abs(g.goal.x - g.today.x) > 40) s += '<text class="ch-lbl" x="' + g.goal.x.toFixed(1) + '" y="11" text-anchor="' + anchorAt(g.goal.x, W, ml) + '">목표</text>';
  }
  s += '<circle class="ch-dot" cx="' + g.dot.x.toFixed(1) + '" cy="' + g.dot.y.toFixed(1) + '" r="4.5"/>';
  s += '<text class="ch-lbl" x="' + ml + '" y="' + (H - 8) + '" text-anchor="start">' + fmtShort(g.xStart) + "</text>";
  s += '<text class="ch-lbl" x="' + (W - mr) + '" y="' + (H - 8) + '" text-anchor="end">' + fmtShort(g.xEnd) + "</text>";
  return s + "</svg>";
}

// 긴 메모는 앞 160자를 미리 보여주고 원문은 펼쳐 읽습니다.
function longMemo(text) { return Array.from(text || '').length > 160 || (text || '').split(/\r?\n/).length > 3; }
function memoExcerpt(text) {
  const chars = Array.from(text || '');
  return chars.slice(0, 160).join('').replace(/\s+/g, ' ').trim() + (chars.length > 160 ? '…' : '');
}
function memoPreview(text, index, scope = 'collection') {
  // 읽기 화면의 시작/끝 빈 줄만 숨깁니다. 편집용 원문과 저장 데이터는 그대로 둡니다.
  const visible = String(text || '').replace(/^(?:[ \t]*\r?\n)+/, '').replace(/(?:\r?\n[ \t]*)+$/, '');
  if (!longMemo(visible) && scope === 'collection') return '<p class="memo-text">' + esc(visible) + '</p>';
  // 짧은 독서 메모는 더 펼칠 내용이 없으므로 '전체 보기' 없이 눌러서 바로 편집합니다.
  if (!longMemo(visible) && scope === 'note') return '<div class="note-short"><button type="button" class="memo-text memo-edit-tap" data-act="edit-note" aria-label="독서 메모 수정">' + esc(visible) + '</button></div>';
  const excerpt = memoExcerpt(visible);
  const editable = scope === 'chapter' || scope === 'note';
  const act = scope === 'chapter' ? ' data-act="memo" data-i="' + index + '"' : ' data-act="edit-note"';
  const body = editable
    ? '<button type="button" class="memo-text memo-edit-tap"' + act + ' aria-label="펼친 메모 수정">' + esc(visible) + '</button>'
    : '<p class="memo-text">' + esc(visible) + '</p>';
  return '<details class="memo-preview" data-disclosure="preview-' + scope + '-' + index + '" data-memo-index="' + index + '"><summary class="memo-tap"><span class="memo-excerpt">' + esc(excerpt) + '</span><span class="memo-expand">전체 보기</span><span class="memo-collapse">접기</span></summary>' + body + '</details>';
}
function noteEditor(note) {
  return (note ? memoPreview(note, 'note', 'note') : '') + '<details class="note-editor' + (note ? ' has-note' : '') + '" data-disclosure="note-edit"' + (note ? '' : ' open') + '><summary aria-label="' + (note ? '독서 메모 편집 종료' : '독서 메모 입력란 열고 닫기') + '">' + (note ? '편집 완료' : '<span class="note-closed">메모 쓰기</span><span class="note-open">접기</span>') + '</summary><label class="fld" style="margin-top:12px"><span>전체 느낌, 남기고 싶은 문장</span><textarea maxlength="20000" id="d-note" data-act="note">' + esc(note || '') + '</textarea></label></details>';
}

// 앞에서부터 이어서 읽은 챕터는 한 줄로 접어, 읽던 곳이 바로 보이게 합니다.
// 접는 자리는 화면에 들어올 때 한 번만 정합니다(체크하는 동안 줄이 움직이지 않게). 바로 앞 한 줄은 남겨 둡니다.
const READ_MIN = 3;
function topRead(ch) { // 맨 위 단계 줄 중 앞에서부터 다 읽은 줄의 번호들과, 그다음 줄 번호
  const starts = [];
  let i = 0;
  while (i < ch.length) {
    let end = i + 1;
    while (end < ch.length && ch[end].lv > ch[i].lv) end++;
    for (let j = i; j < end; j++) if (!ch[j].done && !isGroup(ch, j)) return { starts: starts, end: i };
    starts.push(i); i = end;
  }
  return { starts: starts, end: i };
}
function readCut(b, m) {
  const run = topRead(b.chapters), n = run.starts.length;
  let f = state.ui.readFold;
  if (!f || f.id !== b.id) {
    const cut = m.status === 'done' ? (n > READ_MIN ? run.end : 0) : n > READ_MIN ? run.starts[n - 1] : 0;
    f = state.ui.readFold = { id: b.id, cut: cut, open: false };
  }
  // 펼친 동안에는 체크를 풀어도 접기 줄을 그대로 두고, 접을 때는 안 읽은 챕터 앞까지만 접습니다.
  return f.open ? f.cut : Math.min(f.cut, run.end);
}
function readRow(b, cut) {
  const open = state.ui.readFold.open, n = b.chapters.filter(function (_, i) { return i < cut && b.chapters[i].done && !isGroup(b.chapters, i); }).length;
  return '<li class="read-row"><button type="button" data-act="read-fold" aria-expanded="' + open + '"><span>읽은 ' + n + '챕터 ' + (open ? '접기' : '보기') + '</span>' + CHEVRON + '</button></li>';
}

function chaptersHtml(b, m) {
  const ui = state.ui;
  const ch = b.chapters, nextLeaf = m.status === 'done' ? -1 : m.leafIdx.find(function (i) { return !ch[i].done });
  const fold = readCut(b, m), cut = ui.onlyRemaining ? 0 : fold; // 「남은 것만」일 때도 접는 자리는 정해 둡니다(메모에서 바로 올 때 필요).
  let out = cut ? readRow(b, cut) : '', skipLv = null;
  for (let i = cut && !ui.readFold.open ? cut : 0; i < ch.length; i++) {
    const c = ch[i], page = c.p != null ? '<span class="pg">' + c.p + '쪽</span>' : '';
    if (skipLv !== null) { if (c.lv > skipLv) continue; skipLv = null }
    if (isGroup(ch, i)) {
      const idx = descLeaves(ch, i), dn = idx.filter(function (j) { return ch[j].done }).length, tot = idx.length;
      if (ui.onlyRemaining && dn === tot) continue;
      const st = dn === tot ? 'true' : dn === 0 ? 'false' : 'mixed', folded = ui.folded.has(b.id + ':' + i);
      out += '<li class="ch group" style="--lv:' + c.lv + '"><button type="button" class="chk" role="checkbox" aria-checked="' + st + '" data-act="toggle" data-i="' + i + '" aria-label="' + esc(c.t) + ' 전체 완료 표시">' + (st === 'true' ? CHECK : st === 'mixed' ? DASH : '') + '</button>' +
        '<div class="ch-main"><div class="ch-line"><span class="ch-title">' + esc(c.t) + '</span><span class="ch-meta">' + page + '<span class="count">' + dn + '/' + tot + '</span></span></div></div>' +
        '<div class="ch-opt"><button type="button" class="fold-btn" data-act="fold" data-i="' + i + '" aria-expanded="' + (!folded) + '" aria-label="' + esc(c.t) + (folded ? ' 펼치기' : ' 접기') + '">' + CHEVRON + '</button></div></li>';
      if (folded) skipLv = c.lv;
    } else {
      if (ui.onlyRemaining && c.done) continue;
      const key = b.id + ':' + i, open = ui.openMemo.has(key);
      // 빈 메모는 줄을 차지하지 않음: 쓰기/수정은 우측 ⋯ 메뉴, 내용이 있을 때만 미리보기 표시.
      out += '<li id="ch-' + i + '" class="ch leaf' + (c.done ? ' done' : '') + (i === nextLeaf ? ' next' : '') + '" style="--lv:' + c.lv + '"><button type="button" class="chk" role="checkbox" aria-checked="' + (c.done ? 'true' : 'false') + '" data-act="toggle" data-i="' + i + '" aria-label="' + esc(c.t) + ' 완료 표시">' + (c.done ? CHECK : '') + '</button>' +
        '<div class="ch-main"><div class="ch-line"><button type="button" class="ch-title ch-hit" data-act="toggle" data-i="' + i + '" tabindex="-1" aria-hidden="true">' + esc(c.t) + '</button>' +
        // 오른쪽 끝에는 쪽수를 두고, 읽고 나면 읽은 날로 바꿉니다(줄 높이가 변하지 않게). 읽은 챕터의 쪽수는 ⋯ 메뉴에 있습니다.
        (page || c.done ? '<span class="ch-meta">' + (c.done ? '<button type="button" class="ch-date" data-act="chdate-open" data-i="' + i + '" aria-label="' + esc(c.t) + ' 읽은 날 바꾸기, 지금 ' + esc(c.done) + '">' + esc(c.done.slice(5).replace('-', '.')) + '</button>' : page) + '</span>' : '') + '</div>' +
        (c.memo && !open ? '<div class="ch-memo">' + memoPreview(c.memo, i, 'chapter') + '</div>' : '') + '</div>' +
        '<div class="ch-opt"><details class="chapter-options" data-disclosure="chapter-' + esc(b.id) + '-' + i + '"><summary aria-label="' + esc(c.t) + ' 메모 및 추가 작업">' + DOTS + '</summary><div class="chapter-options-body">' + (c.done && page ? '<span class="opt-page">' + c.p + '쪽부터</span>' : '') +
          '<button type="button" class="opt-btn" data-act="memo" data-i="' + i + '">' + (open ? '메모 저장' : c.memo ? '메모 수정' : '메모 쓰기') + '</button>' +
          (c.done ? '<label class="opt-fld"><span>읽은 날</span><input type="date" data-act="chdate" data-i="' + i + '" value="' + esc(c.done) + '" max="' + todayStr() + '" aria-label="' + esc(c.t) + ' 완료일"></label>' : '') +
          (!c.done && nextLeaf >= 0 && i > nextLeaf ? '<button type="button" class="opt-btn" data-act="upto" data-i="' + i + '">여기까지 읽음</button>' : '') +
          '</div></details></div></li>';
      if (open) out += '<li class="memo-row" style="--lv:' + c.lv + '"><textarea maxlength="2000" data-act="memotext" data-i="' + i + '" aria-label="' + esc(c.t) + ' 메모" placeholder="이 챕터에서 남기고 싶은 말" rows="4">' + esc(c.memo) + '</textarea>' +
        '<div class="memo-foot"><span class="memo-meta"><span class="memo-count" data-memo-count>' + Array.from(c.memo || '').length + '/2000</span></span>' +
        '<span class="memo-btns"><button type="button" class="memo-del" data-act="memodel" data-i="' + i + '"' + (c.memo ? '' : ' hidden') + ' aria-label="' + esc(c.t) + ' 메모 삭제">삭제</button>' +
        '<button type="button" class="btn primary sm memo-done" data-act="memo" data-i="' + i + '">완료</button></span></div></li>';
    }
  }
  if (!out) out = '<li class="ch"><span></span><div class="ch-main muted">남은 챕터가 없습니다.</div></li>';
  return '<ul id="chapters-list" class="chapters">' + out + '</ul>';
}

function memoItems(list) {
  return list.map(function (x) {
    return '<li><div class="memo-h"><b>' + esc(x.t) + '</b>' + (x.done ? '<span class="mono">' + esc(fmt(x.done)) + '</span>' : '') + '</div>' + memoPreview(x.memo, x.i) + '</li>';
  }).join('');
}
// 접혀 있을 때는 목록을 만들지 않고(큰 책에서 입력이 느려지지 않도록) 펼칠 때 채웁니다.
function memosHtml(b, open) {
  const list = memosOf(b);
  if (!list.length) return '';
  // data-disclosure: 다시 그려도 펼침 상태를 유지합니다(펼친 채로 복원되면 toggle 에서 목록을 채움).
  return '<details class="panel memos" data-disclosure="memos-' + esc(b.id) + '"' + (open ? ' open' : ' data-lazy') + '><summary>챕터 메모 모아보기 <em>' + list.length + '</em></summary><ul>' + (open ? memoItems(list) : '') + '</ul></details>';
}
export function fillMemos(d, b) {
  if (!d.hasAttribute('data-lazy')) return;
  d.removeAttribute('data-lazy');
  d.querySelector('ul').innerHTML = memoItems(memosOf(b));
}

// 메모를 고친 뒤 모아보기 칸만 바꿉니다(전체를 다시 그리면 누르려던 버튼이 사라질 수 있음).
let memoTimer = null;
export function refreshMemos(b) {
  const box = document.getElementById('memos-box'); if (!box) return;
  const d = box.querySelector('details');
  if (!d || !d.open) { box.innerHTML = memosHtml(b, false); return; }
  // 펼쳐 둔 상태에서는 입력이 잠시 멈춘 뒤 한 번만 다시 그립니다.
  clearTimeout(memoTimer);
  memoTimer = setTimeout(function () {
    const cur = document.getElementById('memos-box'); if (cur !== box) return;
    const expanded = Array.from(box.querySelectorAll('.memo-preview[open]')).map(function (el) { return el.dataset.memoIndex; });
    const stillOpen = box.querySelector('details') && box.querySelector('details').open;
    box.innerHTML = memosHtml(b, !!stillOpen);
    box.querySelectorAll('.memo-preview').forEach(function (el) { el.open = expanded.includes(el.dataset.memoIndex); });
  }, 250);
}

// 책 상세 화면의 조각들. bookView 가 순서대로 이어 붙입니다.
function statsHtml(m) {
  const stats = [];
  stats.push(['읽은 기간', m.days ? m.days + '일' : '—', m.start ? '시작 ' + fmt(m.start) : '시작일 미정']);
  let pace = '—', paceSub = '챕터를 완료하면 계산돼요';
  if (m.rate) {
    pace = paceText(m.rate);
    paceSub = m.status === 'done' ? '시작일부터 종료일까지 평균' : '시작일부터 오늘까지 평균';
  }
  stats.push(['읽는 속도', pace, paceSub]);
  if (m.pagePct != null) stats.push(['분량 기준', Math.round(m.pagePct * 100) + '%', m.pagesRead + '/' + m.pagesTotal + '쪽']);
  if (m.status === 'done') stats.push(['종료일', fmt(m.endStr), '완독']);
  else stats.push(['예상 완독일', m.etaStr ? fmt(m.etaStr) : '—', m.etaIn != null ? '약 ' + m.etaIn + '일 후 · ' + paceText(m.rate) + ' 속도 기준' : '3챕터·3일 이상 기록하면 계산돼요']);
  stats.push(['마지막 기록', m.last ? ago(m.last) : '—', m.last ? fmt(m.last) : '아직 없음']);
  return '<dl class="stats">' + stats.map(function (s) { return '<div class="stat"><dt>' + s[0] + '</dt><dd>' + esc(s[1]) + '</dd><small>' + esc(s[2]) + '</small></div>' }).join('') + '</dl>';
}

function deleteControl(b) {
  return state.ui.confirmDel === b.id ?
    '<div class="confirm"><span>이 책을 삭제합니다. 이 기기의 휴지통에서 30일 동안 복구할 수 있습니다.</span><button type="button" class="btn danger sm" data-act="delyes">삭제</button><button type="button" class="btn sm" data-act="delno">취소</button></div>' :
    '<button type="button" class="btn danger sm" data-act="del">책 삭제</button>';
}

// 평점은 별 5개로 고릅니다. 고른 별을 다시 누르면 평점을 지웁니다.
function ratingStars(b) {
  const r = b.rating || 0;
  return '<div class="rating-field"><span class="rating-label" id="d-rating-label">평점</span><div id="d-rating" class="stars" role="radiogroup" aria-labelledby="d-rating-label">' +
    [1, 2, 3, 4, 5].map(function (n) {
      return '<button type="button" class="star' + (n <= r ? ' on' : '') + '" role="radio" aria-checked="' + (r === n) + '" data-act="rate" data-v="' + n + '" aria-label="5점 중 ' + n + '점' + (r === n ? ' (다시 누르면 지움)' : '') + '">★</button>';
    }).join('') + '</div><span class="rating-text">' + (r ? r + ' / 5' : '아직 없음') + '</span></div>';
}

// 접기 상태는 책별로 기기에만 보관합니다. 그룹이 없는 책은 제어 버튼을 표시하지 않습니다.
// 챕터가 많은 책은 처음 열 때 읽던 묶음만 펼치고, 읽다가 다음 묶음으로 넘어가면 그 묶음을 펼칩니다.
const FOLD_MIN = 20;
function autoFold(b, m) {
  const seen = state.ui.foldSeen, first = !seen.has(b.id), next = m.status === 'done' ? -1 : nextLeafIndex(b);
  if (m.L <= FOLD_MIN || (!first && seen.get(b.id) === next)) return;
  if (first) b.chapters.forEach(function (_, i) { if (isGroup(b.chapters, i)) state.ui.folded.add(b.id + ':' + i); });
  for (let g = next - 1, lv = next < 0 ? 0 : b.chapters[next].lv; g >= 0 && lv > 0; g--) {
    if (b.chapters[g].lv < lv) { lv = b.chapters[g].lv; state.ui.folded.delete(b.id + ':' + g); }
  }
  seen.set(b.id, next);
}
// 절반 넘게 접혀 있으면 단추 하나로 모두 펼치고, 아니면 모두 접습니다.
export function mostlyFolded(b) {
  const keys = b.chapters.map(function (_, i) { return isGroup(b.chapters, i) ? b.id + ':' + i : null; }).filter(Boolean);
  return keys.filter(function (k) { return state.ui.folded.has(k); }).length * 2 > keys.length;
}
function foldAllButton(b) {
  const hasGroup = b.chapters.some(function (_, i) { return isGroup(b.chapters, i); });
  const allFolded = mostlyFolded(b);
  return hasGroup ? '<button type="button" class="tgl fold-all" data-act="foldall" aria-controls="chapters-list" aria-expanded="' + (!allFolded) + '">' + (allFolded ? '전체 펼치기' : '전체 접기') + '</button>' : '';
}

function progressHtml(b, m) {
  const pct = Math.round(m.pct * 100);
  return '<section class="reading-progress" aria-label="진척 현황"><div class="prog"><span class="of">' + m.L + '챕터 중 ' + m.D + '챕터 읽음</span><b>' + pct + '%</b></div><div role="progressbar" aria-label="읽은 챕터" aria-valuemin="0" aria-valuemax="' + m.L + '" aria-valuenow="' + m.D + '" aria-valuetext="' + m.L + '개 중 ' + m.D + '개 완료, ' + pct + '%" class="bar"><i style="width:' + pct + '%"></i></div></section>';
}

function insightsHtml(b, m) {
  const quickDates = ['시작 ' + (m.start ? m.start.slice(5).replace('-', '.') : '미정')];
  if (m.last) quickDates.push('최근 ' + m.last.slice(5).replace('-', '.'));
  if (m.days) quickDates.push(m.days + '일');
  const goalIn2Weeks = dstr(dnum(todayStr()) + 14);
  const goalIn4Weeks = dstr(dnum(todayStr()) + 28);
  return '<details class="panel book-insights quick-insights" data-disclosure="insights-' + esc(b.id) + '"><summary><span class="insights-quick"><strong>통계·날짜</strong><span class="insights-quick-meta">' + esc(quickDates.join(' · ')) + '</span></span><span class="insights-toggle" aria-hidden="true"></span></summary><div class="insights-body">' + goalHtml(b, m) + statsHtml(m) +
    '<section class="insight-chart" aria-label="누적 그래프"><h3>누적 완료 챕터</h3>' + chartSvg(b, m) + '</section>' +
    '<section class="insight-dates" aria-label="날짜"><h3>날짜 설정</h3><div class="dates">' +
      '<label class="fld"><span>읽기 시작일</span><input type="date" id="d-start" data-act="start" value="' + esc(b.startDate || '') + '"></label>' +
      '<label class="fld"><span>종료일</span><input type="date" id="d-end" data-act="end" value="' + esc(b.endDate || '') + '"></label>' +
      '<div class="goal-date-field"><label class="fld"><span>목표 완독일</span><input type="date" id="d-goal" data-act="goal" value="' + esc(b.goalDate || '') + '"></label>' +
      '<div class="goal-presets" role="group" aria-label="목표 완독일 빠른 설정"><button type="button" data-act="goal-preset" data-weeks="2" aria-pressed="' + (b.goalDate === goalIn2Weeks) + '">2주 후</button><button type="button" data-act="goal-preset" data-weeks="4" aria-pressed="' + (b.goalDate === goalIn4Weeks) + '">4주 후</button></div></div></div>' +
    '<p class="hint">모든 챕터를 완료하면 종료일이 자동으로 채워집니다. 날짜는 직접 고칠 수 있습니다.</p></section></div></details>';
}

function headHtml(b, m) {
  return '<div class="head"><details class="book-menu" data-disclosure="menu-' + esc(b.id) + '"><summary aria-label="책 설정">' + DOTS + '</summary><div class="book-menu-items"><a href="#edit-' + esc(b.id) + '">정보·목차 수정</a>' + deleteControl(b) + '</div></details>' +
    coverHtml(b, 'lg') + '<div class="head-info"><h1>' + esc(b.title) + (b.example ? ' <span class="chip">예시</span>' : '') + '</h1>' + (b.author ? '<p class="by">' + esc(b.author) + '</p>' : '') + progressHtml(b, m) + '</div>' + nextButton(b, m) + '</div>';
}

// 다음 챕터 위에 실제로 보이는 줄 수(접힌 묶음 안은 세지 않음)
function rowsBefore(b, i, from) {
  let n = 0, skip = null;
  for (let j = from; j < i; j++) {
    if (skip !== null) { if (b.chapters[j].lv > skip) continue; skip = null; }
    n++;
    if (state.ui.folded.has(b.id + ':' + j) && isGroup(b.chapters, j)) skip = b.chapters[j].lv;
  }
  return n;
}
function chapterHeading(b, m) {
  // 다음 챕터가 목록 아래쪽에 있으면 그 자리로 바로 가는 단추를 둡니다.
  const i = nextLeafIndex(b), only = state.ui.onlyRemaining, cut = only ? 0 : readCut(b, m), far = !only && rowsBefore(b, i, state.ui.readFold.open ? 0 : cut) > 5;
  return '<div class="sec-h chapter-heading"><h2 class="sec">챕터</h2><div class="chapter-actions">' + (far ? '<button type="button" class="tgl" data-act="jump" data-id="' + esc(b.id) + '" data-i="' + i + '">읽던 곳으로</button>' : '') + '' + (m.status === 'done' && !only ? '' : '<button type="button" class="tgl" data-act="remaining" aria-pressed="' + only + '">' + (only ? '모두 보기' : '남은 것만') + '</button>') + foldAllButton(b) + '</div></div>';
}

function noteSection(b) {
  return '<div class="sec-h"><h2 class="sec">독서 메모</h2></div><div class="panel note-panel" style="margin-top:0">' + ratingStars(b) + noteEditor(b.note) + '</div>';
}

export function bookView(id) {
  const b = state.books.get(id);
  if (!b) return notFound();
  const m = calcMetrics(b);
  autoFold(b, m);
  return backHtml() + headHtml(b, m) + doneBanner(b, m) +
    chapterHeading(b, m) + chaptersHtml(b, m) + insightsHtml(b, m) + '<div id="memos-box">' + memosHtml(b, false) + '</div>' + noteSection(b);
}

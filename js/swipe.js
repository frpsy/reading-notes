// 옆으로 밀어 이동: 오늘·서재·기록은 옆 탭으로, 안쪽 화면은 오른쪽으로 밀면 뒤로 갑니다.
// 이동은 화면에 있는 탭과 뒤로 가기 링크를 누른 것과 같게 처리해 스크롤 위치와 기록이 그대로 이어집니다.
import { slideFrom, still } from "./motion.js?v=107";

const EDGE = 24;   // 화면 양 끝은 휴대폰의 뒤로 가기 동작에 맡깁니다.
const LOCK = 10;   // 이만큼 움직인 뒤에 가로인지 세로인지 정합니다.
const FAR = 72, FLICK = 28, SPEED = 0.45;
const BUSY = 'input, textarea, select, #splash, #toast';

function scrollsSideways(el) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}
// 입력하던 내용이 있으면 밀어서 나가지 않습니다.
function typed(view) {
  return view.dataset.screen === 'form' && Array.from(view.querySelectorAll('input, textarea')).some(function (el) { return el.value !== el.defaultValue; });
}
// 손가락이 오른쪽(1)이나 왼쪽(-1)으로 갈 때 누를 링크. 없으면 null
function linkFor(dir, view, tabbar) {
  if (!view.dataset.screen) return null;
  const back = view.querySelector('a.back');
  if (back) return dir > 0 && !typed(view) ? back : null;
  if (tabbar.hidden || tabbar.classList.contains('sub')) return null;
  const tabs = Array.from(tabbar.querySelectorAll('a')), now = tabs.findIndex(function (a) { return a.getAttribute('aria-current') === 'page'; });
  return now < 0 ? null : tabs[now - dir] || null;
}

export function initSwipe(view, tabbar) {
  const root = document.documentElement;
  let s = null, quietUntil = 0;
  function settle(dx) {
    view.style.translate = '';
    if (dx && !still()) view.animate({ translate: [dx + 'px 0', '0 0'] }, { duration: 260, easing: 'cubic-bezier(.22,.8,.24,1)' }).onfinish = function () { root.classList.remove('swiping'); };
    else root.classList.remove('swiping');
  }
  function cancel() { if (s && s.on) settle(s.shift); s = null; }

  document.addEventListener('touchstart', function (e) {
    quietUntil = 0; // 새로 누른 것은 바로 받습니다.
    if (s) { cancel(); return; } // 두 번째 손가락이 닿으면 확대 동작이므로 그만둡니다.
    const t = e.touches[0], el = e.target, sel = getSelection();
    if (e.touches.length > 1 || t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
    if ((window.visualViewport && visualViewport.scale > 1.01) || (sel && !sel.isCollapsed)) return;
    if (!el.closest || el.closest(BUSY) || document.getElementById('splash') || scrollsSideways(el)) return;
    s = { x: t.clientX, y: t.clientY, on: false, shift: 0, px: t.clientX, pt: e.timeStamp, v: 0 };
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (!s) return;
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.8) { s = null; return; } // 세로 스크롤(비스듬하면 세로로 봅니다)
      s.on = true; root.classList.add('swiping');
    }
    if (e.cancelable) e.preventDefault();
    if (e.timeStamp > s.pt) { s.v = (t.clientX - s.px) / (e.timeStamp - s.pt); s.px = t.clientX; s.pt = e.timeStamp; }
    // 갈 곳이 없는 쪽은 조금만 따라와 끝이라는 것을 알려 줍니다.
    s.shift = Math.round(linkFor(Math.sign(dx), view, tabbar) ? dx * 0.6 : dx * 0.12);
    if (!still()) view.style.translate = s.shift + 'px 0';
  }, { passive: false });

  document.addEventListener('touchend', function (e) {
    if (!s) return;
    if (!s.on) { s = null; return; }
    const dx = e.changedTouches[0].clientX - s.x, dir = Math.sign(dx), v = e.timeStamp - s.pt < 80 ? s.v * dir : 0;
    const link = (Math.abs(dx) > FAR && v > -0.2) || (Math.abs(dx) > FLICK && v > SPEED) ? linkFor(dir, view, tabbar) : null;
    quietUntil = performance.now() + 350;
    if (!link) { cancel(); return; }
    s = null;
    slideFrom(-dir);
    link.click();
  }, { passive: true });
  document.addEventListener('touchcancel', cancel, { passive: true });
  // 민 손가락을 뗄 때 아래 있던 챕터가 체크되지 않게 합니다.
  document.addEventListener('click', function (e) {
    if (e.isTrusted && performance.now() < quietUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}

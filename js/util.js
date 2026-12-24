// 여러 화면에서 쓰는 작은 도우미입니다.
import { escapeHtml, fmtDate, agoText } from "./core.js?v=107";

export function esc(s) { return escapeHtml(s); }
export function fmt(s) { return fmtDate(s); }
export function ago(s) { return agoText(s); }
// 표지 색: 제목마다 늘 같은 색을 고릅니다(색 값은 css 의 .cover.c0~c7).
export function tone(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) % 65521; return h % 8; }

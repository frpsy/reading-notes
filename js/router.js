// 주소(해시)를 화면 종류로 바꿉니다.
import { todayStr } from "./core.js?v=102";

export function currentRoute() {
  var h = location.hash.replace(/^#/, ""), m;
  if (h === "records") return { name: "records" };
  if (h === "settings") return { name: "settings" };
  if (h === "catalog") return { name: "form", id: null, from: "catalog" }; // 책 찾기는 책 추가 화면으로 합쳤습니다(옛 주소 유지)
  if (h === "activity") return { name: "activity" };
  if (h === "add") return { name: "form", id: null };
  if (h === "library") return { name: "library" };
  if (h === "log") return { name: "log" };
  if (h === "memos") return { name: "memos" };
  if (h === "resume") return { name: "resume" };
  if ((m = /^edit-(.+)$/.exec(h))) return { name: "form", id: m[1] };
  if ((m = /^book-(.+)$/.exec(h))) return { name: "book", id: m[1] };
  if (h === "year") return { name: "year", year: todayStr().slice(0, 4) };
  if ((m = /^year-(\d{4})$/.exec(h))) return { name: "year", year: m[1] };
  return { name: "today" };
}

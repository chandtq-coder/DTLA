// Tính hạn tiếp theo của một nghĩa vụ định kỳ (theo ngày lịch địa phương).
const DAY = 86400000;
export const parseISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

export function dueInfo(lastISO, days, now = new Date()) {
  if (!lastISO) return { status: "unset", label: "Chưa nhập" };
  const next = new Date(parseISO(lastISO).getTime() + days * DAY);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const left = Math.round((next - start) / DAY);
  if (left < 0) return { status: "over", left, next, label: `Quá hạn ${-left} ngày` };
  if (left <= Math.max(30, Math.round(days * 0.1))) return { status: "soon", left, next, label: `Còn ${left} ngày` };
  return { status: "ok", left, next, label: `Còn ${left} ngày` };
}

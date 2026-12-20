// Nội dung: mặc định đóng gói trong data.js, ghi đè bằng bản trên máy chủ (nếu có) và bản đã lưu trên thiết bị.
import * as D from "./data.js";
import { store } from "./util.js";

export const DEFAULTS = {
  meta: { updated: D.UPDATED, disclaimer: D.DISCLAIMER },
  roles: D.ROLES, laws: D.LAWS, permits: D.PERMITS, stages: D.STAGES,
  sops: D.SOPS, obligations: D.OBLIGATIONS, daily: D.DAILY,
};
export const KEYS = Object.keys(DEFAULTS);
const CACHE = "dtla:content";

// roles và stages là đối tượng mã → tên. jsonb trong Postgres không giữ thứ tự khóa,
// nên trên máy chủ chúng được lưu dạng danh sách [{ id, name }] để giữ thứ tự.
const ORDERED = ["roles", "stages"];
export const toWire = (k, v) => (ORDERED.includes(k) && v && !Array.isArray(v) ? Object.entries(v).map(([id, name]) => ({ id, name })) : v);
export const fromWire = (k, v) => (ORDERED.includes(k) && Array.isArray(v) ? Object.fromEntries(v.filter((x) => x && x.id).map((x) => [x.id, x.name])) : v);

// Chỉ nhận phần có đúng kiểu; phần hỏng giữ mặc định.
export function merge(remote) {
  const out = { ...DEFAULTS };
  for (const k of KEYS) {
    const v = fromWire(k, remote?.[k]);
    if (v == null) continue;
    if (Array.isArray(DEFAULTS[k]) ? Array.isArray(v) : typeof v === "object" && !Array.isArray(v)) out[k] = v;
  }
  return out;
}
export const cached = () => merge(store.get(CACHE, null));
export const remember = (remote) => store.set(CACHE, remote);

// Sinh supabase/seed.sql từ js/data.js: nạp nội dung mặc định vào bảng content.
// Chạy: node scripts/build-seed.mjs
import { writeFileSync } from "node:fs";
import * as D from "../js/data.js";
import { toWire } from "../js/content.js";

const content = {
  meta: { updated: D.UPDATED, disclaimer: D.DISCLAIMER },
  roles: D.ROLES, laws: D.LAWS, permits: D.PERMITS, stages: D.STAGES,
  sops: D.SOPS, obligations: D.OBLIGATIONS, daily: D.DAILY,
};
const q = (s) => "'" + s.replace(/'/g, "''") + "'";
const rows = Object.entries(content).map(([k, v]) => `  (${q(k)}, ${q(JSON.stringify(toWire(k, v)))}::jsonb)`).join(",\n");
writeFileSync(new URL("../supabase/seed.sql", import.meta.url),
`-- Nội dung mặc định (sinh tự động bởi scripts/build-seed.mjs, đừng sửa tay).
-- Chạy sau schema.sql. Không ghi đè nội dung đã sửa trên trang quản trị;
-- muốn nạp lại từ đầu: delete from public.content; rồi chạy lại tệp này.
insert into public.content (key, data) values
${rows}
on conflict (key) do nothing;
`);
console.log("seed.sql:", Object.keys(content).join(", "));

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { ROLES, LAWS, PERMITS, STAGES, SOPS, OBLIGATIONS, DAILY } from "../js/data.js";
import { dueInfo } from "../js/due.js";

const uniq = (arr) => new Set(arr).size === arr.length;

test("mã định danh không trùng", () => {
  for (const list of [PERMITS, SOPS, OBLIGATIONS, DAILY]) assert.ok(uniq(list.map((x) => x.id)));
  assert.ok(uniq(SOPS.map((s) => s.code)));
});

test("dữ liệu đủ trường và tham chiếu hợp lệ", () => {
  for (const p of PERMITS) { assert.ok(STAGES[p.stage], p.id); assert.ok(p.title && p.detail && p.law, p.id); }
  for (const s of SOPS) {
    assert.ok(s.steps.length >= 3 && s.records.length && s.laws.length, s.id);
    for (const r of s.owner) assert.ok(ROLES[r], `${s.id}: ${r}`);
    assert.match(s.id, /^[a-z0-9-]+$/);
  }
  for (const o of OBLIGATIONS) { assert.ok(ROLES[o.owner], o.id); assert.ok(o.days > 0 && ["luat", "noi-bo"].includes(o.basis), o.id); }
  assert.ok(LAWS.every((l) => l.group && l.ref && l.gist));
});

test("tính hạn", () => {
  const now = new Date(2026, 11, 20);
  assert.equal(dueInfo("", 365, now).status, "unset");
  assert.deepEqual([dueInfo("2025-01-01", 365, now).status, dueInfo("2025-01-01", 365, now).left], ["over", -353]);
  assert.equal(dueInfo("2026-12-10", 30, now).status, "soon");
  assert.equal(dueInfo("2026-12-10", 365, now).status, "ok");
  assert.equal(dueInfo("2025-12-20", 365, now).left, 0);
});

test("service worker lưu đủ tệp có thật", () => {
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const assets = JSON.parse(sw.match(/ASSETS = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"));
  for (const a of assets.filter((a) => a !== "./")) assert.ok(existsSync(new URL("../" + a, import.meta.url)), a);
  for (const f of ["js/app.js", "js/admin.js", "js/api.js", "js/config.js", "js/content.js", "js/util.js", "js/data.js", "js/due.js", "js/vendor/supabase.js", "admin.html", "styles.css"]) assert.ok(assets.includes("./" + f), f);
});

import { merge, toWire, fromWire, DEFAULTS, KEYS } from "../js/content.js";

test("nội dung: roles và stages giữ thứ tự qua máy chủ", () => {
  for (const k of ["roles", "stages"]) {
    const wire = toWire(k, DEFAULTS[k]);
    assert.ok(Array.isArray(wire));
    // jsonb sắp xếp lại khóa đối tượng, nhưng giữ nguyên thứ tự phần tử mảng
    assert.deepEqual(Object.keys(fromWire(k, JSON.parse(JSON.stringify(wire)))), Object.keys(DEFAULTS[k]));
  }
  assert.equal(toWire("sops", DEFAULTS.sops), DEFAULTS.sops);
});

test("nội dung: dữ liệu máy chủ sai kiểu bị bỏ qua", () => {
  const m = merge({ sops: { x: 1 }, roles: "x", laws: [{ group: "A", ref: "B", gist: "C" }], meta: [] });
  assert.equal(m.sops, DEFAULTS.sops);
  assert.equal(m.roles, DEFAULTS.roles);
  assert.equal(m.meta, DEFAULTS.meta);
  assert.equal(m.laws.length, 1);
  assert.deepEqual(Object.keys(merge(null)), KEYS);
});

test("seed.sql khớp data.js", () => {
  const seed = readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8");
  for (const k of KEYS) assert.ok(seed.includes(`('${k}', '`), k);
  for (const s of DEFAULTS.sops) assert.ok(seed.includes(`"id":"${s.id}"`), s.id);
});

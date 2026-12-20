// Trang quản trị: tổng quan nhà máy, nhân viên, nhật ký, sửa nội dung.
import { dueInfo } from "./due.js";
import { $, esc, todayISO, addDaysISO, fmtDate, fmtTime, toast } from "./util.js";
import { cached, merge, remember, KEYS, toWire } from "./content.js";
import * as api from "./api.js";

let C = cached();
let user = null, profile = null, myF = [];
const isSuper = () => Boolean(profile?.is_super_admin);
const adminOf = (fid) => isSuper() || myF.some((f) => f.id === fid && f.role === "admin");
const app = $("#app");
const roleName = (k) => C.roles[k] || k || "";
const roleOptions = (sel) => `<option value="">(không)</option>` + Object.entries(C.roles).map(([k, v]) => `<option value="${esc(k)}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const busy = (on) => app.setAttribute("aria-busy", on ? "true" : "false");

// ---------------------------------------------------------------- Tổng quan
async function viewOverview() {
  const rows = await api.overview(todayISO());
  const tot = rows.reduce((s, r) => ({ over: s.over + r.obligations_over, soon: s.soon + r.obligations_soon }), { over: 0, soon: 0 });
  return `
    <div class="head-row"><h2 class="page">Tổng quan ${rows.length} nhà máy</h2>${isSuper() ? `<a class="btn" href="#nha-may-moi">Thêm nhà máy</a>` : ""}</div>
    <p class="muted">Hôm nay ${fmtDate(new Date())}. ${tot.over ? `<b class="bad">${tot.over} nghĩa vụ quá hạn</b>` : "Không có nghĩa vụ quá hạn"}${tot.soon ? `, ${tot.soon} sắp đến hạn` : ""}.</p>
    ${rows.length ? `<div class="grid">${rows.map((r) => `
      <a class="card fcard ${r.obligations_over ? "alert" : ""}" href="#nha-may/${esc(r.factory_id)}">
        <h3>${esc(r.name)}</h3>
        ${r.address ? `<p class="muted small">${esc(r.address)}</p>` : ""}
        ${meter("Hồ sơ pháp lý", r.permits_done, r.permits_total)}
        ${meter("Kiểm tra hôm nay", r.daily_done, r.daily_total)}
        <p class="kv"><span>Nghĩa vụ</span><span>${r.obligations_over ? `<b class="bad">${r.obligations_over} quá hạn</b>` : "0 quá hạn"} · ${r.obligations_soon} sắp đến · ${r.obligations_unset} chưa nhập</span></p>
        <p class="kv"><span>Thành viên</span><span>${r.members}</span></p>
        <p class="kv"><span>Cập nhật gần nhất</span><span>${r.last_activity ? fmtTime(r.last_activity) : "chưa có"}</span></p>
      </a>`).join("")}</div>` : `<p class="card">${isSuper() ? 'Chưa có nhà máy. Bấm "Thêm nhà máy" để bắt đầu.' : "Bạn chưa quản trị nhà máy nào."}</p>`}`;
}
const meter = (label, a, b) => `<div class="meter"><p class="kv"><span>${label}</span><span><b>${a}/${b}</b> · ${pct(a, b)}%</span></p><i class="bar"><i style="width:${pct(a, b)}%"></i></i></div>`;

// ---------------------------------------------------------------- Một nhà máy
let fTab = "tinh-trang";
async function viewFactory(fid) {
  const ov = (await api.overview(todayISO())).find((r) => r.factory_id === fid);
  if (!ov) return `<p class="card">Không tìm thấy nhà máy hoặc bạn không có quyền.</p>`;
  const canAdmin = adminOf(fid);
  const tabs = [["tinh-trang", "Tình trạng"], ["hang-ngay", "Kiểm tra hằng ngày"], ["nhan-vien", "Nhân viên"], ["nhat-ky", "Nhật ký"], ...(isSuper() ? [["thiet-lap", "Thiết lập"]] : [])];
  if (!tabs.some(([k]) => k === fTab)) fTab = "tinh-trang";
  let body = "";
  if (fTab === "tinh-trang") body = await factoryStatus(fid);
  else if (fTab === "hang-ngay") body = await factoryDaily(fid);
  else if (fTab === "nhan-vien") body = await factoryMembers(fid, canAdmin);
  else if (fTab === "nhat-ky") body = await factoryLog(fid);
  else body = factorySettings(ov);
  return `<a class="back" href="#tong-quan">← Tổng quan</a>
    <h2 class="page">${esc(ov.name)}</h2>
    <nav class="seg" aria-label="Mục">${tabs.map(([k, v]) => `<button type="button" data-ftab="${k}" aria-pressed="${k === fTab}">${v}</button>`).join("")}</nav>
    <div id="fbody">${body}</div>`;
}

async function factoryStatus(fid) {
  const st = await api.factoryState(fid, todayISO());
  const obl = C.obligations.map((o) => {
    const days = Number(st.cycle[o.id]) || o.days;
    return { ...o, days, last: st.last[o.id], ...dueInfo(st.last[o.id], days) };
  });
  const order = { over: 0, soon: 1, unset: 2, ok: 3 };
  obl.sort((a, b) => order[a.status] - order[b.status] || (a.left ?? 0) - (b.left ?? 0));
  const missing = C.permits.filter((p) => !st.permits[p.id]);
  return `
    <section class="card"><div class="head-row"><h3>Nghĩa vụ định kỳ</h3><button class="btn small ghost" data-csv="${esc(fid)}">Xuất CSV</button></div>
      <div class="scroll"><table><thead><tr><th>Nghĩa vụ</th><th>Phụ trách</th><th>Lần gần nhất</th><th>Hạn</th><th>Tình trạng</th></tr></thead><tbody>
      ${obl.map((o) => `<tr><td>${esc(o.title)}</td><td>${esc(roleName(o.owner))}</td><td>${o.last ? fmtDate(new Date(o.last + "T00:00")) : "—"}</td><td>${o.next ? fmtDate(o.next) : "—"}</td><td><span class="pill ${o.status}">${esc(o.label)}</span></td></tr>`).join("")}
      </tbody></table></div></section>
    <section class="card"><h3>Hồ sơ pháp lý còn thiếu (${missing.length}/${C.permits.length})</h3>
      ${missing.length ? `<ul>${missing.map((p) => `<li>${esc(p.title)} <span class="muted small">· ${esc(C.stages[p.stage] || "")}</span></li>`).join("")}</ul>` : "<p>Đã đủ.</p>"}</section>`;
}

async function factoryDaily(fid) {
  const N = 14, today = todayISO();
  const days = Array.from({ length: N }, (_, i) => addDaysISO(today, i - N + 1));
  const st = await api.factoryState(fid, days[0]);
  const cell = (d, id) => (st.daily[d]?.[id] ? `<td class="y" title="Đã kiểm tra">✓</td>` : `<td class="n" title="Chưa">·</td>`);
  const short = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
  return `<section class="card"><h3>14 ngày gần nhất</h3>
    <div class="scroll"><table class="heat"><thead><tr><th>Mục kiểm tra</th>${days.map((d) => `<th>${short(d)}</th>`).join("")}</tr></thead><tbody>
    ${C.daily.map((x) => `<tr><td>${esc(x.area)}: ${esc(x.t)}</td>${days.map((d) => cell(d, x.id)).join("")}</tr>`).join("")}
    <tr class="sum"><td>Tỷ lệ hoàn thành</td>${days.map((d) => `<td>${pct(C.daily.filter((x) => st.daily[d]?.[x.id]).length, C.daily.length)}%</td>`).join("")}</tr>
    </tbody></table></div></section>`;
}

async function factoryMembers(fid, canAdmin) {
  const [ms, inv] = await Promise.all([api.members(fid), canAdmin ? api.invites(fid) : []]);
  const roleSel = (id, v) => `<select data-mrole="${esc(id)}" ${canAdmin ? "" : "disabled"}><option value="staff" ${v === "staff" ? "selected" : ""}>Nhân viên</option><option value="admin" ${v === "admin" ? "selected" : ""}>Quản trị</option></select>`;
  return `<section class="card"><h3>Thành viên (${ms.length})</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>Email</th><th>Quyền</th><th>Chức danh</th><th></th></tr></thead><tbody>
    ${ms.map((m) => `<tr><td>${esc(m.email)}${m.full_name ? `<br><span class="muted small">${esc(m.full_name)}</span>` : ""}</td>
      <td>${roleSel(m.user_id, m.role)}</td>
      <td><select data-mjob="${esc(m.user_id)}" ${canAdmin ? "" : "disabled"}>${roleOptions(m.job_role)}</select></td>
      <td>${canAdmin && m.user_id !== user.id ? `<button class="btn small ghost danger" data-mdel="${esc(m.user_id)}" data-email="${esc(m.email)}">Gỡ</button>` : ""}</td></tr>`).join("")}
    </tbody></table></div></section>
    ${canAdmin ? `<section class="card"><h3>Mời nhân viên</h3>
      <form class="form" id="f-invite">
        <label>Email <input type="email" id="iv-email" required autocomplete="off"></label>
        <label>Quyền <select id="iv-role"><option value="staff">Nhân viên</option><option value="admin">Quản trị</option></select></label>
        <label>Chức danh <select id="iv-job">${roleOptions("")}</select></label>
        <button class="btn">Mời</button>
      </form>
      <p class="muted small">Người được mời mở ứng dụng, vào Tài khoản, tạo tài khoản bằng đúng email này và xác nhận email. Nếu email đã có tài khoản, họ được thêm ngay.</p>
      ${inv.length ? `<h4>Đang chờ (${inv.length})</h4><ul class="plain">${inv.map((i) => `<li><span>${esc(i.email)} <span class="muted small">· ${i.role === "admin" ? "Quản trị" : "Nhân viên"}${i.job_role ? " · " + esc(roleName(i.job_role)) : ""}</span></span><button class="btn small ghost" data-iv-del="${esc(i.email)}">Hủy</button></li>`).join("")}</ul>` : ""}
    </section>` : ""}`;
}

async function factoryLog(fid) {
  if (!adminOf(fid)) return `<p class="card">Chỉ quản trị viên xem được nhật ký.</p>`;
  const [rows, ms] = await Promise.all([api.activity(fid, 200), api.members(fid)]);
  const who = Object.fromEntries(ms.map((m) => [m.user_id, m.full_name || m.email]));
  const name = (kind, id) => {
    const list = kind === "permit_status" ? C.permits : kind === "obligation_status" ? C.obligations : C.daily;
    const x = list.find((i) => i.id === id);
    return x ? x.title || x.t : id;
  };
  const what = (r) => {
    const d = r.detail || {};
    if (r.kind === "permit_status") return d.done ? "Đánh dấu đã có hồ sơ" : "Bỏ đánh dấu hồ sơ";
    if (r.kind === "obligation_status") return `Cập nhật lịch: lần gần nhất ${d.last_date ? fmtDate(new Date(d.last_date + "T00:00")) : "(xóa)"}${d.cycle_days ? `, chu kỳ ${d.cycle_days} ngày` : ""}`;
    return `${d.checked ? "Đã kiểm tra" : "Bỏ kiểm tra"} ngày ${d.day ? fmtDate(new Date(d.day + "T00:00")) : ""}`;
  };
  return `<section class="card"><h3>200 thay đổi gần nhất</h3>
    ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Thời gian</th><th>Người</th><th>Thao tác</th><th>Mục</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${fmtTime(r.at)}</td><td>${esc(who[r.user_id] || "(đã rời)")}</td><td>${esc(what(r))}</td><td>${esc(name(r.kind, r.item_id))}</td></tr>`).join("")}
    </tbody></table></div>` : "<p>Chưa có thay đổi.</p>"}</section>`;
}

function factorySettings(ov) {
  return `<section class="card"><h3>Thông tin nhà máy</h3>
    <form class="form" id="f-factory" data-fid="${esc(ov.factory_id)}">
      <label>Tên <input id="fc-name" value="${esc(ov.name)}" required maxlength="200"></label>
      <label>Địa chỉ <input id="fc-addr" value="${esc(ov.address || "")}" maxlength="500"></label>
      <button class="btn">Lưu</button>
    </form></section>
    <section class="card danger-zone"><h3>Xóa nhà máy</h3>
      <p>Xóa vĩnh viễn nhà máy cùng toàn bộ thành viên, hồ sơ, lịch, kiểm tra và nhật ký. Không hoàn tác được.</p>
      <label>Gõ đúng tên nhà máy để xác nhận <input id="fc-confirm" autocomplete="off"></label>
      <button class="btn danger" data-fdel="${esc(ov.factory_id)}" data-name="${esc(ov.name)}">Xóa nhà máy</button>
    </section>`;
}

function viewNewFactory() {
  if (!isSuper()) return `<p class="card">Chỉ quản trị hệ thống tạo được nhà máy.</p>`;
  return `<a class="back" href="#tong-quan">← Tổng quan</a><h2 class="page">Thêm nhà máy</h2>
    <form class="card form" id="f-newfactory">
      <label>Tên nhà máy <input id="nf-name" required maxlength="200"></label>
      <label>Địa chỉ <input id="nf-addr" maxlength="500"></label>
      <label>Email quản trị nhà máy (tùy chọn) <input type="email" id="nf-admin" autocomplete="off"></label>
      <button class="btn">Tạo</button>
    </form>`;
}

// ---------------------------------------------------------------- Nội dung
const FORMS = {
  laws: { title: "Văn bản pháp luật", label: (x) => x.ref, fields: [["group", "Nhóm"], ["ref", "Văn bản"], ["gist", "Nội dung chính", "area"]] },
  permits: { title: "Hồ sơ pháp lý", label: (x) => x.title, id: true, fields: [["stage", "Giai đoạn", "stage"], ["title", "Tên hồ sơ"], ["detail", "Chi tiết", "area"], ["law", "Căn cứ"]] },
  sops: { title: "Quy trình", label: (x) => `${x.code} ${x.title}`, id: true, fields: [["code", "Mã"], ["title", "Tên quy trình"], ["goal", "Mục đích", "area"], ["owner", "Chịu trách nhiệm", "roles"], ["laws", "Căn cứ (mỗi dòng một văn bản)", "lines"], ["steps", "Các bước (mỗi dòng một bước; bắt đầu bằng ! nếu là điểm kiểm soát bắt buộc)", "steps"], ["records", "Hồ sơ phải lưu (mỗi dòng một loại)", "lines"]] },
  obligations: { title: "Nghĩa vụ định kỳ", label: (x) => x.title, id: true, fields: [["title", "Tên nghĩa vụ"], ["days", "Chu kỳ mặc định (ngày)", "num"], ["basis", "Cơ sở", "basis"], ["owner", "Phụ trách", "role"], ["note", "Ghi chú", "area"]] },
  daily: { title: "Kiểm tra hằng ngày", label: (x) => `${x.area}: ${x.t}`, id: true, fields: [["area", "Khu vực / thời điểm"], ["t", "Nội dung kiểm tra"]] },
};
const OBJ = { meta: "Thông tin chung (JSON)", roles: "Chức danh (JSON: mã → tên)", stages: "Giai đoạn hồ sơ (JSON: mã → tên)" };
let editKey = "sops", editIdx = null, draft = null;

function viewContent() {
  if (!isSuper()) return `<p class="card">Chỉ quản trị hệ thống sửa được nội dung.</p>`;
  const keys = [...Object.keys(FORMS), ...Object.keys(OBJ)];
  const tabs = `<nav class="seg wrap-seg" aria-label="Loại nội dung">${keys.map((k) => `<button type="button" data-ckey="${k}" aria-pressed="${k === editKey}">${esc(FORMS[k]?.title || OBJ[k].split(" (")[0])}</button>`).join("")}</nav>`;
  const head = `<h2 class="page">Nội dung</h2><p class="muted">Thay đổi có hiệu lực ngay cho mọi người dùng ứng dụng, kể cả khách chưa đăng nhập.</p>${tabs}`;
  if (OBJ[editKey]) {
    return head + `<section class="card"><h3>${esc(OBJ[editKey])}</h3>
      <textarea id="json" class="code" rows="16" spellcheck="false">${esc(JSON.stringify(C[editKey], null, 2))}</textarea>
      <div class="row"><button class="btn" data-savejson="${editKey}">Lưu</button></div></section>`;
  }
  const F = FORMS[editKey], list = C[editKey];
  if (editIdx !== null) return head + editForm(F, editIdx === -1 ? blank(editKey) : list[editIdx], editIdx === -1);
  return head + `<section class="card"><div class="head-row"><h3>${esc(F.title)} (${list.length})</h3><button class="btn small" data-cadd>Thêm</button></div>
    <ol class="items">${list.map((x, i) => `<li><span>${esc(F.label(x))}</span><span class="row nowrap">
      <button class="icon" data-cmove="${i}" data-dir="-1" aria-label="Lên" ${i ? "" : "disabled"}>↑</button>
      <button class="icon" data-cmove="${i}" data-dir="1" aria-label="Xuống" ${i < list.length - 1 ? "" : "disabled"}>↓</button>
      <button class="btn small ghost" data-cedit="${i}">Sửa</button>
      <button class="btn small ghost danger" data-cdel="${i}">Xóa</button></span></li>`).join("")}</ol></section>
    <section class="card"><h3>Khôi phục</h3><p class="muted">Đưa mục này về nội dung mặc định đóng gói trong ứng dụng.</p><button class="btn ghost danger" data-creset="${editKey}">Khôi phục mặc định</button></section>`;
}
function blank(k) {
  return { laws: { group: "", ref: "", gist: "" }, permits: { id: "", stage: Object.keys(C.stages)[0], title: "", detail: "", law: "" },
    sops: { id: "", code: "", title: "", goal: "", owner: [], laws: [], steps: [], records: [] },
    obligations: { id: "", title: "", days: 365, basis: "luat", owner: Object.keys(C.roles)[0], note: "" }, daily: { id: "", area: "", t: "" } }[k];
}
function editForm(F, x, isNew) {
  const field = ([k, label, type]) => {
    const v = x[k], id = `fld-${k}`;
    if (type === "area") return `<label>${label}<textarea id="${id}" rows="3">${esc(v)}</textarea></label>`;
    if (type === "lines") return `<label>${label}<textarea id="${id}" rows="4">${esc((v || []).join("\n"))}</textarea></label>`;
    if (type === "steps") return `<label>${label}<textarea id="${id}" rows="9">${esc((v || []).map((s) => (s.c ? "! " : "") + s.t).join("\n"))}</textarea></label>`;
    if (type === "num") return `<label>${label}<input type="number" id="${id}" min="1" max="3650" value="${esc(v)}" required></label>`;
    if (type === "basis") return `<label>${label}<select id="${id}"><option value="luat" ${v === "luat" ? "selected" : ""}>Pháp luật</option><option value="noi-bo" ${v === "noi-bo" ? "selected" : ""}>Nội bộ</option></select></label>`;
    if (type === "stage") return `<label>${label}<select id="${id}">${Object.entries(C.stages).map(([a, b]) => `<option value="${esc(a)}" ${a === v ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>`;
    if (type === "role") return `<label>${label}<select id="${id}">${Object.entries(C.roles).map(([a, b]) => `<option value="${esc(a)}" ${a === v ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>`;
    if (type === "roles") return `<fieldset><legend>${label}</legend><div class="chips">${Object.entries(C.roles).map(([a, b]) => `<label class="chip"><input type="checkbox" name="fld-owner" value="${esc(a)}" ${(v || []).includes(a) ? "checked" : ""}> ${esc(b)}</label>`).join("")}</div></fieldset>`;
    return `<label>${label}<input id="${id}" value="${esc(v)}" required></label>`;
  };
  return `<form class="card form" id="f-content">
    <h3>${isNew ? "Thêm" : "Sửa"}: ${esc(F.title)}</h3>
    ${F.id ? `<label>Mã (chữ thường, số, gạch ngang)<input id="fld-id" value="${esc(x.id)}" pattern="[a-z0-9\\-]+" required ${isNew ? "" : "readonly"}></label>
      ${isNew ? "" : `<p class="muted small">Mã không đổi được vì dữ liệu nhà máy đã ghi theo mã này.</p>`}` : ""}
    ${F.fields.map(field).join("")}
    <div class="row"><button class="btn">Lưu</button><button type="button" class="btn ghost" data-ccancel>Hủy</button></div>
  </form>`;
}
function readForm(k) {
  const F = FORMS[k], v = (id) => $(`#fld-${id}`)?.value ?? "";
  const x = {};
  if (F.id) x.id = v("id").trim();
  for (const [f, , type] of F.fields) {
    if (type === "lines") x[f] = v(f).split("\n").map((s) => s.trim()).filter(Boolean);
    else if (type === "steps") x[f] = v(f).split("\n").map((s) => s.trim()).filter(Boolean).map((s) => (s.startsWith("!") ? { t: s.slice(1).trim(), c: true } : { t: s }));
    else if (type === "num") x[f] = Math.round(Number(v(f)));
    else if (type === "roles") x[f] = [...document.querySelectorAll('input[name="fld-owner"]:checked')].map((i) => i.value);
    else x[f] = v(f).trim();
  }
  return x;
}
async function saveKey(k, data) {
  await api.saveContent(k, toWire(k, data));
  C = { ...C, [k]: data };
  remember(Object.fromEntries(KEYS.map((key) => [key, toWire(key, C[key])])));
  toast("Đã lưu nội dung");
}

// ---------------------------------------------------------------- Đăng nhập, khung trang
function viewLogin() {
  return `<h2 class="page">Đăng nhập quản trị</h2>
    <form class="card form narrow" id="f-login">
      <label>Email <input type="email" id="em" autocomplete="email" required></label>
      <label>Mật khẩu <input type="password" id="pw" autocomplete="current-password" required></label>
      <button class="btn">Đăng nhập</button>
      <p class="muted small">Chưa có tài khoản? Tạo trong ứng dụng ở mục <a href="./#tai-khoan">Tài khoản</a>.</p>
    </form>`;
}
function viewSetup() {
  return `<h2 class="page">Chưa kết nối máy chủ</h2><section class="card"><p>Điền <code>SUPABASE_URL</code> và <code>SUPABASE_ANON_KEY</code> trong <code>js/config.js</code>, rồi chạy <code>supabase/schema.sql</code> và <code>supabase/seed.sql</code> trong Supabase. Xem hướng dẫn trong README.</p></section>`;
}

function topnav(r) {
  const items = [["tong-quan", "Tổng quan"], ...(isSuper() ? [["noi-dung", "Nội dung"]] : [])];
  $("#adminnav").innerHTML = user ? `${items.map(([k, v]) => `<a href="#${k}" class="${r === k || (k === "tong-quan" && /nha-may/.test(r)) ? "on" : ""}">${v}</a>`).join("")}
    <span class="spacer"></span><span class="who">${esc(user.email)}</span><button class="btn small ghost" id="logout">Đăng xuất</button>` : "";
}

let seq = 0;
async function render() {
  const my = ++seq;
  const [r, arg] = location.hash.slice(1).split("/");
  topnav(r || "tong-quan");
  let html;
  busy(true);
  try {
    if (!api.configured) html = viewSetup();
    else if (!user) html = viewLogin();
    else if (!isSuper() && !myF.some((f) => f.role === "admin")) html = `<p class="card">Tài khoản ${esc(user.email)} không có quyền quản trị. <a href="./">Về ứng dụng</a></p>`;
    else if (r === "nha-may" && arg) html = await viewFactory(decodeURIComponent(arg));
    else if (r === "nha-may-moi") html = viewNewFactory();
    else if (r === "noi-dung") html = viewContent();
    else html = await viewOverview();
  } catch (e) { html = `<p class="card bad">Lỗi: ${esc(e.message)}</p>`; }
  busy(false);
  if (my !== seq) return;
  app.innerHTML = html;
  document.title = ($("h2", app)?.textContent || "Quản trị") + " · Quản trị nhà máy phân bón";
}

// ---------------------------------------------------------------- Sự kiện
const route = () => location.hash.slice(1).split("/");
app.addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  try {
    if (d.ftab) { fTab = d.ftab; render(); }
    else if (d.ckey) { editKey = d.ckey; editIdx = null; render(); }
    else if ("cadd" in d) { editIdx = -1; render(); }
    else if (d.cedit) { editIdx = Number(d.cedit); render(); }
    else if ("ccancel" in d) { editIdx = null; render(); }
    else if (d.cmove) {
      const i = Number(d.cmove), j = i + Number(d.dir), list = [...C[editKey]];
      [list[i], list[j]] = [list[j], list[i]];
      await saveKey(editKey, list); render();
    } else if (d.cdel) {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Xóa thật?"; return; }
      const list = C[editKey].filter((_, i) => i !== Number(d.cdel));
      await saveKey(editKey, list); render();
    } else if (d.creset) {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa để khôi phục"; return; }
      const def = merge({})[d.creset];
      await saveKey(d.creset, def); render();
    } else if (d.savejson) {
      let v;
      try { v = JSON.parse($("#json").value); } catch { throw new Error("JSON không hợp lệ."); }
      if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("Cần một đối tượng JSON { }.");
      await saveKey(d.savejson, v); render();
    } else if (d.mdel) {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Gỡ thật?"; return; }
      await api.removeMember(route()[1], d.mdel); toast(`Đã gỡ ${d.email}`); render();
    } else if (d.ivDel) {
      await api.cancelInvite(route()[1], d.ivDel); toast("Đã hủy lời mời"); render();
    } else if (d.csv) {
      await exportCsv(d.csv);
    } else if (d.fdel) {
      if ($("#fc-confirm").value.trim() !== d.name) throw new Error("Tên xác nhận không khớp.");
      await api.deleteFactory(d.fdel); toast("Đã xóa nhà máy"); await loadMe(); location.hash = "tong-quan";
    }
  } catch (err) { toast(err.message); }
});

app.addEventListener("change", async (e) => {
  const t = e.target, fid = route()[1];
  try {
    if (t.dataset.mrole) { await api.updateMember(fid, t.dataset.mrole, { role: t.value }); toast("Đã đổi quyền"); }
    else if (t.dataset.mjob) { await api.updateMember(fid, t.dataset.mjob, { job_role: t.value || null }); toast("Đã đổi chức danh"); }
  } catch (err) { toast(err.message); render(); }
});

app.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, btn = e.submitter;
  if (btn) btn.disabled = true;
  try {
    if (f.id === "f-login") { await api.signIn($("#em").value.trim(), $("#pw").value); }
    else if (f.id === "f-invite") {
      await api.invite(route()[1], $("#iv-email").value, $("#iv-role").value, $("#iv-job").value);
      toast("Đã gửi lời mời"); render();
    } else if (f.id === "f-newfactory") {
      const nf = await api.createFactory($("#nf-name").value.trim(), $("#nf-addr").value.trim() || null);
      const em = $("#nf-admin").value.trim();
      if (em) await api.invite(nf.id, em, "admin", "GD");
      await loadMe(); toast("Đã tạo nhà máy"); location.hash = `nha-may/${nf.id}`;
    } else if (f.id === "f-factory") {
      await api.updateFactory(f.dataset.fid, { name: $("#fc-name").value.trim(), address: $("#fc-addr").value.trim() || null });
      await loadMe(); toast("Đã lưu"); render();
    } else if (f.id === "f-content") {
      const x = readForm(editKey), list = [...C[editKey]];
      if (FORMS[editKey].id) {
        if (!/^[a-z0-9-]+$/.test(x.id)) throw new Error("Mã chỉ gồm chữ thường không dấu, số, gạch ngang.");
        if (list.some((y, i) => y.id === x.id && i !== editIdx)) throw new Error("Mã đã tồn tại.");
      }
      if (editKey === "sops" && !x.steps.length) throw new Error("Quy trình cần ít nhất một bước.");
      if (editIdx === -1) list.push(x); else list[editIdx] = { ...list[editIdx], ...x };
      await saveKey(editKey, list); editIdx = null; render();
    }
  } catch (err) { toast(err.message); }
  finally { if (btn) btn.disabled = false; }
});

document.addEventListener("click", async (e) => {
  if (e.target.id === "logout") { try { await api.signOut(); } catch (err) { toast(err.message); } }
});

async function exportCsv(fid) {
  const st = await api.factoryState(fid, todayISO());
  const name = (await api.overview(todayISO())).find((r) => r.factory_id === fid)?.name || "nha-may";
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const lines = [["Nghĩa vụ", "Phụ trách", "Cơ sở", "Chu kỳ (ngày)", "Lần gần nhất", "Hạn tiếp theo", "Tình trạng"].map(q).join(",")];
  for (const o of C.obligations) {
    const days = Number(st.cycle[o.id]) || o.days, i = dueInfo(st.last[o.id], days);
    lines.push([o.title, roleName(o.owner), o.basis === "luat" ? "Pháp luật" : "Nội bộ", days, st.last[o.id] || "", i.next ? todayISO(i.next) : "", i.label].map(q).join(","));
  }
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `nghia-vu-${name}-${todayISO()}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- Khởi động
async function loadMe() {
  profile = await api.myProfile(user.id);
  myF = await api.myFactories(user.id, profile?.is_super_admin);
}
async function signedIn(u) {
  user = u;
  if (u) { try { await loadMe(); } catch (e) { toast(e.message); } }
  else { profile = null; myF = []; }
  render();
}
addEventListener("hashchange", () => { editIdx = null; render(); });

(async () => {
  render();
  if (!api.configured) return;
  try { const remote = await api.loadContent(); if (Object.keys(remote).length) { remember(remote); C = merge(remote); } } catch { /* dùng bản đã lưu */ }
  api.onAuth((ev, u) => {
    if (ev === "INITIAL_SESSION" || ((ev === "SIGNED_IN" || ev === "SIGNED_OUT") && (u?.id || null) !== (user?.id || null))) setTimeout(() => signedIn(u), 0);
  });
})();

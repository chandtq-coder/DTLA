import { dueInfo, parseISO } from "./due.js";
import { $, esc, todayISO, addDaysISO, fmtDate as fmt, store, toast } from "./util.js";
import { cached, merge, remember } from "./content.js";
import * as api from "./api.js";

// ---------- Nội dung ----------
let C = cached();

// ---------- Phạm vi dữ liệu: cá nhân (trên thiết bị) hoặc một nhà máy (đồng bộ máy chủ) ----------
const EMPTY = () => ({ permits: {}, last: {}, cycle: {}, daily: {} });
let user = null, profile = null, factories = [], fid = null;
let state = { ...EMPTY(), ...store.get("dtla:v1", {}) };
let syncNote = "";

const stateKey = () => (fid ? `dtla:f:${fid}` : "dtla:v1");
const save = () => store.set(stateKey(), state);
const factory = () => factories.find((f) => f.id === fid);

// Hàng đợi ghi khi mất mạng
const QKEY = "dtla:queue";
async function push(kind, row) {
  if (!fid) return;
  const q = store.get(QKEY, []);
  q.push({ kind, row: { factory_id: fid, ...row } });
  store.set(QKEY, q);
  await flush();
}
async function flush() {
  let q = store.get(QKEY, []);
  while (q.length) {
    try { await api.upsertStatus(q[0].kind, q[0].row); }
    catch (e) {
      if (/kết nối|fetch|network/i.test(e.message)) { syncNote = `${q.length} thay đổi chờ gửi khi có mạng`; renderSync(); return; }
      toast(e.message); // lỗi quyền: bỏ thay đổi đó
    }
    q = q.slice(1); store.set(QKEY, q);
  }
  syncNote = ""; renderSync();
}
addEventListener("online", flush);

async function pullFactory() {
  if (!fid) return;
  try {
    const st = await api.factoryState(fid, addDaysISO(todayISO(), -60));
    // Thay đổi còn trong hàng đợi được áp lên trên dữ liệu máy chủ
    for (const { kind, row } of store.get(QKEY, [])) {
      if (row.factory_id !== fid) continue;
      if (kind === "permit") st.permits[row.permit_id] = row.done;
      if (kind === "obligation") { if (row.last_date) st.last[row.obligation_id] = row.last_date; else delete st.last[row.obligation_id]; if (row.cycle_days) st.cycle[row.obligation_id] = row.cycle_days; else delete st.cycle[row.obligation_id]; }
      if (kind === "daily") (st.daily[row.day] ||= {})[row.item_id] = row.checked;
    }
    state = st; save(); render();
  } catch (e) { syncNote = "Đang dùng dữ liệu đã lưu trên thiết bị"; renderSync(); }
}

function useScope(id, remember = true) {
  fid = id || null;
  if (remember) store.set("dtla:fid", fid || "");
  state = { ...EMPTY(), ...store.get(stateKey(), {}) };
  render();
  pullFactory();
}

// ---------- Ngày ----------
const cycleLabel = (n) => n % 365 === 0 ? `${n / 365} năm` : n === 182 ? "6 tháng" : n === 91 ? "3 tháng" : n === 30 ? "1 tháng" : `${n} ngày`;
const obligationRows = () => C.obligations.map((o) => {
  const days = Number(state.cycle[o.id]) || o.days;
  return { ...o, days, ...dueInfo(state.last[o.id], days) };
});

// ---------- Giao diện ----------
const TABS = [
  { id: "home", label: "Tổng quan", icon: "M3 11 12 3l9 8v10h-6v-6H9v6H3z" },
  { id: "ho-so", label: "Hồ sơ", icon: "M6 2h9l5 5v15H6zM14 2v6h6M9 13l2 2 4-4" },
  { id: "quy-trinh", label: "Quy trình", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "lich", label: "Lịch", icon: "M4 6h16v15H4zM4 10h16M8 3v5M16 3v5" },
  { id: "hang-ngay", label: "Hằng ngày", icon: "M5 12l4 4L19 6" },
];

function nav(active) {
  $("#tabbar").innerHTML = TABS.map((t) => `
    <a href="#${t.id}" class="${t.id === active ? "on" : ""}" ${t.id === active ? 'aria-current="page"' : ""}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${t.icon}"/></svg><span>${t.label}</span>
    </a>`).join("");
}

function renderSync() {
  const el = $("#scope");
  if (!el) return;
  const f = factory();
  el.innerHTML = !api.configured ? "" :
    `<a href="#tai-khoan">${f ? `Nhà máy: <b>${esc(f.name)}</b>` : user ? "Chế độ cá nhân" : "Đăng nhập"}</a>${syncNote ? ` · <span>${esc(syncNote)}</span>` : ""}`;
}

const pill = (s) => `<span class="pill ${s.status}">${esc(s.label)}</span>`;
const roleList = (ids) => (ids || []).map((r) => esc(C.roles[r] || r)).join(", ");
const scopeLine = () => fid ? `Dữ liệu nhà máy <b>${esc(factory()?.name || "")}</b>, đồng bộ cho mọi thành viên.` : "Dữ liệu bạn nhập chỉ lưu trên thiết bị này.";

function viewHome() {
  const doneP = C.permits.filter((p) => state.permits[p.id]).length;
  const rows = obligationRows();
  const over = rows.filter((r) => r.status === "over");
  const soon = rows.filter((r) => r.status === "soon").sort((a, b) => a.left - b.left);
  const unset = rows.filter((r) => r.status === "unset").length;
  const dk = state.daily[todayISO()] || {};
  const doneD = C.daily.filter((d) => dk[d.id]).length;
  const alerts = [...over, ...soon].slice(0, 6);
  const pct = (a, b) => (b ? (a / b) * 100 : 0);
  return `
    <section class="hero card">
      <h2>Quy trình vận hành nhà máy phân bón</h2>
      <p>Bộ quy trình mẫu theo pháp luật Việt Nam về phân bón, chất lượng, môi trường, hóa chất, an toàn lao động và phòng cháy chữa cháy. ${scopeLine()}</p>
    </section>
    <div class="stats">
      <a class="stat card" href="#ho-so"><b>${doneP}/${C.permits.length}</b><span>hồ sơ pháp lý đã có</span><i class="bar"><i style="width:${pct(doneP, C.permits.length)}%"></i></i></a>
      <a class="stat card ${over.length ? "bad" : ""}" href="#lich"><b>${over.length}</b><span>nghĩa vụ quá hạn${unset ? ` · ${unset} chưa nhập ngày` : ""}</span></a>
      <a class="stat card" href="#hang-ngay"><b>${doneD}/${C.daily.length}</b><span>mục kiểm tra hôm nay</span><i class="bar"><i style="width:${pct(doneD, C.daily.length)}%"></i></i></a>
    </div>
    ${alerts.length ? `<section class="card"><h3>Cần xử lý sớm</h3><ul class="plain">${alerts.map((r) => `<li><a href="#lich">${esc(r.title)}</a> ${pill(r)}</li>`).join("")}</ul></section>` : ""}
    <section class="card">
      <h3>Cách dùng</h3>
      <ol>
        <li><a href="#ho-so">Hồ sơ</a>: đánh dấu giấy phép, chứng nhận đã có để biết còn thiếu gì trước khi vận hành.</li>
        <li><a href="#quy-trinh">Quy trình</a>: ${C.sops.length} quy trình từ nhận nguyên liệu đến thu hồi sản phẩm; bước có dấu <span class="crit">!</span> là điểm kiểm soát bắt buộc.</li>
        <li><a href="#lich">Lịch</a>: nhập ngày thực hiện gần nhất, ứng dụng tính hạn tiếp theo và báo quá hạn.</li>
        <li><a href="#hang-ngay">Hằng ngày</a>: danh mục tự kiểm tra theo ca, tự làm mới mỗi ngày.</li>
        <li><a href="#phap-ly">Khung pháp lý</a>: các luật, nghị định, quy chuẩn được dẫn chiếu.</li>
        ${api.configured ? `<li><a href="#tai-khoan">Tài khoản</a>: đăng nhập để dùng chung dữ liệu với nhà máy của bạn.</li>` : ""}
      </ol>
    </section>
    <section class="card note"><h3>Lưu ý pháp lý</h3><p>${esc(C.meta.disclaimer)}</p><p class="muted">Nội dung cập nhật đến ${esc(C.meta.updated)}.</p></section>
    ${fid ? "" : `<section class="card">
      <h3>Dữ liệu trên thiết bị</h3>
      <div class="row">
        <button class="btn" id="export">Xuất bản sao lưu</button>
        <label class="btn ghost">Nhập bản sao lưu<input type="file" id="import" accept="application/json" hidden></label>
        <button class="btn ghost" id="reset">Xóa dữ liệu</button>
      </div>
    </section>`}`;
}

function viewLaws() {
  const groups = [...new Set(C.laws.map((l) => l.group))];
  return `<h2 class="page">Khung pháp lý</h2>
    <p class="muted">${esc(C.meta.disclaimer)}</p>
    ${groups.map((g) => `<section class="card"><h3>${esc(g)}</h3><dl class="laws">${C.laws.filter((l) => l.group === g).map((l) => `<dt>${esc(l.ref)}</dt><dd>${esc(l.gist)}</dd>`).join("")}</dl></section>`).join("")}`;
}

function viewPermits() {
  return `<h2 class="page">Hồ sơ pháp lý</h2>
    <p class="muted">Đánh dấu những gì nhà máy đã có. Thẩm quyền cấp có thể thay đổi sau sắp xếp bộ máy năm 2025: hỏi cơ quan quản lý tại địa phương trước khi nộp.</p>
    ${Object.entries(C.stages).map(([k, name]) => {
      const items = C.permits.filter((p) => p.stage === k);
      if (!items.length) return "";
      const done = items.filter((p) => state.permits[p.id]).length;
      return `<section class="card"><h3>${esc(name)} <span class="muted">${done}/${items.length}</span></h3>
        ${items.map((p) => `<div class="check">
          <input type="checkbox" id="pm-${esc(p.id)}" data-permit="${esc(p.id)}" ${state.permits[p.id] ? "checked" : ""}>
          <label for="pm-${esc(p.id)}"><b>${esc(p.title)}</b></label>
          <details><summary>Chi tiết</summary><p>${esc(p.detail)}</p><p class="law">Căn cứ: ${esc(p.law)}</p></details>
        </div>`).join("")}</section>`;
    }).join("")}`;
}

const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
function viewSopList(q = "") {
  const nq = norm(q.trim());
  const list = C.sops.filter((s) => !nq || norm([s.code, s.title, s.goal, ...s.steps.map((x) => x.t), ...s.records].join(" ")).includes(nq));
  return `<h2 class="page">Quy trình vận hành</h2>
    <input type="search" id="q" class="search" placeholder="Tìm trong quy trình, ví dụ: lưu mẫu, amoniac, nhãn…" value="${esc(q)}" aria-label="Tìm quy trình">
    <ul class="sops">${list.map((s) => `<li><a class="card sop" href="#quy-trinh/${esc(s.id)}"><span class="code">${esc(s.code)}</span><b>${esc(s.title)}</b><span class="muted">${esc(s.goal)}</span></a></li>`).join("") || `<li class="muted">Không tìm thấy.</li>`}</ul>`;
}

function viewSop(id) {
  const i = C.sops.findIndex((s) => s.id === id);
  if (i < 0) return viewSopList();
  const s = C.sops[i], prev = C.sops[i - 1], next = C.sops[i + 1];
  return `<a class="back" href="#quy-trinh">← Tất cả quy trình</a>
    <article class="card sopd">
      <p class="code">${esc(s.code)}</p>
      <h2>${esc(s.title)}</h2>
      <p><b>Mục đích:</b> ${esc(s.goal)}</p>
      <p><b>Chịu trách nhiệm:</b> ${roleList(s.owner)}</p>
      <p class="law"><b>Căn cứ:</b> ${s.laws.map(esc).join("; ")}</p>
      <h3>Các bước</h3>
      <ol class="steps">${s.steps.map((x) => `<li class="${x.c ? "c" : ""}">${x.c ? '<span class="crit" title="Điểm kiểm soát bắt buộc">!</span> ' : ""}${esc(x.t)}</li>`).join("")}</ol>
      <h3>Hồ sơ phải lưu</h3>
      <ul>${s.records.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
    </article>
    <div class="row between noprint">
      ${prev ? `<a class="btn ghost" href="#quy-trinh/${esc(prev.id)}">← ${esc(prev.code)}</a>` : "<span></span>"}
      <button class="btn ghost" id="print">In quy trình</button>
      ${next ? `<a class="btn ghost" href="#quy-trinh/${esc(next.id)}">${esc(next.code)} →</a>` : "<span></span>"}
    </div>`;
}

function viewCalendar() {
  const order = { over: 0, soon: 1, unset: 2, ok: 3 };
  const rows = obligationRows().sort((a, b) => order[a.status] - order[b.status] || (a.left ?? 0) - (b.left ?? 0));
  return `<h2 class="page">Lịch nghĩa vụ định kỳ</h2>
    <p class="muted">Nhập ngày thực hiện gần nhất. Chu kỳ là mặc định tham khảo: sửa theo giấy phép, biên bản kiểm định hoặc hợp đồng thực tế của nhà máy. Nhãn <span class="tag luat">Pháp luật</span> là nghĩa vụ có trong văn bản; <span class="tag noi-bo">Nội bộ</span> là khuyến nghị thực hành tốt.</p>
    ${rows.map((o) => `<section class="card ob ${o.status}">
      <div class="ob-h"><b>${esc(o.title)}</b> ${pill(o)}</div>
      <p class="muted"><span class="tag ${o.basis === "luat" ? "luat" : "noi-bo"}">${o.basis === "luat" ? "Pháp luật" : "Nội bộ"}</span> ${esc(C.roles[o.owner] || o.owner || "")}${o.note ? ` · ${esc(o.note)}` : ""}</p>
      <div class="row">
        <label>Lần gần nhất <input type="date" data-last="${esc(o.id)}" value="${esc(state.last[o.id] || "")}" max="${todayISO()}"></label>
        <label>Chu kỳ (ngày) <input type="number" min="1" max="3650" data-cycle="${esc(o.id)}" value="${o.days}" inputmode="numeric"></label>
        ${o.next ? `<span>Hạn: <b>${fmt(o.next)}</b> <span class="muted">(${cycleLabel(o.days)})</span></span>` : ""}
      </div>
    </section>`).join("")}`;
}

function viewDaily() {
  const d = todayISO();
  const dk = state.daily[d] || {};
  const areas = [...new Set(C.daily.map((x) => x.area))];
  return `<h2 class="page">Kiểm tra hằng ngày</h2>
    <p class="muted">Ngày ${fmt(parseISO(d))}. Danh mục làm mới mỗi ngày. ${fid ? "Mọi thành viên nhà máy cùng thấy và cập nhật danh mục này." : "Lịch sử 60 ngày gần nhất được giữ trên thiết bị."}</p>
    ${areas.map((a) => `<section class="card"><h3>${esc(a)}</h3>${C.daily.filter((x) => x.area === a).map((x) => `
      <div class="check"><input type="checkbox" id="dl-${esc(x.id)}" data-daily="${esc(x.id)}" ${dk[x.id] ? "checked" : ""}><label for="dl-${esc(x.id)}">${esc(x.t)}</label></div>`).join("")}</section>`).join("")}
    ${history()}`;
}

function history() {
  const days = Object.keys(state.daily).filter((k) => k !== todayISO()).sort().reverse().slice(0, 14);
  if (!days.length) return "";
  return `<section class="card"><h3>Các ngày trước</h3><ul class="plain">${days.map((k) => {
    const n = C.daily.filter((x) => state.daily[k][x.id]).length;
    return `<li>${fmt(parseISO(k))}: <b>${n}/${C.daily.length}</b></li>`;
  }).join("")}</ul></section>`;
}

function viewAccount() {
  if (!api.configured) return `<h2 class="page">Tài khoản</h2><p class="card">Ứng dụng chưa được kết nối máy chủ. Dữ liệu lưu trên thiết bị này.</p>`;
  if (recovering) return `<h2 class="page">Đặt mật khẩu mới</h2>
    <form class="card form" id="f-newpass">
      <label>Mật khẩu mới <input type="password" id="np" autocomplete="new-password" minlength="6" required></label>
      <button class="btn">Lưu mật khẩu</button>
    </form>`;
  if (!user) return `<h2 class="page">Đăng nhập</h2>
    <p class="muted">Đăng nhập để dùng chung dữ liệu hồ sơ, lịch và kiểm tra hằng ngày với nhà máy của bạn. Quản trị viên cần mời email của bạn trước.</p>
    <form class="card form" id="f-login">
      <label>Email <input type="email" id="em" autocomplete="email" required></label>
      <label>Mật khẩu <input type="password" id="pw" autocomplete="current-password" minlength="6" required></label>
      <div class="row">
        <button class="btn" name="act" value="in">Đăng nhập</button>
        <button class="btn ghost" name="act" value="up">Tạo tài khoản</button>
        <button class="btn ghost" name="act" value="reset" formnovalidate>Quên mật khẩu</button>
      </div>
    </form>`;
  const admin = profile?.is_super_admin || factories.some((f) => f.role === "admin");
  return `<h2 class="page">Tài khoản</h2>
    <section class="card">
      <p>Đăng nhập: <b>${esc(user.email)}</b>${profile?.is_super_admin ? ' <span class="tag luat">Quản trị hệ thống</span>' : ""}</p>
      <div class="row">${admin ? `<a class="btn" href="admin.html">Trang quản trị</a>` : ""}<button class="btn ghost" id="logout">Đăng xuất</button></div>
    </section>
    <section class="card">
      <h3>Dữ liệu đang dùng</h3>
      ${factories.length ? "" : `<p class="muted">Bạn chưa thuộc nhà máy nào. Nhờ quản trị viên mời email ${esc(user.email)}, rồi tải lại trang.</p>`}
      <div class="choices">
        ${factories.map((f) => `<label class="choice"><input type="radio" name="scope" value="${esc(f.id)}" ${f.id === fid ? "checked" : ""}><span><b>${esc(f.name)}</b><small>${f.role === "admin" ? "Quản trị" : "Nhân viên"}${f.job_role && C.roles[f.job_role] ? " · " + esc(C.roles[f.job_role]) : ""}</small></span></label>`).join("")}
        <label class="choice"><input type="radio" name="scope" value="" ${fid ? "" : "checked"}><span><b>Cá nhân</b><small>Chỉ lưu trên thiết bị này</small></span></label>
      </div>
    </section>`;
}

// ---------- Định tuyến ----------
let recovering = false;
function render() {
  const [route, arg] = location.hash.slice(1).split("/");
  const r = route || "home";
  const app = $("#app");
  const views = { home: viewHome, "phap-ly": viewLaws, "ho-so": viewPermits, lich: viewCalendar, "hang-ngay": viewDaily, "tai-khoan": viewAccount };
  app.innerHTML = r === "quy-trinh" ? (arg ? viewSop(decodeURIComponent(arg)) : viewSopList()) : (views[r] || viewHome)();
  nav(r === "phap-ly" || r === "tai-khoan" ? "" : r in views || r === "quy-trinh" ? r : "home");
  renderSync();
  document.title = (r === "home" ? "" : ($("h2", app)?.textContent + " · ")) + "Quy trình nhà máy phân bón";
}
function go() { render(); $("#app").focus({ preventScroll: true }); scrollTo(0, 0); }

// ---------- Sự kiện ----------
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.permit) {
    state.permits[t.dataset.permit] = t.checked; save(); render();
    push("permit", { permit_id: t.dataset.permit, done: t.checked });
  } else if (t.dataset.daily) {
    const d = todayISO();
    (state.daily[d] ||= {})[t.dataset.daily] = t.checked;
    const keep = Object.keys(state.daily).sort().slice(-60);
    state.daily = Object.fromEntries(keep.map((k) => [k, state.daily[k]]));
    save();
    push("daily", { day: d, item_id: t.dataset.daily, checked: t.checked });
  } else if (t.dataset.last !== undefined || t.dataset.cycle !== undefined) {
    const id = t.dataset.last ?? t.dataset.cycle;
    const before = `${state.last[id] || ""}|${state.cycle[id] || ""}`;
    if (t.dataset.last !== undefined) { if (t.value) state.last[id] = t.value; else delete state.last[id]; }
    else {
      const n = Math.round(Number(t.value));
      const def = C.obligations.find((o) => o.id === id)?.days;
      if (n >= 1 && n <= 3650 && n !== def) state.cycle[id] = n; else delete state.cycle[id];
    }
    if (`${state.last[id] || ""}|${state.cycle[id] || ""}` === before) return;
    save(); render();
    push("obligation", { obligation_id: id, last_date: state.last[id] || null, cycle_days: state.cycle[id] || null });
  } else if (t.name === "scope") {
    useScope(t.value); toast(t.value ? "Đã chuyển sang dữ liệu nhà máy" : "Đã chuyển sang chế độ cá nhân");
  } else if (t.id === "import" && t.files[0]) {
    t.files[0].text().then((txt) => {
      const data = JSON.parse(txt);
      if (typeof data !== "object" || !data) throw new Error();
      state = { ...EMPTY(), ...data };
      save(); render(); toast("Đã nhập bản sao lưu");
    }).catch(() => toast("Tệp không hợp lệ"));
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id === "q") {
    const q = e.target.value, pos = e.target.selectionStart;
    $("#app").innerHTML = viewSopList(q);
    const inp = $("#q"); inp.focus(); inp.setSelectionRange(pos, pos);
  }
});

let resetArmed = 0;
document.addEventListener("click", async (e) => {
  const id = e.target.id;
  if (id === "export") {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `quy-trinh-phan-bon-${todayISO()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } else if (id === "reset") {
    if (Date.now() - resetArmed > 4000) { resetArmed = Date.now(); e.target.textContent = "Bấm lần nữa để xóa"; return; }
    state = EMPTY(); save(); render(); toast("Đã xóa dữ liệu");
  } else if (id === "print") {
    print();
  } else if (id === "logout") {
    try { await api.signOut(); } catch (err) { toast(err.message); }
  } else if (id === "install-btn" && deferredInstall) {
    deferredInstall.prompt(); deferredInstall = null; e.target.hidden = true;
  }
});

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, btn = e.submitter;
  if (btn) btn.disabled = true;
  try {
    if (f.id === "f-login") {
      const em = $("#em").value.trim(), pw = $("#pw").value;
      if (btn?.value === "reset") {
        if (!em) throw new Error("Nhập email trước.");
        await api.resetPassword(em); toast("Đã gửi thư đặt lại mật khẩu.");
      } else if (btn?.value === "up") {
        const r = await api.signUp(em, pw);
        toast(r.session ? "Đã tạo tài khoản." : "Đã tạo tài khoản. Mở thư xác nhận trong hộp thư rồi đăng nhập.");
      } else await api.signIn(em, pw);
    } else if (f.id === "f-newpass") {
      await api.setPassword($("#np").value); recovering = false; toast("Đã đổi mật khẩu."); render();
    }
  } catch (err) { toast(err.message); }
  finally { if (btn) btn.disabled = false; }
});

let deferredInstall = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; $("#install-btn").hidden = false; });
addEventListener("hashchange", go);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { flush(); pullFactory(); } });

// ---------- Khởi động ----------
async function signedIn(u) {
  user = u;
  if (!u) { profile = null; factories = []; store.del("dtla:me"); if (fid) useScope(null, false); else render(); return; }
  try {
    profile = await api.myProfile(u.id);
    factories = await api.myFactories(u.id, profile?.is_super_admin);
    store.set("dtla:me", { uid: u.id, profile, factories });
    const saved = store.get("dtla:fid", null);
    const pick = factories.some((f) => f.id === saved) ? saved : saved === null && factories.length === 1 ? factories[0].id : null;
    if (pick !== fid) useScope(pick); else { render(); pullFactory(); }
  } catch (err) { syncNote = err.message; render(); }
}

async function boot() {
  if (api.configured) {
    // Dùng tạm hồ sơ, danh sách nhà máy và phạm vi đã lưu để hiển thị ngay, kể cả khi mất mạng
    const me = store.get("dtla:me", null), saved = store.get("dtla:fid", null);
    if (me && me.factories?.some((f) => f.id === saved)) {
      profile = me.profile; factories = me.factories; fid = saved;
      state = { ...EMPTY(), ...store.get(stateKey(), {}) };
    }
  }
  go();
  if (!api.configured) return;
  try {
    const remote = await api.loadContent();
    if (Object.keys(remote).length) { remember(remote); C = merge(remote); render(); }
  } catch { /* offline: dùng nội dung đã lưu */ }
  api.onAuth((ev, u) => {
    if (ev === "PASSWORD_RECOVERY") { recovering = true; location.hash = "tai-khoan"; }
    if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "INITIAL_SESSION") {
      if ((u?.id || null) !== (user?.id || null) || ev === "INITIAL_SESSION") setTimeout(() => signedIn(u), 0);
    }
  });
  flush();
}
boot();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => { /* không dùng được ngoại tuyến */ });
}

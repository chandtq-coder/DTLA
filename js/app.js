import { dueInfo, parseISO } from "./due.js";
import { UPDATED, DISCLAIMER, ROLES, LAWS, PERMITS, STAGES, SOPS, OBLIGATIONS, DAILY } from "./data.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- Lưu trữ trên thiết bị ----------
const KEY = "dtla:v1";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let state = Object.assign({ permits: {}, last: {}, cycle: {}, daily: {} }, load());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* bộ nhớ đầy hoặc bị chặn */ } };

// ---------- Ngày ----------
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmt = (d) => d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const cycleLabel = (n) => n % 365 === 0 ? `${n / 365} năm` : n === 182 ? "6 tháng" : n === 91 ? "3 tháng" : n === 30 ? "1 tháng" : `${n} ngày`;

const obligationRows = () => OBLIGATIONS.map((o) => {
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

const pill = (s) => `<span class="pill ${s.status}">${esc(s.label)}</span>`;
const roleList = (ids) => ids.map((r) => esc(ROLES[r] || r)).join(", ");

function viewHome() {
  const doneP = PERMITS.filter((p) => state.permits[p.id]).length;
  const rows = obligationRows();
  const over = rows.filter((r) => r.status === "over");
  const soon = rows.filter((r) => r.status === "soon").sort((a, b) => a.left - b.left);
  const unset = rows.filter((r) => r.status === "unset").length;
  const dk = state.daily[todayISO()] || {};
  const doneD = DAILY.filter((d) => dk[d.id]).length;
  const alerts = [...over, ...soon].slice(0, 6);
  return `
    <section class="hero card">
      <h2>Quy trình vận hành nhà máy phân bón</h2>
      <p>Bộ quy trình mẫu theo pháp luật Việt Nam về phân bón, chất lượng, môi trường, hóa chất, an toàn lao động và phòng cháy chữa cháy. Dữ liệu bạn nhập chỉ lưu trên thiết bị này; ứng dụng chạy được khi không có mạng.</p>
    </section>
    <div class="stats">
      <a class="stat card" href="#ho-so"><b>${doneP}/${PERMITS.length}</b><span>hồ sơ pháp lý đã có</span><i class="bar"><i style="width:${(doneP / PERMITS.length) * 100}%"></i></i></a>
      <a class="stat card ${over.length ? "bad" : ""}" href="#lich"><b>${over.length}</b><span>nghĩa vụ quá hạn${unset ? ` · ${unset} chưa nhập ngày` : ""}</span></a>
      <a class="stat card" href="#hang-ngay"><b>${doneD}/${DAILY.length}</b><span>mục kiểm tra hôm nay</span><i class="bar"><i style="width:${(doneD / DAILY.length) * 100}%"></i></i></a>
    </div>
    ${alerts.length ? `<section class="card"><h3>Cần xử lý sớm</h3><ul class="plain">${alerts.map((r) => `<li><a href="#lich">${esc(r.title)}</a> ${pill(r)}</li>`).join("")}</ul></section>` : ""}
    <section class="card">
      <h3>Cách dùng</h3>
      <ol>
        <li><a href="#ho-so">Hồ sơ</a>: đánh dấu giấy phép, chứng nhận đã có để biết còn thiếu gì trước khi vận hành.</li>
        <li><a href="#quy-trinh">Quy trình</a>: 15 quy trình từ nhận nguyên liệu đến thu hồi sản phẩm; bước có dấu <span class="crit">!</span> là điểm kiểm soát bắt buộc.</li>
        <li><a href="#lich">Lịch</a>: nhập ngày thực hiện gần nhất, ứng dụng tính hạn tiếp theo và báo quá hạn.</li>
        <li><a href="#hang-ngay">Hằng ngày</a>: danh mục tự kiểm tra theo ca, tự làm mới mỗi ngày.</li>
        <li><a href="#phap-ly">Khung pháp lý</a>: các luật, nghị định, quy chuẩn được dẫn chiếu.</li>
      </ol>
    </section>
    <section class="card note"><h3>Lưu ý pháp lý</h3><p>${esc(DISCLAIMER)}</p><p class="muted">Nội dung cập nhật đến ${esc(UPDATED)}.</p></section>
    <section class="card">
      <h3>Dữ liệu</h3>
      <div class="row">
        <button class="btn" id="export">Xuất bản sao lưu</button>
        <label class="btn ghost">Nhập bản sao lưu<input type="file" id="import" accept="application/json" hidden></label>
        <button class="btn ghost" id="reset">Xóa dữ liệu</button>
      </div>
    </section>`;
}

function viewLaws() {
  const groups = [...new Set(LAWS.map((l) => l.group))];
  return `<h2 class="page">Khung pháp lý</h2>
    <p class="muted">${esc(DISCLAIMER)}</p>
    ${groups.map((g) => `<section class="card"><h3>${esc(g)}</h3><dl class="laws">${LAWS.filter((l) => l.group === g).map((l) => `<dt>${esc(l.ref)}</dt><dd>${esc(l.gist)}</dd>`).join("")}</dl></section>`).join("")}`;
}

function viewPermits() {
  return `<h2 class="page">Hồ sơ pháp lý</h2>
    <p class="muted">Đánh dấu những gì nhà máy đã có. Thẩm quyền cấp có thể thay đổi sau sắp xếp bộ máy năm 2025: hỏi cơ quan quản lý tại địa phương trước khi nộp.</p>
    ${Object.entries(STAGES).map(([k, name]) => {
      const items = PERMITS.filter((p) => p.stage === k);
      const done = items.filter((p) => state.permits[p.id]).length;
      return `<section class="card"><h3>${esc(name)} <span class="muted">${done}/${items.length}</span></h3>
        ${items.map((p) => `<div class="check">
          <input type="checkbox" id="${p.id}" data-permit="${p.id}" ${state.permits[p.id] ? "checked" : ""}>
          <label for="${p.id}"><b>${esc(p.title)}</b></label>
          <details><summary>Chi tiết</summary><p>${esc(p.detail)}</p><p class="law">Căn cứ: ${esc(p.law)}</p></details>
        </div>`).join("")}</section>`;
    }).join("")}`;
}

function viewSopList(q = "") {
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  const nq = norm(q.trim());
  const list = SOPS.filter((s) => !nq || norm([s.code, s.title, s.goal, ...s.steps.map((x) => x.t), ...s.records].join(" ")).includes(nq));
  return `<h2 class="page">Quy trình vận hành</h2>
    <input type="search" id="q" class="search" placeholder="Tìm trong quy trình, ví dụ: lưu mẫu, amoniac, nhãn…" value="${esc(q)}" aria-label="Tìm quy trình">
    <ul class="sops">${list.map((s) => `<li><a class="card sop" href="#quy-trinh/${s.id}"><span class="code">${s.code}</span><b>${esc(s.title)}</b><span class="muted">${esc(s.goal)}</span></a></li>`).join("") || `<li class="muted">Không tìm thấy.</li>`}</ul>`;
}

function viewSop(id) {
  const i = SOPS.findIndex((s) => s.id === id);
  if (i < 0) return viewSopList();
  const s = SOPS[i], prev = SOPS[i - 1], next = SOPS[i + 1];
  return `<a class="back" href="#quy-trinh">← Tất cả quy trình</a>
    <article class="card sopd">
      <p class="code">${s.code}</p>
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
      ${prev ? `<a class="btn ghost" href="#quy-trinh/${prev.id}">← ${prev.code}</a>` : "<span></span>"}
      <button class="btn ghost" onclick="print()">In quy trình</button>
      ${next ? `<a class="btn ghost" href="#quy-trinh/${next.id}">${next.code} →</a>` : "<span></span>"}
    </div>`;
}

function viewCalendar() {
  const order = { over: 0, soon: 1, unset: 2, ok: 3 };
  const rows = obligationRows().sort((a, b) => order[a.status] - order[b.status] || (a.left ?? 0) - (b.left ?? 0));
  return `<h2 class="page">Lịch nghĩa vụ định kỳ</h2>
    <p class="muted">Nhập ngày thực hiện gần nhất. Chu kỳ là mặc định tham khảo: sửa theo giấy phép, biên bản kiểm định hoặc hợp đồng thực tế của nhà máy. Nhãn <span class="tag luat">Pháp luật</span> là nghĩa vụ có trong văn bản; <span class="tag noi-bo">Nội bộ</span> là khuyến nghị thực hành tốt.</p>
    ${rows.map((o) => `<section class="card ob ${o.status}">
      <div class="ob-h"><b>${esc(o.title)}</b> ${pill(o)}</div>
      <p class="muted"><span class="tag ${o.basis}">${o.basis === "luat" ? "Pháp luật" : "Nội bộ"}</span> ${esc(ROLES[o.owner])}${o.note ? ` · ${esc(o.note)}` : ""}</p>
      <div class="row">
        <label>Lần gần nhất <input type="date" data-last="${o.id}" value="${esc(state.last[o.id] || "")}" max="${todayISO()}"></label>
        <label>Chu kỳ (ngày) <input type="number" min="1" max="3650" data-cycle="${o.id}" value="${o.days}" inputmode="numeric"></label>
        ${o.next ? `<span>Hạn: <b>${fmt(o.next)}</b> <span class="muted">(${cycleLabel(o.days)})</span></span>` : ""}
      </div>
    </section>`).join("")}`;
}

function viewDaily() {
  const d = todayISO();
  const dk = state.daily[d] || {};
  const areas = [...new Set(DAILY.map((x) => x.area))];
  return `<h2 class="page">Kiểm tra hằng ngày</h2>
    <p class="muted">Ngày ${fmt(parseISO(d))}. Danh mục làm mới mỗi ngày; lịch sử 60 ngày gần nhất được giữ trên thiết bị.</p>
    ${areas.map((a) => `<section class="card"><h3>${esc(a)}</h3>${DAILY.filter((x) => x.area === a).map((x) => `
      <div class="check"><input type="checkbox" id="${x.id}" data-daily="${x.id}" ${dk[x.id] ? "checked" : ""}><label for="${x.id}">${esc(x.t)}</label></div>`).join("")}</section>`).join("")}
    ${history()}`;
}

function history() {
  const days = Object.keys(state.daily).filter((k) => k !== todayISO()).sort().reverse().slice(0, 14);
  if (!days.length) return "";
  return `<section class="card"><h3>Các ngày trước</h3><ul class="plain">${days.map((k) => {
    const n = DAILY.filter((x) => state.daily[k][x.id]).length;
    return `<li>${fmt(parseISO(k))}: <b>${n}/${DAILY.length}</b></li>`;
  }).join("")}</ul></section>`;
}

// ---------- Định tuyến ----------
function render() {
  const [route, arg] = location.hash.slice(1).split("/");
  const r = route || "home";
  const app = $("#app");
  const views = { home: viewHome, "phap-ly": viewLaws, "ho-so": viewPermits, lich: viewCalendar, "hang-ngay": viewDaily };
  app.innerHTML = r === "quy-trinh" ? (arg ? viewSop(decodeURIComponent(arg)) : viewSopList()) : (views[r] || viewHome)();
  nav(r === "phap-ly" ? "home" : r in views || r === "quy-trinh" ? r : "home");
  document.title = (r === "home" ? "" : ($("h2", app)?.textContent + " · ")) + "Quy trình nhà máy phân bón";
  app.focus({ preventScroll: true });
  scrollTo(0, 0);
}

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.permit) { state.permits[t.dataset.permit] = t.checked; save(); render(); }
  else if (t.dataset.daily) {
    const d = todayISO();
    (state.daily[d] ||= {})[t.dataset.daily] = t.checked;
    const keep = Object.keys(state.daily).sort().slice(-60);
    state.daily = Object.fromEntries(keep.map((k) => [k, state.daily[k]]));
    save();
  } else if (t.dataset.last !== undefined) { if (t.value) state.last[t.dataset.last] = t.value; else delete state.last[t.dataset.last]; save(); render(); }
  else if (t.dataset.cycle !== undefined) {
    const n = Math.round(Number(t.value));
    const def = OBLIGATIONS.find((o) => o.id === t.dataset.cycle).days;
    if (n >= 1 && n <= 3650 && n !== def) state.cycle[t.dataset.cycle] = n; else delete state.cycle[t.dataset.cycle];
    save(); render();
  } else if (t.id === "import" && t.files[0]) {
    t.files[0].text().then((txt) => {
      const data = JSON.parse(txt);
      if (typeof data !== "object" || !data) throw new Error();
      state = { permits: {}, last: {}, cycle: {}, daily: {}, ...data };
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

document.addEventListener("click", (e) => {
  const id = e.target.id;
  if (id === "export") {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `quy-trinh-phan-bon-${todayISO()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } else if (id === "reset" && confirm("Xóa toàn bộ dữ liệu đã nhập trên thiết bị này?")) {
    state = { permits: {}, last: {}, cycle: {}, daily: {} }; save(); render(); toast("Đã xóa dữ liệu");
  } else if (id === "install-btn" && deferredInstall) {
    deferredInstall.prompt(); deferredInstall = null; e.target.hidden = true;
  }
});

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2500);
}

let deferredInstall = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; $("#install-btn").hidden = false; });
addEventListener("hashchange", render);
render();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => { /* không dùng được ngoại tuyến */ });
}

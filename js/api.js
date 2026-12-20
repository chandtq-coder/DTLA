// Lớp truy cập Supabase dùng chung cho ứng dụng và trang quản trị.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && globalThis.supabase?.createClient);
export const sb = configured
  ? globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, flowType: "pkce" } })
  : null;

const MSG = {
  "Invalid login credentials": "Sai email hoặc mật khẩu.",
  "Email not confirmed": "Email chưa được xác nhận. Mở thư xác nhận trong hộp thư của bạn.",
  "User already registered": "Email này đã có tài khoản. Hãy đăng nhập.",
  "Password should be at least 6 characters.": "Mật khẩu cần ít nhất 6 ký tự.",
  "Failed to fetch": "Không kết nối được máy chủ. Kiểm tra mạng.",
};
const vi = (e) => {
  const m = e?.message || String(e);
  for (const [k, v] of Object.entries(MSG)) if (m.includes(k)) return v;
  if (/row-level security|permission denied/i.test(m)) return "Bạn không có quyền thực hiện thao tác này.";
  return m;
};
const need = () => { if (!sb) throw new Error("Chưa cấu hình máy chủ (js/config.js)."); };
async function run(p) {
  need();
  const { data, error } = await p;
  if (error) throw new Error(vi(error));
  return data;
}

// ---------- Tài khoản
export async function currentUser() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  if (/[?&]code=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
  return data.session?.user || null;
}
export const onAuth = (fn) => sb?.auth.onAuthStateChange((ev, s) => fn(ev, s?.user || null));
const here = () => location.origin + location.pathname;
export const signIn = (email, password) => run(sb.auth.signInWithPassword({ email, password }));
export const signUp = (email, password) => run(sb.auth.signUp({ email, password, options: { emailRedirectTo: here() } }));
export const signOut = () => run(sb.auth.signOut());
export const resetPassword = (email) => run(sb.auth.resetPasswordForEmail(email, { redirectTo: here() }));
export const setPassword = (password) => run(sb.auth.updateUser({ password }));

export async function myProfile(uid) {
  return run(sb.from("profiles").select("id,email,full_name,is_super_admin").eq("id", uid).maybeSingle());
}
export const setFullName = (uid, full_name) => run(sb.from("profiles").update({ full_name }).eq("id", uid));

// Nhà máy của tôi, kèm vai trò. Super admin thấy mọi nhà máy (vai trò "admin").
export async function myFactories(uid, isSuper) {
  const rows = await run(sb.from("factories").select("id,name,address,memberships(user_id,role,job_role)").order("name"));
  return rows.map((f) => {
    const m = f.memberships.find((x) => x.user_id === uid);
    return { id: f.id, name: f.name, address: f.address, role: isSuper ? "admin" : m?.role || "staff", job_role: m?.job_role || null };
  });
}

// ---------- Nội dung
export async function loadContent() {
  const rows = await run(sb.from("content").select("key,data,updated_at"));
  return Object.fromEntries(rows.map((r) => [r.key, r.data]));
}
export const saveContent = (key, data) => run(sb.from("content").upsert({ key, data }));

// ---------- Trạng thái nhà máy
export async function factoryState(fid, sinceDay) {
  const [p, o, d] = await Promise.all([
    run(sb.from("permit_status").select("permit_id,done").eq("factory_id", fid)),
    run(sb.from("obligation_status").select("obligation_id,last_date,cycle_days").eq("factory_id", fid)),
    run(sb.from("daily_checks").select("day,item_id,checked").eq("factory_id", fid).gte("day", sinceDay)),
  ]);
  const st = { permits: {}, last: {}, cycle: {}, daily: {} };
  for (const r of p) st.permits[r.permit_id] = r.done;
  for (const r of o) { if (r.last_date) st.last[r.obligation_id] = r.last_date; if (r.cycle_days) st.cycle[r.obligation_id] = r.cycle_days; }
  for (const r of d) (st.daily[r.day] ||= {})[r.item_id] = r.checked;
  return st;
}

const TABLES = {
  permit: ["permit_status", "factory_id,permit_id"],
  obligation: ["obligation_status", "factory_id,obligation_id"],
  daily: ["daily_checks", "factory_id,day,item_id"],
};
export const upsertStatus = (kind, row) => {
  const [t, on] = TABLES[kind];
  return run(sb.from(t).upsert(row, { onConflict: on }));
};

// ---------- Quản trị
export const overview = (today) => run(sb.rpc("factory_overview", { today }));
export const members = (fid) => run(sb.rpc("factory_members", { fid }));
export const invites = (fid) => run(sb.from("invites").select("email,role,job_role,created_at").eq("factory_id", fid).order("created_at"));
export const invite = (fid, email, role, job_role) =>
  run(sb.from("invites").upsert({ factory_id: fid, email: email.trim().toLowerCase(), role, job_role: job_role || null }));
export const cancelInvite = (fid, email) => run(sb.from("invites").delete().eq("factory_id", fid).eq("email", email));
export const updateMember = (fid, uid, patch) => run(sb.from("memberships").update(patch).eq("factory_id", fid).eq("user_id", uid));
export const removeMember = (fid, uid) => run(sb.from("memberships").delete().eq("factory_id", fid).eq("user_id", uid));
export const createFactory = (name, address) => run(sb.from("factories").insert({ name, address }).select().single());
export const updateFactory = (fid, patch) => run(sb.from("factories").update(patch).eq("id", fid));
export const deleteFactory = (fid) => run(sb.from("factories").delete().eq("id", fid));
export const activity = (fid, limit = 100) =>
  run(sb.from("activity_log").select("at,user_id,kind,item_id,detail").eq("factory_id", fid).order("at", { ascending: false }).limit(limit));

// Kết nối Supabase. Để trống thì ứng dụng chạy chế độ cá nhân (dữ liệu chỉ lưu trên thiết bị).
// Lấy hai giá trị trong Supabase: Project Settings > API > Project URL và khóa "anon public".
// Khóa anon được phép công khai; quyền truy cập do chính sách RLS trong supabase/schema.sql kiểm soát.
// TUYỆT ĐỐI không dán khóa service_role vào đây.
export const SUPABASE_URL = "";
export const SUPABASE_ANON_KEY = "";

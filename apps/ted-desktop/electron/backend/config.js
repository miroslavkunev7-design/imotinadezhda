// Production backend constants (docs/CONTRACT.md §1). Public values only - no secrets live here.
export const SITE = "https://imotinadezhda.bg";
export const SB_URL = "https://db.169-58-15-6.sslip.io";
// Supabase publishable key: public by design, already shipped in the site's own pages.
export const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk4MDIxNTM0LCJleHAiOjIxMTMzODE1MzR9.82GIDzW1zCWJRioOJukspchpilVjUTjGiLQ0rPWMPL8";
export const PAGE = "Тед за Windows";
// The only hosts MAIN may talk to (exact hostname match, no subdomains).
export const ALLOWED_HOSTS = ["imotinadezhda.bg", "db.169-58-15-6.sslip.io", "auth.openai.com", "api.openai.com"];

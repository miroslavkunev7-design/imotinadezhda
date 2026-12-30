// Production backend constants (docs/CONTRACT.md §1). Public values only - no secrets live here.
export const SITE = "https://imotinadezhda.bg";
export const SB_URL = "https://bxtxygakafwusstpptkg.supabase.co";
// Supabase publishable key: public by design, already shipped in the site's own pages.
export const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ4dHh5Z2FrYWZ3dXNzdHBwdGtnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NzM3MDYsImV4cCI6MjA5NTI0OTcwNn0.bf6lLdApnbICmMEyOvTOy7KEsBBeT5hCsjM_M6aElXg";
export const PAGE = "Тед за Windows";
// The only hosts MAIN may talk to (exact hostname match, no subdomains).
export const ALLOWED_HOSTS = ["imotinadezhda.bg", "bxtxygakafwusstpptkg.supabase.co", "auth.openai.com", "api.openai.com"];

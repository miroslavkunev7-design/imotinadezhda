// Зад всичко стои къщата на Тед (снимката е в css). Движещото се море на Капка тук го няма; екраните продължават да викат същите имена.
export const Sea = { mode: 'chat', burst() {}, set(mode) { this.mode = mode; } };
export function startSea(canvas) { canvas?.remove(); return Sea; }

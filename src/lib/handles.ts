export const RESERVED_HANDLES = new Set(["admin", "administrator", "moderator", "support", "kalma", "calma", "official", "system", "root", "help", "security"]);
export function normalizeHandle(value: string) { return value.trim().toLowerCase(); }
export function validHandle(value: string) { const n = normalizeHandle(value); return /^[a-z][a-z0-9_]{2,19}$/.test(n) && !RESERVED_HANDLES.has(n); }

/** Frontend runtime config. Only public values belong here: Vite inlines VITE_* into the bundle. */
const raw = import.meta.env?.VITE_API_ORIGIN;

export const API_ORIGIN = typeof raw === 'string' && raw ? raw.replace(/\/+$/, '') : '';
export const API_BASE = `${API_ORIGIN}/api/v1`;
export const API_CONFIGURED = Boolean(API_ORIGIN);

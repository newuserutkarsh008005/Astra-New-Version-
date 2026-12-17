/** Only same-site paths (no protocol-relative //), max 200 chars — mirrors the backend SAFE_PATH rule. */
export const safeNext = (p) => (typeof p === 'string' && /^\/(?!\/)[\w\-./?=&%#]*$/.test(p) && p.length <= 200 ? p : '/home');

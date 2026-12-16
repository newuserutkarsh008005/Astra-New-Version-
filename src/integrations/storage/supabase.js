// Supabase Storage adapter over fetch (no SDK). Signed URLs are returned, never logged.
const enc = (key) => key.split('/').map(encodeURIComponent).join('/');

export function createSupabaseStorage({ url, serviceRoleKey, bucket = 'reports', fetchImpl = fetch }) {
  const base = `${url.replace(/\/$/, '')}/storage/v1`;
  const headers = { Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey };
  async function call(path, init) {
    const res = await fetchImpl(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
    if (!res.ok) {
      const err = new Error(`Storage request failed (${res.status})`);
      err.retryable = res.status >= 500 || res.status === 429;
      throw err;
    }
    return res.json();
  }
  return {
    bucket,
    async upload({ key, body, contentType }) {
      await call(`/object/${bucket}/${enc(key)}`, { method: 'POST', body, headers: { 'Content-Type': contentType, 'x-upsert': 'true' } });
      return { bucket, key };
    },
    async signedUrl({ key, expiresInSeconds = 300 }) {
      const out = await call(`/object/sign/${bucket}/${enc(key)}`, {
        method: 'POST',
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
        headers: { 'Content-Type': 'application/json' },
      });
      return `${base}${out.signedURL}`;
    },
  };
}

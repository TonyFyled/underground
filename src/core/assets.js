// Textures and recordings: embedded in the packed page, fetched from disk during development.
const b64 = (s) => { const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a.buffer; };
export async function bytes(path) { const e = document.getElementById('asset:' + path); if (e) { const d = b64(e.textContent.trim()); e.remove(); return d; } const r = await fetch('assets/' + path); if (!r.ok) throw new Error(path); return r.arrayBuffer(); }
export const image = async (path) => createImageBitmap(new Blob([await bytes(path)], { type: 'image/jpeg' }));

/* Buzón de novedades. Cualquiera puede leerlo; solo escribe quien tenga la clave privada (la tarea nocturna).
   Guarda estrenos públicos: título, sinopsis, plataforma, nota de FilmAffinity y dirección del cartel. Nada sobre la persona. */
import { getStore } from '@netlify/blobs';
import { createPublicKey, verify } from 'node:crypto';

const CLAVE = createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAceGLw+pCuG9BX19vh7Kt8lUzSLOeTod7KQg4z47TKLQ=', 'base64'), format: 'der', type: 'spki' });
const CAB = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' };   // son estrenos públicos: la app los lee desde su nueva dirección
const di = (estado: number, x: unknown) => new Response(JSON.stringify(x), { status: estado, headers: CAB });
const txt = (v: unknown, n: number) => String(v ?? '').slice(0, n);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const web = (v: unknown) => (/^https:\/\/[^\s"'<>]+$/.test(String(v ?? '')) ? txt(v, 500) : '');
const dia = (v: unknown) => (/^\d{4}-\d\d-\d\d$/.test(String(v ?? '')) ? String(v) : '');
const cartel = (v: unknown) => (/^https:\/\/(static\.tvmaze\.com|upload\.wikimedia\.org)\/[^\s"'<>]+$/.test(String(v ?? '')) ? txt(v, 500) : '');

const TIENDAS = ['prime', 'apple', 'rakuten', 'movistar', 'google', 'filmin'];   // dónde se alquila

// Deja pasar solo los campos conocidos: aunque el envío trajera algo de más, aquí no se guarda
function limpia(x: any) {
  if (!x || typeof x.t !== 'string' || !x.t.trim() || !['s', 'p'].includes(x.k) || !/^[a-z0-9][\w.-]{0,140}$/.test(x.id || '')) return null;
  const f = x.fa && typeof x.fa === 'object' ? { n: num(x.fa.n), v: num(x.fa.v), f: /^\d+$/.test(x.fa.f || '') ? x.fa.f : '', at: dia(x.fa.at) } : null, img = cartel(x.img);
  const en = (Array.isArray(x.alq?.en) ? x.alq.en : []).filter((p: unknown) => TIENDAS.includes(p as string)), eur = num(x.alq?.eur);
  return { id: x.id, t: txt(x.t, 140), k: x.k, y: num(x.y), pl: txt(x.pl, 12), min: num(x.min), g: (Array.isArray(x.g) ? x.g : []).slice(0, 5).map((g: unknown) => txt(g, 30)), s: txt(x.s, 260), d: dia(x.d), temp: txt(x.temp, 40), w: num(x.w) ?? 2, url: web(x.url), v: dia(x.v), ...(en.length ? { alq: { en, eur: eur && eur > 0 && eur < 100 ? eur : null } } : {}), ...(f ? { fa: f } : {}), ...(img ? { img } : {}) };
}

export default async (req: Request) => {
  const caja = getStore({ name: 'novedades', consistency: 'strong' });
  if (req.method === 'GET') return new Response((await caja.get('ultima')) || '{}', { headers: CAB });

  const cuerpo = await req.text();
  if (cuerpo.length > 200_000) return di(413, { error: 'demasiado grande' });
  let firma = false;
  try { firma = verify(null, Buffer.from(cuerpo), CLAVE, Buffer.from(req.headers.get('x-firma') || '', 'base64')); } catch { /* firma con mal formato */ }
  if (!firma) return di(401, { error: 'firma no válida' });

  let d: any; try { d = JSON.parse(cuerpo); } catch { return di(400, { error: 'no es JSON' }); }
  const en = Date.parse(d?.en);
  if (!(Math.abs(Date.now() - en) < 15 * 60_000)) return di(400, { error: 'envío caducado' });
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 100).map(limpia).filter(Boolean);
  if (!items.length || !dia(d.at)) return di(400, { error: 'sin novedades' });
  const antes = await caja.get('ultima', { type: 'json' }) as any;
  if (antes && (Date.parse(antes.en) >= en || antes.at > d.at)) return di(409, { error: 'ya hay un envío más reciente', at: antes.at });
  await caja.set('ultima', JSON.stringify({ en: new Date(en).toISOString(), at: d.at, fuentes: (Array.isArray(d.fuentes) ? d.fuentes : []).map(web).filter(Boolean).slice(0, 12), items }));
  return di(200, { ok: true, titulos: items.length, conNota: items.filter((x: any) => x.fa?.n).length, conCartel: items.filter((x: any) => x.img).length });
};

export const config = { path: '/api/novedades', method: ['GET', 'POST'] };

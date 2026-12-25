'use strict';
const RAIZ = new URL('.', location.href).pathname, CAR = RAIZ + 'car/';   // la carpeta donde vive la app: funciona en cualquier dirección
/* Guarda los datos en este dispositivo (IndexedDB) con la misma forma que usa app.js. Nada sale de aquí. */
(() => {
  let con = null;
  const abre = () => con ||= new Promise((ok, mal) => {
    const r = indexedDB.open('que-veo-hoy', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs');
    r.onsuccess = () => { r.result.onclose = () => con = null; r.result.onversionchange = () => { r.result.close(); con = null; }; ok(r.result); };
    r.onerror = () => { con = null; mal(r.error); };
  });
  const una = async (modo, fn) => { const b = await abre(); return new Promise((ok, mal) => { const t = b.transaction('docs', modo), r = fn(t.objectStore('docs')); t.oncomplete = () => ok(Array.isArray(r) ? r.map(x => x.result) : r?.result); t.onerror = t.onabort = () => mal(t.error); }); };
  // iOS puede cerrar la base al dejar la app en segundo plano: se reabre y se repite una vez
  const tx = async (modo, fn) => { try { return await una(modo, fn); } catch (e) { if (e?.name === 'QuotaExceededError') throw e; con = null; return una(modo, fn); } };
  const sella = (ruta, v) => ruta === 'ajustes/yo' ? { ...v, at: new Date().toISOString() } : v;
  const lee = async n => { const [k, v] = await tx('readonly', s => { const r = IDBKeyRange.bound(n + '/', n + '/\uffff'); return [s.getAllKeys(r), s.getAll(r)]; }); return k.map((x, i) => [x.slice(n.length + 1), v[i]]); };
  const doc = ruta => ({
    get: async () => { const v = await tx('readonly', s => s.get(ruta)); return { exists: v !== undefined, data: () => v }; },
    set: v => tx('readwrite', s => s.put(sella(ruta, v), ruta)),
    update: async c => { const v = await tx('readonly', s => s.get(ruta)); return tx('readwrite', s => s.put(sella(ruta, { ...v, ...c }), ruta)); },
    delete: () => tx('readwrite', s => s.delete(ruta)),
  });

  /* Carátulas: en la caché del dispositivo; el service worker las sirve en car/ID */
  const CAJA = 'caratulas', ID = /^[a-z0-9][\w.-]{0,140}$/;
  const cars = async () => { try { return (await (await caches.open(CAJA)).keys()).map(r => decodeURIComponent(new URL(r.url).pathname.slice(CAR.length))); } catch { return []; } };
  const oyentes = {};
  const avisa = n => (n === 'car' ? cars().then(l => l.map(id => [id, {}])) : lee(n)).then(l => { for (const [ok] of oyentes[n] || []) ok({ metadata: { fromCache: false }, docs: l.map(([id, v]) => ({ id, data: () => v })) }); });
  const db = { doc, collection: n => ({ onSnapshot: (ok, mal) => { (oyentes[n] ||= []).push([ok, mal]); avisa(n).catch(e => mal?.(e)); } }) };
  window.claude = { use: async n => { if (n !== 'db') return null; try { await abre(); return db; } catch (e) { console.warn(e); return null; } } };

  /* Copia y carga del archivo */
  const a64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const de64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  async function vuelca() {
    const [t, a, f, ids] = [Object.fromEntries(await lee('titulos')), Object.fromEntries(await lee('ajustes')), Object.fromEntries(await lee('fa')), await cars()], c = await caches.open(CAJA), car = {};
    for (const id of ids) car[id] = a64(await (await c.match(CAR + encodeURIComponent(id))).arrayBuffer());
    return JSON.stringify({ app: 'que-veo-hoy', v: 1, at: new Date().toISOString(), titulos: t, ajustes: { ...(a.yo ? { yo: a.yo } : {}), ...(a.novedades ? { novedades: a.novedades } : {}) }, fa: f, car });
  }
  async function carga(texto) {   // junta: de cada título se queda lo último que se apuntó, sea del archivo o del dispositivo
    let d; try { d = JSON.parse(texto); } catch { throw Error('Este archivo no se puede leer. ¿Seguro que es el de Qué veo hoy?'); }
    if (d?.app !== 'que-veo-hoy') throw Error('Este archivo no es de Qué veo hoy.');
    if (d.v > 1) throw Error('Este archivo es de una versión más nueva de la app.');
    const r = { titulos: 0, car: 0, nov: false }, aqui = Object.fromEntries(await lee('titulos')), aj = Object.fromEntries(await lee('ajustes')), fa = Object.fromEntries(await lee('fa')), pon = [];
    for (const [id, x] of Object.entries(obj(d.titulos))) {
      if (!ID.test(id) || typeof x?.t !== 'string' || (aqui[id] && (x.at || '') <= (aqui[id].at || ''))) continue;
      const n = Math.round(+x.nota); pon.push(['titulos/' + id, { ...x, nota: n >= 1 && n <= 10 ? n : null, g: Array.isArray(x.g) ? x.g.map(String) : [] }]); r.titulos++;
    }
    const { yo, novedades: nv } = obj(d.ajustes);
    if (yo && (!aj.yo || (yo.at || '') > (aj.yo.at || ''))) pon.push(['ajustes/yo', yo]);
    else if (yo && Object.keys(yo).some(k => !(k in aj.yo))) pon.push(['ajustes/yo', { ...yo, ...aj.yo }]);   // ya había empezado aquí: solo rellena lo que falta
    if (Array.isArray(nv?.items) && (!aj.novedades || (nv.at || '') > (aj.novedades.at || '') || ((nv.at || '') === (aj.novedades.at || '') && nv.items.length > aj.novedades.items.length))) { pon.push(['ajustes/novedades', nv]); r.nov = true; }
    for (const [id, x] of Object.entries(obj(d.fa))) if (ID.test(id) && x && (!fa[id] || (x.at || '') > (fa[id].at || ''))) pon.push(['fa/' + id, x]);
    if (pon.length) await tx('readwrite', s => { for (const [k, v] of pon) s.put(v, k); });
    const l = Object.entries(obj(d.car)).filter(([id, s]) => ID.test(id) && typeof s === 'string'); if (l.length) {
      const c = await caches.open(CAJA), ya = new Set(await cars()); for (let i = 0; i < l.length; i += 12) await Promise.all(l.slice(i, i + 12).map(([id, s]) => c.put(CAR + encodeURIComponent(id), new Response(de64(s), { headers: { 'Content-Type': 'image/jpeg' } })).then(() => { if (!ya.has(id)) r.car++; })));
    }
    return r;
  }
  /* Novedades que llegan del buzón cada noche */
  async function recibe(d, idDe) {   // idDe: con qué id conoce la app cada título
    if (!Array.isArray(d?.items) || !d.items.length || typeof d.en !== 'string') return null;
    const aj = Object.fromEntries(await lee('ajustes')), fa = Object.fromEntries(await lee('fa')), ya = new Set(await cars()), antes = aj.novedades, r = { nuevos: 0, carteles: [] };
    if (!antes || (d.at || '') >= (antes.at || '')) {
      const pon = [], tenia = new Set((antes?.items || []).map(idDe));
      if (antes?.en !== d.en) {
        pon.push(['ajustes/novedades', { items: d.items.map(({ id, fa, img, ...x }) => x), at: d.at, fuentes: d.fuentes || [], en: d.en }]);
        r.nuevos = d.items.filter(x => !tenia.has(idDe(x))).length;
        for (const x of d.items) { const id = idDe(x); if (x.fa && ID.test(id) && (!fa[id] || (x.fa.at || '') > (fa[id].at || ''))) pon.push(['fa/' + id, x.fa]); }
        await tx('readwrite', s => { for (const [k, v] of pon) s.put(v, k); });
        r.cambio = true;
      }
      r.carteles = d.items.map(x => [idDe(x), x.img]).filter(([id, u]) => ID.test(id) && !ya.has(id) && /^https:\/\/(static\.tvmaze\.com|upload\.wikimedia\.org)\//.test(u || '')).slice(0, 20);
    }
    return r;
  }
  async function baja([id, u]) {     // trae el cartel de su fuente, lo reduce y lo guarda en el dispositivo
    const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw Error(r.status);
    const b = await createImageBitmap(await r.blob()), w = Math.min(440, b.width), h = Math.round(b.height * w / b.width), l = document.createElement('canvas'); l.width = w; l.height = h;
    l.getContext('2d').drawImage(b, 0, 0, w, h); b.close?.();
    const j = await new Promise(s => l.toBlob(s, 'image/jpeg', .82)); if (!j) throw Error('sin imagen');
    const c = await caches.open(CAJA), ruta = CAR + encodeURIComponent(id); if (await c.match(ruta)) return;   // ya llegó por otro lado (una copia): no se pisa
    await c.put(ruta, new Response(await j.arrayBuffer(), { headers: { 'Content-Type': 'image/jpeg' } }));
  }
  /* Notas de FilmAffinity y carteles del catálogo inicial: rellenan lo que falte, sin pisar nada */
  async function siembra(base) {
    const fa = Object.fromEntries(await lee('fa')), ya = new Set(await cars()), pon = [], r = { notas: 0, carteles: [] };
    for (const [id, x] of Object.entries(obj(base))) {
      if (!ID.test(id)) continue;
      if (x.fa && (!fa[id] || (x.fa.at || '') > (fa[id].at || ''))) pon.push(['fa/' + id, x.fa]);
      if (x.img && !ya.has(id)) r.carteles.push([id, x.img]);
    }
    if (pon.length) await tx('readwrite', s => { for (const [k, v] of pon) s.put(v, k); });
    r.notas = pon.length; return r;
  }
  window.DATOS = { recibe, siembra, baja, avisa, vuelca, carga, cuantos: async () => (await lee('titulos')).length || (Object.fromEntries(await lee('ajustes')).yo?.empezado ? 1 : 0) };
})();

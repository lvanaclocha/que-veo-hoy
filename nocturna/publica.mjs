/* Publica las novedades de la noche en la rama claude/novedades de este repositorio, de donde las lee la app.

     node nocturna/publica.mjs AJUSTES FA CAR

   Los tres archivos son las colecciones del artefacto tal como las guarda Claude: un documento por línea.
   Salen estrenos públicos: título, sinopsis, plataforma, precio, nota de FilmAffinity y dirección del cartel.
   Nada sobre la persona: de AJUSTES solo se mira el documento «novedades», y de cada título solo pasan los campos conocidos. */
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';

export const RAMA = 'claude/novedades', TIENDAS = ['prime', 'apple', 'rakuten', 'movistar', 'google', 'filmin'];
const txt = (v, n) => String(v ?? '').slice(0, n), num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const web = v => (/^https:\/\/[^\s"'<>]+$/.test(String(v ?? '')) ? txt(v, 500) : ''), dia = v => (/^\d{4}-\d\d-\d\d$/.test(String(v ?? '')) ? String(v) : '');
const cartel = v => (/^https:\/\/(static\.tvmaze\.com|upload\.wikimedia\.org)\/[^\s"'<>]+$/.test(String(v ?? '')) ? txt(v, 500) : '');
export const norm = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function limpia(x) {
  if (typeof x?.t !== 'string' || !x.t.trim() || !['s', 'p'].includes(x.k) || !/^[a-z0-9][\w.-]{0,140}$/.test(x.id || '')) return null;
  const f = x.fa && typeof x.fa === 'object' ? { n: num(x.fa.n), v: num(x.fa.v), f: /^\d+$/.test(x.fa.f || '') ? x.fa.f : '', at: dia(x.fa.at) } : null, img = cartel(x.img);
  const en = (Array.isArray(x.alq?.en) ? x.alq.en : []).filter(p => TIENDAS.includes(p)), eur = num(x.alq?.eur);
  return { id: x.id, t: txt(x.t, 140), k: x.k, y: num(x.y), pl: txt(x.pl, 12), min: num(x.min), g: (Array.isArray(x.g) ? x.g : []).slice(0, 5).map(g => txt(g, 30)), s: txt(x.s, 260), d: dia(x.d), temp: txt(x.temp, 40), w: num(x.w) ?? 2, url: web(x.url), v: dia(x.v), ...(en.length ? { alq: { en, eur: eur > 0 && eur < 100 ? eur : null } } : {}), ...(f ? { fa: f } : {}), ...(img ? { img } : {}) };
}

/* De lo que guarda el artefacto a lo que lee la app. antes: lo publicado la última vez, si lo hay */
export function prepara({ novedades: n, fa = {}, car = {}, cat = [], antes = null, en = new Date().toISOString() }) {
  if (!Array.isArray(n?.items) || !dia(n.at)) throw Error('no hay novedades que publicar');
  if (antes?.at > n.at) throw Error(`ya hay publicadas unas más recientes, del ${antes.at}`);
  const items = n.items.slice(0, 100).map(i => { const q = cat.find(y => y.k === i?.k && norm(y.t) === norm(i?.t)), id = q ? q.id : norm(i?.t).slice(0, 110) + '.' + i?.k; return limpia({ ...i, id, fa: fa[id], img: car[id]?.u || car[id]?.f }); }).filter(Boolean);
  if (!items.length) throw Error('ningún título está bien escrito');
  return { en, at: n.at, fuentes: (Array.isArray(n.fuentes) ? n.fuentes : []).map(web).filter(Boolean).slice(0, 12), items };
}
export const escribe = d => `{"en":${JSON.stringify(d.en)},"at":${JSON.stringify(d.at)},"fuentes":${JSON.stringify(d.fuentes)},"items":[\n${d.items.map(x => JSON.stringify(x)).join(',\n')}\n]}\n`;   // un título por línea

async function publica([ajustes, faF, carF]) {
  if (!carF) throw Error('uso: node nocturna/publica.mjs AJUSTES FA CAR');
  const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), REF = 'refs/remotes/origin/' + RAMA;
  const git = (a, input) => execFileSync('git', ['-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com', ...a], { cwd: REPO, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C' } }).trim();
  const lee = f => { const o = {}; for (const l of fs.readFileSync(f, 'utf8').split('\n')) { try { const d = JSON.parse(l); if (d.id && d.data) o[d.id] = d.data; } catch { /* el aviso que encabeza el archivo */ } } return o; };
  const trae = () => { try { git(['fetch', '-q', 'origin', `+refs/heads/${RAMA}:${REF}`]); } catch (e) { if (/couldn't find remote ref/.test(e.stderr)) return [null, null]; throw e; } return [git(['rev-parse', REF]), JSON.parse(git(['show', REF + ':novedades.json']))]; };
  const datos = { novedades: lee(ajustes).novedades, fa: lee(faF), car: lee(carF), cat: JSON.parse(fs.readFileSync(path.join(REPO, 'catalogo.json'), 'utf8')) };
  for (let i = 0; ; i++) {
    try {
      const [padre, antes] = trae(), d = prepara({ ...datos, antes }), pon = t => git(['hash-object', '-w', '--stdin'], t);
      const arbol = git(['mktree'], `100644 blob ${pon('# Novedades\n\nLo que la búsqueda de cada noche encuentra para [Qué veo hoy](https://lvanaclocha.github.io/que-veo-hoy/). La app lee `novedades.json` al abrirse.\n')}\tREADME.md\n100644 blob ${pon(escribe(d))}\tnovedades.json\n`);
      git(['push', '-q', 'origin', `${git(['commit-tree', arbol, ...(padre ? ['-p', padre] : []), '-m', 'Novedades del ' + d.at + (process.env.PIE ? '\n\n' + process.env.PIE : '')])}:refs/heads/${RAMA}`]);
      return { ok: true, titulos: d.items.length, alquiler: d.items.filter(x => x.alq).length, conNota: d.items.filter(x => x.fa?.n).length, conCartel: d.items.filter(x => x.img).length, at: d.at };
    } catch (e) { if (!e.stderr || i === 4) throw e; await new Promise(k => setTimeout(k, 2000 * 2 ** i)); }     // fallo de git o de red: se repite; de datos, no
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) publica(process.argv.slice(2)).then(r => console.log(JSON.stringify(r)), e => { console.log('NO SE HA PUBLICADO: ' + (e.stderr || e.message).trim()); process.exit(1); });

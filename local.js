'use strict';
/* Lo propio de la app instalada: instalación, bienvenida, archivo de datos, novedades y compartir */
(() => {
  const CASA = 'https://lvanaclocha.github.io/que-veo-hoy/', BUZON = 'https://que-veo-hoy-n0lj.netlify.app/api/novedades';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const uno = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
  navigator.storage?.persist?.().catch(() => { });

  /* En iPhone y iPad, lo guardado en Safari no pasa a la app: primero se instala */
  let abierta, empezada; const enMarcha = Promise.all([new Promise(s => abierta = s), new Promise(s => empezada = s)]);   // hasta entonces no se baja ningún cartel
  if (!ios || instalada) abierta(); else {
    document.body.classList.add('sin-instalar'); $('#instalar').hidden = false;
    $('#aqui').onclick = () => { document.body.classList.remove('sin-instalar'); $('#instalar').hidden = true; abierta(); };
  }

  /* Cargar archivo */
  const arch = $('#archivo'), msg = $('#datmsg'), pide = () => arch.click();
  const estado = t => { msg.textContent = t; $('#primsg').textContent = t; if ($('#mudcopia')) { $('#mudmsg').textContent = t; $('#mudcopia').textContent = $('#copia').textContent; } };
  for (const b of ['#importar', '#pricarga']) $(b).onclick = pide;
  arch.onchange = async () => {
    const f = arch.files[0]; if (!f) return; estado('Cargando. Puede tardar unos segundos…');
    try {
      const r = await DATOS.carga(await f.text());
      const p = [r.titulos && uno(r.titulos, 'título', 'títulos'), r.nov && 'las novedades', r.car && uno(r.car, 'carátula', 'carátulas')].filter(Boolean);
      try { sessionStorage.setItem('cargado', p.length ? 'Cargado: ' + lista(p) + '.' : 'Ya lo tenías todo al día.'); } catch { }
      await Promise.race([navigator.serviceWorker?.ready, new Promise(s => setTimeout(s, 4000))]);
      location.hash = '#hoy'; location.reload();
    } catch (e) { console.warn(e); estado(e?.name === 'QuotaExceededError' ? 'No queda espacio en el dispositivo para guardar esto.' : e.message || 'No se ha podido cargar el archivo.'); }
    arch.value = '';
  };
  try { const m = sessionStorage.getItem('cargado'); if (m) { sessionStorage.removeItem('cargado'); toast(m); } } catch { }

  /* Guardar copia: primero se prepara y luego se comparte, porque iOS exige que compartir salga de un toque */
  const cop = $('#copia'); let lista_ = null;
  cop.onclick = async () => {
    if (!lista_) {
      cop.disabled = true; estado('Preparando la copia…');
      try { lista_ = new File([await DATOS.vuelca()], `que-veo-hoy-${hoy()}.json`, { type: 'application/json' }); cop.textContent = 'Guardar la copia'; estado(`Copia lista (${Math.max(1, Math.round(lista_.size / 1e6))} MB). Pulsa «Guardar la copia» y elige «Guardar en Archivos» o AirDrop.`); }
      catch (e) { console.warn(e); estado('No se ha podido preparar la copia. Vuelve a intentarlo.'); } finally { cop.disabled = false; } return;
    }
    const f = lista_, fin = t => { lista_ = null; cop.textContent = 'Preparar una copia'; estado(t); };
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return fin('Copia guardada.'); } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); fin('Copia descargada.');
  };

  /* Carteles: TVmaze de tres en tres; Wikipedia de uno en uno y con pausa. Si alguna pide parar (429), se sigue más tarde */
  const conSW = new Promise(s => { const w = navigator.serviceWorker; if (!w || w.controller) return s(); w.addEventListener('controllerchange', () => s(), { once: true }); setTimeout(s, 8000); });   // sin él, /car/ID todavía no responde
  let turnoWiki = Promise.resolve();
  const alDia = id => {            // la ficha abierta en la ronda cambia el dibujo por el cartel en cuanto llega
    const c = $('#dc .rq .cartel'), x = info(id); if (!c || c.dataset.car || !x || $('#dc .rq h3')?.textContent !== x.t) return; c.outerHTML = cartel(x);
  };
  const freno = {}, pausa = ms => new Promise(s => setTimeout(s, ms));
  async function bajaCarteles(l) {
    let n = 0; const uno = async (cola, casa, ms) => {
      while (cola.length && !(freno[casa] > Date.now())) {
        const c = cola.shift();
        try { await DATOS.baja(c); n++; if (!S.car.has(c[0])) S.car.set(c[0], {}); alDia(c[0]); if (n === 6 || n % 40 === 0) await DATOS.avisa('car'); }
        catch (e) { console.warn('cartel', c[0], e.message); if (!(+e.message >= 400 && +e.message < 429)) freno[casa] = Date.now() + 20 * 60e3; }
        if (ms) await pausa(ms);
      }
    };
    const wiki = l.filter(c => c[1].includes('//upload.wikimedia.org/')), tv = l.filter(c => !wiki.includes(c));
    await Promise.all([uno(tv, 'tv'), uno(tv, 'tv'), uno(tv, 'tv'), turnoWiki = turnoWiki.then(() => uno(wiki, 'wiki', 1500))]);
    if (n) await DATOS.avisa('car');
  }

  /* Novedades de cada noche: se miran al abrir, al volver a la app y con el botón */
  let ultimaVez = 0, enCurso = null;
  const trae = () => enCurso ||= (async () => {
    try {
      await listo; ultimaVez = Date.now();
      const res = await fetch(BUZON, { cache: 'no-store' }); if (!res.ok) throw Error('buzón ' + res.status);
      const r = await DATOS.recibe(await res.json(), x => casar(limpia({ ...x, id: '' })).id); if (!r) return null;
      if (r.cambio) { if (!S.modo) S.picks = [null, null, null]; await DATOS.avisa('fa'); await DATOS.avisa('ajustes'); }
      if (r.carteles.length) enMarcha.then(() => conSW).then(() => bajaCarteles(r.carteles)).catch(e => console.warn(e));      // sin hacer esperar al botón
      return r;
    } finally { enCurso = null; }
  })();
  trae().catch(() => { });         // sin conexión se queda con lo que ya tenía

  /* Notas y carteles del catálogo inicial: quien empieza de cero los recibe la primera vez; quien ya los tiene, nada */
  let sembrando = null;
  const siembra = () => sembrando ||= (async () => {
    try {
      await listo; const r = await DATOS.siembra(await (await fetch('base.json')).json()); if (r.notas) await DATOS.avisa('fa');
      if (!r.carteles.length) return; await enMarcha; await conSW;
      const ya = new Set(S.picks), va = id => { const x = S.cat.get(id) || {}; return x.w >= 3 && x.y < 2025 && !S.mios.has(id) ? 9 : ya.has(id) ? 8 : x.w || 0; };   // primero lo que enseña la ronda, luego las propuestas
      await bajaCarteles(r.carteles.sort((a, b) => va(b[0]) - va(a[0]) || (hash(a[0]) % 997) - (hash(b[0]) % 997)));
    } finally { sembrando = null; }
  })();
  siembra().catch(() => { });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - ultimaVez > 30 * 60e3) { trae().catch(() => { }); siembra().catch(() => { }); } });
  $('#novbus').onclick = async () => {
    const b = $('#novbus'), m = $('#novmsg'); b.disabled = true; m.textContent = 'Buscando…';
    try { const r = await trae(); m.textContent = r?.nuevos ? (r.nuevos === 1 ? 'Ha llegado un título nuevo.' : `Han llegado ${r.nuevos} títulos nuevos.`) : 'Ya tienes lo último.'; }
    catch (e) { console.warn(e); m.textContent = navigator.onLine ? 'Ahora mismo no puedo consultar las novedades. Prueba en un rato.' : 'Sin conexión. Sigues viendo las últimas que llegaron.'; } finally { b.disabled = false; }
  };

  /* Pedir ideas: compone la petición y la manda con la hoja de compartir al asistente que use cada cual */
  window.pideIdeas = async (q, out) => {
    const t = `Recomiéndame 3 películas o series para hoy. Me apetece: «${q}».\nVivo en España. Solo valen títulos incluidos en la suscripción de: ${activas().map(p => PLS[p]).join(', ')}.${plats().alquiler ? ' Como mucho una puede ser de alquiler, y entonces dime cuánto cuesta.' : ''} Compruébalo en la web y dime en qué plataforma está cada una y su nota en FilmAffinity.\n\nEsto es lo que mi app sabe de mi gusto:\n${gustos()}\n\nNo me propongas nada de esto, porque ya lo he visto o lo he descartado: ${yaNo().slice(0, 300).join('; ') || '(nada todavía)'}.`;
    if (navigator.share) { try { await navigator.share({ text: t }); return out.textContent = 'Si alguna te convence, apúntala en Mis títulos.'; } catch (e) { if (e.name === 'AbortError') return out.textContent = ''; } }
    try { await navigator.clipboard.writeText(t); out.textContent = 'Petición copiada. Pégala en tu asistente.'; } catch { out.innerHTML = '<textarea rows="8" readonly aria-label="Petición para tu asistente"></textarea>'; out.firstChild.value = t; out.firstChild.select(); }
  };

  /* Bienvenida: plataformas, unas pocas notas y listo. Quien traiga una copia, la carga */
  const pri = $('#primera'), eleg = new Set();
  const pintaBienvenida = () => { $('#priplats').innerHTML = Object.entries(PLS).filter(([k]) => !['filmin', 'sky'].includes(k)).map(([k, n]) => `<button data-bp="${k}" aria-pressed="${eleg.has(k)}">${n}</button>`).join(''); $('#priok').disabled = !eleg.size; const f = [...eleg].filter(k => cuantosDe(k) < 20).map(k => PLS[k]); $('#pripocos').textContent = f.length ? `De ${lista(f)} hay pocos títulos por ahora. Cada noche llegan más.` : ''; };
  DATOS.cuantos().then(n => { if (n) return empezada(); document.body.classList.add('sin-datos'); pintaBienvenida(); pri.hidden = false; }).catch(() => { });
  $('#priplats').onclick = e => { const k = e.target.closest('[data-bp]')?.dataset.bp; if (!k) return; eleg.has(k) ? eleg.delete(k) : eleg.add(k); pintaBienvenida(); $(`[data-bp="${k}"]`).focus(); };
  $('#priok').onclick = () => { empezada(); ajusta({ empezado: hoy(), plats: { ...Object.fromEntries(Object.keys(PLS).map(k => [k, eleg.has(k)])), alquiler: $('#prialq input').checked } }); S.picks = [null, null, null]; pinta(); $('#pri1').hidden = true; $('#pri2').hidden = false; $('#pri2 h2').focus(); };
  const finBienvenida = () => { document.body.classList.remove('sin-datos'); pri.hidden = true; scrollTo(0, 0); };
  $('#prironda').onclick = () => { finBienvenida(); $('#ci').hidden = true; ronda(); };
  $('#priluego').onclick = finBienvenida;

  /* Compartir la app: solo el enlace, nunca los datos */
  $('#comparte').onclick = async () => {
    const m = $('#commsg'), url = CASA; m.textContent = '';
    if (navigator.share) { try { return await navigator.share({ title: 'Qué veo hoy', text: 'Una app que te propone qué ver esta noche.', url }); } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); m.textContent = 'Enlace copiado.'; } catch { m.textContent = 'Este es el enlace: ' + url; }
  };

  /* Android y ordenador: el navegador avisa de que se puede instalar */
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); for (const b of document.querySelectorAll('.instala')) { b.hidden = false; b.onclick = async () => { await e.prompt(); for (const o of document.querySelectorAll('.instala')) o.hidden = true; }; } });

  /* La app puede quedarse abierta días: al volver otro día, empieza de nuevo */
  const dia = hoy(); document.addEventListener('visibilitychange', () => { if (!document.hidden && hoy() !== dia && !dlg.open && !lista_) location.reload(); });
})();

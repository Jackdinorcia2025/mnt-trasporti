const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d);
const oggi = () => iso(new Date());
const piu = (g, n) => new Date(Date.parse(g + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const umano = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const fascia = (ora, durata = 1) => `${ora}–${ora + durata}`;

let io, giorno = piu(oggi(), 1), dati = { voci: [], occupate: [] }, clienti = [], sett = {};
const pc = matchMedia('(min-width: 900px)');
const domenica = g => new Date(g + 'T12:00:00Z').getUTCDay() === 0;
if (domenica(giorno)) giorno = piu(giorno, 1);
const lunedi = g => piu(g, -((new Date(g + 'T12:00:00Z').getUTCDay() + 6) % 7));
const breve = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });
const mese = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
// vista scelta dal titolare, ricordata sul dispositivo
let vista = 'giorno';
try { vista = localStorage.getItem('consegne:vista') || 'giorno'; } catch (e) {}
function cambiaVista(v) { vista = v; try { localStorage.setItem('consegne:vista', v); } catch (e) {} }
// prenotazioni dei negozi arrivate dopo l'ultima volta che il titolare le ha segnate come viste
let nuove = [];
const chiaveViste = () => 'consegne:viste:' + io.id;
function vistoFino() {
  let v = null;
  try { v = localStorage.getItem(chiaveViste()); } catch (e) {}
  if (!v) segnaViste(v = new Date().toISOString());
  return v;
}
function segnaViste(fino) { try { localStorage.setItem(chiaveViste(), fino); } catch (e) {} }
const nuova = id => nuove.some(n => n.id === id);
// ogni negozio ha un colore fisso nella vista del titolare
const negozi = () => clienti.filter(c => c.ruolo === 'cliente');
const colore = id => { const i = negozi().findIndex(c => c.id === id); return i < 0 ? 'c-mio' : 'c' + (i % 5); };
const admin = () => io && io.ruolo === 'admin';

function avviso(t) {
  const el = $('#toast'); ($('#foglio').open ? $('#foglio') : document.body).append(el); el.textContent = t; el.classList.add('on');
  clearTimeout(avviso.t); avviso.t = setTimeout(() => el.classList.remove('on'), 4000);
}
async function prova(fn) { try { await fn(); return true; } catch (e) { avviso(e.message); return false; } }

function apri(html) { document.body.append($('#toast')); const d = $('#foglio'); d.innerHTML = html; if (!d.open) d.showModal(); }
function chiudi() { $('#foglio').close(); }

async function carica(silenzioso) {
  const prima = JSON.stringify([sett, nuove]);
  await prova(async () => {
    const giorni = Array.from({ length: 7 }, (_, i) => piu(lunedi(giorno), i));
    const letti = await Promise.all(giorni.map(g => DB.giorno(g)));
    sett = Object.fromEntries(giorni.map((g, i) => [g, letti[i]]));
    dati = sett[giorno];
    nuove = admin() ? await DB.nuove(vistoFino()) : [];
  });
  // il controllo periodico ridisegna solo se è cambiato qualcosa
  if (!silenzioso || JSON.stringify([sett, nuove]) !== prima) disegna();
}

function accesso() {
  $('#app').innerHTML = `<div class="login"><h1><img src="logo.png" alt="MNT Trasporti" width="220"></h1>${DEMO
    ? `<p>Modalità demo: dati finti, salvati solo su questo dispositivo.</p>
       ${DB.utenti.map(u => `<button class="btn" data-demo="${u.id}">Entra come ${esc(u.nome)}</button>`).join('')}`
    : `<form id="login"><input name="email" type="email" placeholder="Email" autocomplete="username" required>
       <input name="password" type="password" placeholder="Password" autocomplete="current-password" required>
       <button class="btn primary">Entra</button></form>`}</div>`;
}

const avvisaCliente = p => L.whatsapp(p.telefono,
  `Buongiorno, sono MNT Trasporti. La sua consegna è prevista ${umano(giorno)} tra le ${p.ora} e le ${p.ora + p.durata}. Grazie.`);

function scheda(p) {
  const chi = clienti.find(c => c.id === p.cliente_id);
  const av = L.avvisi(p);
  if (p.blocco) return `<div class="slot blocco"><b>${fascia(p.ora, p.durata)}</b><div>Non disponibile</div>
    <button class="mini" data-cancella="${p.id}">Sblocca</button></div>`;
  return `<div class="slot presa ${admin() ? colore(p.cliente_id) : 'c-mio'} ${p.fatto ? 'fatto' : ''}"><b>${fascia(p.ora, p.durata)}</b>
    <div class="corpo"><strong>${esc(p.nome)}</strong>${nuova(p.id) ? ' <em class="nuova">Nuova</em>' : ''}<div>${esc(p.indirizzo)} ${esc(p.comune)}</div>
      <div class="sub">${esc(p.articolo)}${p.ritiro ? ' · ritiro usato' : ''}${p.incasso ? ' · incasso: ' + esc(p.incasso) : ''}</div>
      ${p.preferenza ? `<div class="sub">Orario richiesto: ${esc(p.preferenza)}</div>` : ''}
      ${p.note ? `<div class="sub">${esc(p.note)}</div>` : ''}
      ${av.length ? `<div class="warn">⚠ ${esc(av.join(', '))}</div>` : ''}
      ${admin() && chi ? `<div class="sub">Prenotata da ${esc(chi.nome)}</div>` : ''}
      <div class="azioni">
        ${p.telefono ? `<a class="mini" href="tel:${esc(p.telefono.replace(/[^\d+]/g, ''))}">Chiama</a>` : ''}
        ${admin() && avvisaCliente(p) ? `<a class="mini wa" target="_blank" rel="noopener" href="${esc(avvisaCliente(p))}">Avvisa</a>` : ''}
        ${admin() ? `<a class="mini amber" target="_blank" rel="noopener" href="${esc(L.tratte([p])[0].url)}">Naviga</a>
          <button class="mini" data-fatto="${p.id}">${p.fatto ? 'Riapri' : 'Fatta'}</button>
          <button class="mini" data-modifica="${p.id}">Modifica</button>` : ''}
        ${admin() || giorno > oggi() ? `<button class="mini" data-cancella="${p.id}">Annulla</button>` : ''}
      </div></div></div>`;
}

const libero = (h, g = giorno) => `<div class="slot libero"><b>${fascia(h)}</b>
  <button class="prenota" data-prenota="${h}" data-g="${g}">Prenota</button>
  ${admin() ? `<button class="mini" data-blocca="${h}">Blocca</button>` : ''}</div>`;

function blocchiGiornata(occ, voci) {
  const libere = L.ORE.some(h => !occ.has(h)), blocchi = voci.some(v => v.blocco);
  return `<div class="giornata">${libere ? '<button class="mini" data-blocca-giorno>Blocca tutta la giornata</button>' : ''}
    ${blocchi ? '<button class="mini" data-sblocca-giorno>Sblocca la giornata</button>' : ''}</div>`;
}

function giornata() {
  const occ = new Set(dati.occupate);
  const voci = [...dati.voci].sort((a, b) => a.ora - b.ora);
  if (admin()) return blocchiGiornata(occ, voci) + L.ORE.map(h => {
    const p = voci.find(v => v.ora === h);
    return p ? scheda(p) : occ.has(h) ? '' : libero(h);
  }).join('');
  // il cliente vede solo le ore libere, più le proprie prenotazioni
  const liberi = giorno > oggi() ? L.ORE.filter(h => !occ.has(h)) : [];
  return `<h2>Orari liberi</h2>${liberi.map(h => libero(h)).join('') || '<p class="vuoto">Nessun orario prenotabile. Scegli un altro giorno.</p>'}
    ${voci.length ? '<h2>Le tue consegne</h2>' + voci.map(scheda).join('') : ''}`;
}

// tutta la settimana in una tabella (negozi su PC e titolare)
function settimana() {
  const giorni = Object.keys(sett).filter(g => !domenica(g) || sett[g].occupate.length || g === giorno);
  return `<div class="tabella"><table><thead><tr><th><span class="nascosto">Orario</span></th>
    ${giorni.map(g => `<th class="${g === oggi() ? 'oggi' : ''}">${admin()
      ? `<button class="apri-giorno" data-vai="${g}">${esc(breve(g))}</button>` : esc(breve(g))}</th>`).join('')}</tr></thead>
    <tbody>${L.ORE.map(h => `<tr><th>${fascia(h)}</th>${giorni.map(g => {
      const mia = sett[g].voci.find(v => h >= v.ora && h < v.ora + v.durata);
      if (mia) return `<td><button class="mia ${admin() ? colore(mia.cliente_id) : 'c-mio'} ${mia.blocco ? 'bloccata' : ''} ${mia.fatto ? 'fatto' : ''} ${nuova(mia.id) ? 'da-vedere' : ''}" data-apri="${mia.id}" data-g="${g}">
        <strong>${nuova(mia.id) ? '● ' : ''}${esc(mia.blocco ? 'Bloccato' : mia.nome)}</strong><span>${esc(mia.indirizzo)}</span></button></td>`;
      if ((!admin() && g <= oggi()) || sett[g].occupate.includes(h)) return '<td class="chiusa"></td>';
      return `<td><button class="prenota" data-prenota="${h}" data-g="${g}" aria-label="Prenota ${esc(umano(g))}, ${fascia(h)}">Libero</button></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    ${admin() ? legenda() + '<p class="vuoto">Tocca un giorno per aprirlo, oppure un orario.</p>'
      : '<p class="vuoto">Clicca un orario libero per prenotare. Puoi anche trascinare qui il tuo file Excel.</p>'}`;
}

const legenda = () => negozi().length ? `<ul class="legenda">${negozi().map(c => `<li class="${colore(c.id)}">${esc(c.nome)}</li>`).join('')}</ul>` : '';

const daFare = () => dati.voci.filter(p => !p.blocco && !p.fatto).sort((a, b) => a.ora - b.ora);

// ordine del giro: 'orario' (fasce prenotate), 'vicino' o 'lontano' (distanza dalla partenza)
let giroModo = 'orario', partenza = null, daGps = false, calcolo = { chiave: '', ordine: [] };
const cercate = new Map(); // indirizzi già cercati, per non ripetere le richieste
const chiaveGiro = t => [giroModo, partenza && partenza.lat, ...t.map(p => p.id + p.indirizzo + p.comune)].join('|');

function leggiPosizione() {
  return new Promise(ok => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => ok(null), { timeout: 8000 });
  });
}

async function calcolaGiro() {
  const t = daFare(), chiave = chiaveGiro(t);
  if (calcolo.inCorso === chiave) return;
  calcolo = { chiave: '', ordine: [], inCorso: chiave };
  for (const p of t) {
    if (p.lat && p.lon) continue;
    const k = p.indirizzo + '|' + p.comune;
    if (!cercate.has(k)) {
      try { cercate.set(k, await I.posizione(p.indirizzo, p.comune)); } catch (e) { continue; }
      if (cercate.get(k)) DB.modifica(p.id, cercate.get(k)).catch(() => {});
    }
    Object.assign(p, cercate.get(k) || {});
  }
  const trovate = t.filter(p => p.lat && p.lon);
  const ordine = I.ordina(trovate, partenza || I.CENTRO, giroModo).concat(t.filter(p => !(p.lat && p.lon)));
  calcolo = { chiave, ordine: ordine.map(p => p.id) };
  aggiornaGiro();
}

function aggiornaGiro() { document.querySelectorAll('.pannello-giro').forEach(el => { el.innerHTML = contenutoGiro(); }); }
const listaGiro = () => `<div class="pannello-giro">${contenutoGiro()}</div>`;

function contenutoGiro() {
  let t = daFare();
  const scelte = `<div class="modi" role="group" aria-label="Ordine del giro">${[['orario', 'Orario'], ['vicino', 'Vicino → lontano'], ['lontano', 'Lontano → vicino']]
    .map(([m, n]) => `<button type="button" data-modo="${m}" aria-pressed="${m === giroModo}">${n}</button>`).join('')}</div>`;
  if (!t.length) return scelte + '<p class="vuoto">Nessuna consegna da fare in questo giorno.</p>';
  let nota = 'In ordine di orario prenotato.', sposta = false;
  if (giroModo !== 'orario') {
    if (calcolo.chiave !== chiaveGiro(t)) { setTimeout(calcolaGiro); return scelte + '<p class="vuoto">Calcolo il percorso…</p>'; }
    const inOrario = t.map(p => p.id).join();
    t = calcolo.ordine.map(id => t.find(p => p.id === id));
    sposta = t.map(p => p.id).join() !== inOrario;
    nota = `Distanze in linea d'aria, partendo ${daGps ? 'dalla tua posizione' : 'dal centro di Bologna (posizione non disponibile)'}.`;
  }
  return `${scelte}<p class="sub">${nota}</p>
    ${sposta ? '<p class="warn">⚠ Questo ordine non segue gli orari prenotati: avvisa i clienti.</p>' : ''}
    <ol class="giro">${t.map(p => `<li class="${colore(p.cliente_id)}"><b>${fascia(p.ora, p.durata)}</b><span><strong>${esc(p.nome)}</strong>${esc(p.indirizzo)}, ${esc(p.comune)}
      ${giroModo !== 'orario' && !(p.lat && p.lon) ? '<em class="warn">Posizione non trovata: messa in fondo</em>' : ''}</span></li>`).join('')}</ol>
    ${L.tratte(t).map(x => `<a class="btn primary" target="_blank" rel="noopener" href="${esc(x.url)}">Avvia in Google Maps${t.length > 10 ? ` (tappe ${x.da}–${x.a})` : ''}</a>`).join('')}`;
}

function strisciaGiorni() {
  return `<div class="giorni">${Object.keys(sett).map(g => {
    const n = sett[g].voci.filter(p => !p.blocco).length;
    return `<button data-vai="${g}" class="${g === giorno ? 'scelto' : ''}" ${g === giorno ? 'aria-current="date"' : ''}>
      <span>${esc(breve(g))}</span><b>${n || '–'}</b></button>`;
  }).join('')}</div>`;
}

function disegna() {
  const vistaSett = admin() ? vista === 'settimana' : pc.matches;
  const lun = lunedi(giorno);
  const titolo = vistaSett ? `${mese(lun)} – ${mese(piu(lun, 5))}` : umano(giorno);
  const passo = vistaSett ? 7 : 1;
  document.body.className = admin() ? 'titolare' : 'negozio';
  $('#app').innerHTML = `
    <header>
      <img class="marchio" src="logo-barra.png" alt="MNT Trasporti">
      <div class="data-nav"><button class="freccia" data-giorno="-${passo}" aria-label="Indietro">‹</button>
        <label class="data">${esc(titolo)}<input type="date" id="data" value="${giorno}"></label>
        <button class="freccia" data-giorno="${passo}" aria-label="Avanti">›</button></div>
      ${admin() ? `<div class="viste" role="group" aria-label="Vista">${['giorno', 'settimana'].map(v =>
        `<button data-vista="${v}" aria-pressed="${v === vista}">${v === 'giorno' ? 'Giorno' : 'Settimana'}</button>`).join('')}</div>` : ''}
      <div class="azioni-top">
        <label class="btn">Carica Excel<input type="file" id="excel" accept=".xlsx,.xls,.csv" class="nascosto"></label>
        ${admin() && !vistaSett ? '<button class="btn primary solo-stretto" data-giro>Giro del giorno</button>' : ''}
        ${nuove.length ? `<button class="btn avvisi" data-nuove>Nuove: ${nuove.length}</button>` : ''}
        <span class="chi">${esc(io.nome)}</span><button class="mini" data-password>Password</button><button class="mini" data-esci>Esci</button></div>
    </header>
    ${admin() && !vistaSett ? strisciaGiorni() : ''}
    ${admin() && !vistaSett ? `<div class="due"><main>${giornata()}</main><aside><h2>Giro del giorno</h2>${listaGiro()}
        ${legenda()}</aside></div>`
      : `<main>${vistaSett ? settimana() : giornata()}</main>`}`;
}

// separa "Via Roma 12/A" in via e numero civico
function separa(indirizzo) {
  const m = String(indirizzo || '').match(/^(.*?)[\s,]+(\d+\s*(?:[\/-]?\s*[A-Za-z0-9]{1,3})?|snc)$/i);
  return m ? { via: m[1], civico: m[2] } : { via: indirizzo || '', civico: '' };
}

function modulo(ora, p) {
  const v = p || { nome: '', indirizzo: '', comune: 'Bologna', telefono: '', articolo: '', incasso: '', note: '', durata: 1, ora };
  const ind = separa(v.indirizzo);
  const campo = (n, t, extra = '') => `<label>${t}<input name="${n}" value="${esc(v[n])}" ${extra}></label>`;
  const durate = admin() ? [1, 2, 3, 4] : [1, 2];
  apri(`<form id="modulo" data-id="${p ? p.id : ''}">
    <h2>${p ? 'Modifica' : 'Nuova consegna'} · ${esc(umano(giorno))}</h2>
    <label>Inizio<select name="ora">${L.ORE.map(h => `<option value="${h}" ${h === v.ora ? 'selected' : ''}>${h}:00</option>`).join('')}</select></label>
    <label>Durata<select name="durata">${durate.map(d => `<option value="${d}" ${d === v.durata ? 'selected' : ''}>${d} ${d > 1 ? 'ore' : 'ora'}</option>`).join('')}</select></label>
    ${campo('nome', 'Nome del destinatario', 'required maxlength="120"')}
    <label>Comune<input name="comune" list="comuni" value="${esc(/^bo$/i.test(v.comune) ? 'Bologna' : v.comune)}" required maxlength="80" autocomplete="off"></label>
    <datalist id="comuni">${I.COMUNI.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="riga-via">
      <label>Via<input name="via" value="${esc(ind.via)}" required maxlength="180" autocomplete="off" placeholder="Scrivi e scegli"></label>
      <label>Civico<input name="civico" value="${esc(ind.civico)}" required maxlength="12" autocomplete="off"></label>
    </div>
    <div id="suggerimenti" aria-live="polite"></div>
    ${campo('telefono', 'Telefono', 'type="tel" maxlength="40"')}
    ${campo('articolo', 'Articolo', 'maxlength="200"')}
    <label class="check"><input type="checkbox" name="ritiro" ${v.ritiro ? 'checked' : ''}> Ritiro dell'usato</label>
    ${campo('incasso', 'Incasso alla consegna', 'maxlength="60"')}
    ${campo('note', 'Note', 'maxlength="500"')}
    <button class="btn primary">Salva</button><button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
  scelta = null;
}

// suggerimenti delle vie mentre si scrive
let scelta = null, attesa, richiesta = 0;
function suggerisci(f) {
  clearTimeout(attesa);
  const box = f.querySelector('#suggerimenti'), testo = f.via.value.trim(), comune = f.comune.value.trim(), n = ++richiesta;
  box.innerHTML = '';
  if (testo.length < 3 || !comune) return;
  attesa = setTimeout(async () => {
    try {
      const vie = await I.vie(testo, comune);
      if (n !== richiesta || !box.isConnected) return;
      box.innerHTML = vie.length ? vie.map(v => `<button type="button" data-via="${esc(v.nome)}" data-lat="${v.lat}" data-lon="${v.lon}">${esc(v.nome)}</button>`).join('')
        : '<p class="sub">Nessuna via trovata: controlla il comune, oppure scrivila per intero.</p>';
    } catch (e) { if (n === richiesta) box.innerHTML = '<p class="sub">Suggerimenti non disponibili: scrivi la via per intero.</p>'; }
  }, 400);
}

// posizione da salvare: numero civico se il servizio lo trova, altrimenti la via scelta
async function conPosizione(p, prima) {
  p.indirizzo = `${p.via.trim()} ${p.civico.trim()}`;
  delete p.via; delete p.civico;
  if (prima && prima.indirizzo === p.indirizzo && prima.comune === p.comune && prima.lat) return p;
  const trovata = await I.posizione(p.indirizzo, p.comune).catch(() => null);
  return Object.assign(p, trovata || scelta || { lat: null, lon: null });
}

function elencoNuove() {
  apri(`<div><h2>Nuove prenotazioni</h2>
    ${nuove.map(n => `<button class="btn riga-nuova" data-nuova="${n.giorno}">${esc(umano(n.giorno))}, ${fascia(n.ora, n.durata)}: ${esc(n.nome)}</button>`).join('')}
    <button class="btn primary" data-viste>Segna tutte come viste</button><button class="btn" data-chiudi>Chiudi</button></div>`);
}

function moduloPassword() {
  const campo = (n, t, auto) => `<label>${t}<input type="password" name="${n}" autocomplete="${auto}" required ${n === 'attuale' ? '' : 'minlength="8"'}></label>`;
  apri(`<form id="password"><h2>Cambia password</h2>
    ${campo('attuale', 'Password attuale', 'current-password')}
    ${campo('nuova', 'Nuova password (almeno 8 caratteri)', 'new-password')}
    ${campo('ripeti', 'Ripeti la nuova password', 'new-password')}
    <button class="btn primary">Cambia password</button><button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
}

/* ---------- Excel ---------- */
let bozza = null;
async function leggiExcel(file) {
  await prova(async () => {
    const wb = XLSX.read(await file.arrayBuffer());
    const righe = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true });
    const { giorno: g, voci } = L.leggiFoglio(righe);
    if (!voci.length) throw new Error('Nel file non ci sono righe con nome e indirizzo.');
    if (g) giorno = g;
    dati = await DB.giorno(giorno); disegna();
    if (!admin() && giorno <= oggi()) throw new Error('Si prenota solo da domani in poi.');
    bozza = L.assegna(voci, dati.occupate);
    anteprima(!g);
  });
}

function anteprima(senzaData) {
  const occ = new Set(dati.occupate);
  apri(`<form id="importa"><h2>Controlla: ${esc(umano(giorno))}</h2>
    ${senzaData ? '<p class="warn">Nel file non ho trovato la data: uso il giorno selezionato.</p>' : ''}
    ${admin() ? `<label>Per conto di<select name="cliente">${clienti.map(c => `<option value="${c.id}" ${c.id === io.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>` : ''}
    ${bozza.map((r, i) => `<fieldset><strong>${esc(r.nome)}</strong><div>${esc(r.indirizzo)}</div>
      <div class="sub">Richiesto: ${esc(r.preferenza || 'qualsiasi')}</div>
      ${L.avvisi(r).length ? `<div class="warn">⚠ ${esc(L.avvisi(r).join(', '))}</div>` : ''}
      ${r.ora === null ? '<div class="warn">⚠ nessun posto nella fascia richiesta</div>' : ''}
      <select name="o${i}" aria-label="Ora per ${esc(r.nome)}"><option value="">Non importare</option>
      ${L.ORE.filter(h => !occ.has(h)).map(h => `<option value="${h}" ${h === r.ora ? 'selected' : ''}>${fascia(h)}</option>`).join('')}</select></fieldset>`).join('')}
    <button class="btn primary">Prenota</button><button type="button" class="btn" data-chiudi>Annulla</button></form>`);
}

/* ---------- giro ---------- */
function giro() {
  apri(`<div><h2>Giro di ${esc(umano(giorno))}</h2>${listaGiro()}<button class="btn" data-chiudi>Chiudi</button></div>`);
}

/* ---------- eventi ---------- */
async function entrato(u) {
  io = u;
  if (!io) return accesso();
  clienti = admin() ? await DB.clienti() : [];
  await carica();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-demo],[data-esci],[data-giorno],[data-prenota],[data-blocca],[data-cancella],[data-fatto],[data-modifica],[data-giro],[data-chiudi],[data-vai],[data-apri],[data-vista],[data-password],[data-nuove],[data-nuova],[data-viste],[data-blocca-giorno],[data-sblocca-giorno],[data-modo],[data-via]');
  if (!el) return;
  const d = el.dataset;
  const voce = id => dati.voci.find(p => p.id === id);
  if ('demo' in d) return entrato(await DB.entra(d.demo));
  if ('esci' in d) { await DB.esci(); return entrato(null); }
  if ('chiudi' in d) return chiudi();
  if ('via' in d) {
    const f = el.closest('form');
    f.via.value = d.via; scelta = { lat: Number(d.lat), lon: Number(d.lon) };
    f.querySelector('#suggerimenti').innerHTML = ''; richiesta++;
    return f.civico.focus();
  }
  if ('modo' in d) {
    giroModo = d.modo; calcolo = { chiave: '', ordine: [] };
    if (giroModo !== 'orario') { const qui = await leggiPosizione(); daGps = !!qui; partenza = qui; }
    return aggiornaGiro();
  }
  if ('password' in d) return moduloPassword();
  if ('nuove' in d) return elencoNuove();
  if ('nuova' in d) { chiudi(); giorno = d.nuova; cambiaVista('giorno'); return carica(); }
  if ('viste' in d) {
    segnaViste(nuove[nuove.length - 1].creata_il); chiudi(); return carica();
  }
  if ('bloccaGiorno' in d) {
    if (dati.voci.some(v => !v.blocco) && !confirm('Ci sono già consegne in questo giorno: restano confermate. Bloccare le ore libere?')) return;
    const occ = new Set(dati.occupate);
    await prova(() => DB.aggiungi(L.ORE.filter(h => !occ.has(h)).map(h => ({ giorno, ora: h, durata: 1, blocco: true, cliente_id: io.id }))));
    return carica();
  }
  if ('sbloccaGiorno' in d) {
    await prova(async () => { for (const v of dati.voci.filter(v => v.blocco)) await DB.cancella(v.id); });
    return carica();
  }
  if ('giro' in d) return giro();
  if ('giorno' in d) { giorno = piu(giorno, Number(d.giorno)); return carica(); }
  if ('vai' in d) { giorno = d.vai; dati = sett[giorno]; cambiaVista('giorno'); return disegna(); }
  if ('vista' in d) { cambiaVista(d.vista); return disegna(); }
  if (d.g) { giorno = d.g; dati = sett[giorno]; }
  if ('apri' in d) return apri(`<div><h2>${esc(umano(giorno))}</h2>${scheda(voce(d.apri))}<button class="btn" data-chiudi>Chiudi</button></div>`);
  if ('prenota' in d) return modulo(Number(d.prenota));
  if ('modifica' in d) return modulo(null, voce(d.modifica));
  if ('blocca' in d) await prova(() => DB.aggiungi([{ giorno, ora: Number(d.blocca), durata: 1, blocco: true, cliente_id: io.id }]));
  if ('fatto' in d) await prova(() => DB.modifica(d.fatto, { fatto: !voce(d.fatto).fatto }));
  if ('cancella' in d) {
    if (!voce(d.cancella).blocco && !confirm('Annullare questa prenotazione?')) return;
    await prova(() => DB.cancella(d.cancella));
    chiudi();
  }
  carica();
});

document.addEventListener('input', e => {
  const f = e.target.form;
  if (!f || f.id !== 'modulo' || !['via', 'comune'].includes(e.target.name)) return;
  scelta = null; suggerisci(f);
});

document.addEventListener('change', e => {
  if (e.target.id === 'data' && e.target.value) { giorno = e.target.value; carica(); }
  if (e.target.id === 'excel' && e.target.files[0]) leggiExcel(e.target.files[0]);
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'login') return prova(async () => entrato(await DB.entra(v.email, v.password)));
  if (f.id === 'password') {
    if (v.nuova !== v.ripeti) return avviso('Le due nuove password non coincidono.');
    if (await prova(() => DB.password(v.attuale, v.nuova))) { chiudi(); avviso('Password cambiata'); }
    return;
  }
  let ok;
  if (f.id === 'modulo') {
    const p = await conPosizione({ ...v, ora: Number(v.ora), durata: Number(v.durata), ritiro: 'ritiro' in v },
      dati.voci.find(x => x.id === f.dataset.id));
    ok = await prova(() => f.dataset.id ? DB.modifica(f.dataset.id, p) : DB.aggiungi([{ ...p, giorno, cliente_id: io.id }]));
  } else {
    const lista = bozza.map((r, i) => ({ ...r, giorno, durata: 1, ora: v['o' + i] === '' ? null : Number(v['o' + i]), cliente_id: v.cliente || io.id }))
      .filter(r => r.ora !== null);
    if (!lista.length) return avviso('Nessuna riga selezionata.');
    ok = await prova(() => DB.aggiungi(lista)); // tutto o niente
  }
  if (ok) { chiudi(); avviso('Salvato'); }
  carica();
});

// trascinamento del file Excel (PC)
document.addEventListener('dragover', e => { if (io) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (!io) return;
  e.preventDefault();
  if (e.dataTransfer.files[0]) leggiExcel(e.dataTransfer.files[0]);
});
pc.addEventListener('change', () => { if (io) disegna(); });

// aggiorna gli slot quando si torna sull'app
document.addEventListener('visibilitychange', () => { if (!document.hidden && io && !$('#foglio').open) carica(); });

// controlla le nuove prenotazioni ogni 30 secondi, con l'app in primo piano
setInterval(() => { if (io && !document.hidden && !$('#foglio').open) carica(true); }, 30000);

prova(async () => entrato(await DB.sessione())).then(ok => { if (!ok) accesso(); });

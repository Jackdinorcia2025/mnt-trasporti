// versione di questi file: deve essere uguale a versione.json e ai ?v= di index.html
const VERSIONE = '2026-12-23.3';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d);
const oggi = () => iso(new Date());
const piu = (g, n) => new Date(Date.parse(g + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const umano = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const fascia = (ora, durata = 1) => `${ora}–${ora + durata}`;

let io, giorno = piu(oggi(), 1), dati = { voci: [], occupate: [], stato: [] }, clienti = [], sett = {};
const pc = matchMedia('(min-width: 900px)');
const domenica = g => new Date(g + 'T12:00:00Z').getUTCDay() === 0;
// salta i giorni chiusi (domenica e festivi)
const chiuso = g => !L.ore(g).length;
const senzaDomenica = (g, verso = 1) => { while (chiuso(g)) g = piu(g, verso); return g; };
giorno = senzaDomenica(giorno);
const lunedi = g => piu(g, -((new Date(g + 'T12:00:00Z').getUTCDay() + 6) % 7));
const settGiorno = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'short' });
const breve = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });
const mese = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
// vista giorno/settimana, ricordata sul dispositivo
let vista = '';
try { vista = localStorage.getItem('consegne:vista') || ''; } catch (e) {}
// se non ha ancora scelto: i negozi da PC partono dalla settimana, gli altri dal giorno
const vistaAttuale = () => vista || (!admin() && pc.matches ? 'settimana' : 'giorno');
function cambiaVista(v) { vista = v; try { localStorage.setItem('consegne:vista', v); } catch (e) {} }
// prenotazioni dei negozi arrivate dopo l'ultima volta che il titolare le ha segnate come viste
let nuove = [], ricevuti = [], ricevutoId = null, perCliente = null;
const chiaveViste = () => 'consegne:viste:' + io.id;
function vistoFino() {
  let v = null;
  try { v = localStorage.getItem(chiaveViste()); } catch (e) {}
  if (!v) segnaViste(v = new Date().toISOString());
  return v;
}
function segnaViste(fino) { try { localStorage.setItem(chiaveViste(), fino); } catch (e) {} }
const nuova = id => nuove.some(n => n.id === id);
// una consegna modificata dal negozio torna da vedere, anche se era già stata aperta
const chiaveNuova = n => n.modificata_il ? n.id + '|' + n.modificata_il : n.id;
const segnoNuova = p => p.modificata_il ? 'Modificata' : 'Nuova';
// consegne già aperte una per una: il segno "Nuova" si spegne (memorizzato su questo dispositivo)
const chiaveAperte = () => 'consegne:aperte:' + io.id;
function aperte() { try { return JSON.parse(localStorage.getItem(chiaveAperte())) || []; } catch (e) { return []; } }
function segnaAperta(id) {
  try { localStorage.setItem(chiaveAperte(), JSON.stringify([...aperte(), ...nuove.filter(n => n.id === id).map(chiaveNuova)].slice(-500))); } catch (e) {}
  nuove = nuove.filter(n => n.id !== id);
  // aggiorna solo il segno, senza ridisegnare la pagina sotto il dito
  document.querySelectorAll(`[data-id="${id}"] .nuova`).forEach(el => el.remove());
  const b = document.querySelector('[data-nuove]');
  if (b) { if (nuove.length) b.textContent = 'Nuove: ' + nuove.length; else b.remove(); }
}
// ogni negozio ha un colore fisso nella vista del titolare
const negozi = () => clienti.filter(c => c.ruolo === 'cliente');
const colore = id => { const i = negozi().findIndex(c => c.id === id); return i < 0 ? 'c-mio' : 'c' + (i % 10); };
const admin = () => io && io.ruolo === 'admin';

function avviso(t) {
  const el = $('#toast'); ($('#foglio').open ? $('#foglio') : document.body).append(el); el.textContent = t; el.classList.add('on');
  clearTimeout(avviso.t); avviso.t = setTimeout(() => el.classList.remove('on'), 4000);
}
async function prova(fn) { try { await fn(); return true; } catch (e) { avviso(e.message); return false; } }

// ogni finestra ha la X in alto a destra, così non serve scendere fino a "Chiudi"
function apri(html) { document.body.append($('#toast')); const d = $('#foglio'); d.innerHTML = '<button type="button" class="chiudi-x" data-chiudi aria-label="Chiudi">×</button>' + html; if (!d.open) d.showModal(); }
function chiudi() { ricevutoId = null; perCliente = null; $('#foglio').close(); }

async function carica(silenzioso) {
  const prima = JSON.stringify([sett, nuove, ricevuti, DB.offline()]);
  await prova(async () => {
    const giorni = Array.from({ length: 6 }, (_, i) => piu(lunedi(giorno), i));
    const letti = await Promise.all(giorni.map(g => DB.giorno(g)));
    sett = Object.fromEntries(giorni.map((g, i) => [g, letti[i]]));
    dati = sett[giorno];
    nuove = admin() ? (await DB.nuove(vistoFino())).filter(n => !aperte().includes(chiaveNuova(n))) : [];
    ricevuti = admin() ? await DB.ricevuti() : [];
  });
  // il controllo periodico ridisegna solo se è cambiato qualcosa
  if (!silenzioso || JSON.stringify([sett, nuove, ricevuti, DB.offline()]) !== prima) disegna();
}

function accesso() {
  $('#app').innerHTML = `<div class="login"><h1><img src="logo.png" alt="MNT Trasporti" width="220"></h1>${DEMO
    ? `<p>Modalità demo: dati finti, salvati solo su questo dispositivo.</p>
       ${DB.utenti.map(u => `<button class="btn" data-demo="${u.id}">Entra come ${esc(u.nome)}</button>`).join('')}`
    : `<form id="login"><input name="email" type="email" placeholder="Email" autocomplete="username" required>
       <input name="password" type="password" placeholder="Password" autocomplete="current-password" required>
       <button class="btn primary">Entra</button></form>
       <button class="collegamento" data-dimenticata>Password dimenticata?</button>`}</div>`;
}

const avvisaCliente = p => L.whatsapp(p.telefono,
  `Buongiorno, sono MNT Trasporti. La sua consegna è prevista ${umano(giorno)} ${quandoTesto(p)}. Grazie.`);

const icona = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I_CHIAMA = icona('M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2');
const I_AVVISA = icona('M4 20l1.5-4.5A8 8 0 1 1 8.5 18.500z');
const I_NAVIGA = icona('M3 11l18-8-8 18-2-8z');
const I_FATTA = icona('M5 12.500l4.500 4.500L19 7');
const ora2 = h => String(h).padStart(2, '0') + ':00';
const orario = p => p.fascia && !p.confermata && !admin()
  ? `<div class="ora larga"><b>${{ mattina: 'Mattina', pomeriggio: 'Pome\u00adriggio', giornata: 'Giornata' }[p.fascia]}</b></div>`
  : `<div class="ora"><b>${ora2(p.ora)}</b><span>${ora2(p.ora + p.durata)}</span></div>`;

// le dieci fasce del giorno: colore del negozio, grigio se bloccata, vuota se libera
function barra(d, g = giorno) {
  return `<span class="barra" aria-hidden="true">${L.ore(g).map(h => {
    const p = d.voci.find(v => h >= v.ora && h < v.ora + v.durata);
    const tipo = p ? (p.blocco ? 'bloccata' : 'piena ' + (admin() ? colore(p.cliente_id) : 'c-mio') + daDef(p)) : d.occupate.includes(h) ? 'bloccata' : '';
    return `<i class="${tipo}"></i>`;
  }).join('')}</span>`;
}

function riepilogo() {
  const consegne = dati.voci.filter(p => !p.blocco);
  const fatte = consegne.filter(p => p.fatto).length;
  const liberi = L.ore(giorno).filter(h => !dati.occupate.includes(h)).length;
  const n = consegne.length;
  return `<div class="riepilogo"><div><strong>${n} ${n === 1 ? 'consegna' : 'consegne'}</strong>${admin() ? '' : ' tue'}
    <span>${liberi} ${liberi === 1 ? 'orario libero' : 'orari liberi'}${admin() && fatte ? `, ${fatte} ${fatte === 1 ? 'fatta' : 'fatte'}` : ''}</span></div>${barra(dati)}</div>`;
}

// i negozi prenotano, modificano e annullano finché l'ora della consegna non è iniziata, anche in giornata
const passate = g => admin() ? [] : L.ore(g).filter(h => L.passata(g, h));
const modificabile = p => admin() || (!p.fatto && !L.passata(p.giorno, p.ora));

// posti: un'ora precisa o una fascia sono prenotabili se poi ci stanno ancora tutte
function situazione(d, escludi, g) {
  const mia = d.voci.find(v => v.id === escludi);
  const stato = d.stato.filter(r => !mia || r.ora < mia.ora || r.ora >= mia.ora + mia.durata);
  const via = passate(g), ferma = r => !r.mobile || via.includes(r.ora);
  return { fisse: [...via, ...stato.filter(ferma).map(r => r.ora)], mobili: stato.filter(r => !ferma(r)).map(r => r.mobile), prese: [...via, ...stato.map(r => r.ora)] };
}
function oraLibera(d, h, durata = 1, escludi, g = giorno) {
  const { fisse, mobili, prese } = situazione(d, escludi, g);
  const nuove_ = Array.from({ length: durata }, (_, i) => h + i);
  return nuove_.every(x => L.ore(g).includes(x)) && !nuove_.some(x => prese.includes(x)) && L.ciSta([...fisse, ...nuove_], mobili, g);
}
function fasciaLibera(d, f, escludi, g = giorno) {
  const { fisse, mobili } = situazione(d, escludi, g);
  return L.ore(g).length > 0 && L.ciSta(fisse, [...mobili, f], g);
}
// cosa si legge come orario di una consegna
const quandoTesto = (p, g = giorno) => p.fascia && !p.confermata ? L.NOMI[p.fascia].toLowerCase() : `tra le ${p.ora} e le ${p.ora + p.durata}`;

function scheda(p) {
  const chi = clienti.find(c => c.id === p.cliente_id);
  const av = L.avvisi(p);
  if (p.blocco) return `<div class="slot blocco">${orario(p)}<div>Non disponibile</div>
    <button class="mini" data-cancella="${p.id}">Sblocca</button></div>`;
  const dettagli = [p.fascia && ['fascia', L.NOMI[p.fascia] + (p.confermata ? ', orario confermato' : ', orario da confermare')], ...(conPezzi(p) ? p.articoli.map(x => ['', testoPezzi([x])]) : [p.articolo && ['', p.articolo + (p.pollici ? ' ' + p.pollici + '"' : '')]]), p.doppia && p.articolo2 && ['', p.articolo2 + (p.pollici2 ? ' ' + p.pollici2 + '"' : '')], p.doppia && ['doppia', (conPezzi(p) ? totPezzi(p.articoli) : 2) + ' pezzi'], p.montaggio && ['montaggio', 'Montaggio a incasso'], p.ritiro && ['ritiro', 'Ritiro usato'],
    conIncasso(p.incasso) && ['incasso', /^s[iì]$/i.test(p.incasso) ? 'Incasso alla consegna' : 'Incasso: ' + p.incasso],
    p.preferenza && ['', 'Richiesto: ' + p.preferenza]].filter(Boolean);
  return `<div class="slot presa ${admin() ? colore(p.cliente_id) : 'c-mio'}${daDef(p)} ${p.fatto ? 'fatto' : ''}" data-id="${p.id}">${orario(p)}
    <div class="corpo">
      <div class="testa"><strong>${esc(p.nome)}</strong>${nuova(p.id) ? ` <em class="nuova">${segnoNuova(p)}</em>` : ''}${p.fatto ? ' <em class="ok">Consegnata</em>' : ''}
        ${admin() && chi ? `<span class="negozio-nome">${esc(chi.nome)}</span>` : ''}</div>
      <div class="indirizzo">${esc(p.indirizzo)}, ${esc(p.comune)}</div>
      ${dettagli.length ? `<ul class="dettagli">${dettagli.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('')}</ul>` : ''}
      ${p.note ? `<div class="nota">${esc(p.note)}</div>` : ''}
      ${av.length ? `<div class="warn">⚠ ${esc(av.join(', '))}</div>` : ''}
      <div class="azioni">
        ${admin() ? `<a class="mini amber" target="_blank" rel="noopener" href="${esc(L.tratte([p])[0].url)}">${I_NAVIGA}Naviga</a>` : ''}
        ${p.telefono ? `<button type="button" class="mini" data-chiama="${esc(p.telefono)}" data-nome="${esc(p.nome)}">${I_CHIAMA}Chiama</button>` : ''}
        ${admin() && avvisaCliente(p) ? `<a class="mini wa" target="_blank" rel="noopener" href="${esc(avvisaCliente(p))}">${I_AVVISA}Avvisa</a>` : ''}
        ${admin() ? `<button class="mini" data-fatto="${p.id}">${I_FATTA}${p.fatto ? 'Riapri' : 'Fatta'}</button>` : ''}
        <span class="altre">
          ${modificabile(p) ? `<button class="${admin() ? 'testo' : 'mini'}" data-modifica="${p.id}">Modifica</button>` : ''}
          ${modificabile(p) ? `<button class="testo pericolo" data-cancella="${p.id}">Annulla</button>` : ''}
        </span>
      </div></div></div>`;
}

const libero = (h, g = giorno, inPiu = false) => `<div class="slot libero ${inPiu ? 'in-piu' : ''}"><div class="ora"><b>${ora2(h)}</b></div>
  <button class="prenota" data-prenota="${h}" data-g="${g}"><span aria-hidden="true">+</span> Prenota${inPiu ? ' <small>posto in più</small>' : ''}</button>
  ${admin() && inPiu ? `<button class="testo" data-chiudi-posto="${h}">Chiudi il posto</button>` : admin() ? `<button class="testo" data-blocca="${h}">Blocca</button>` : ''}</div>`;

// titolare: un'ora presa da una consegna veloce si può riaprire per una seconda consegna
function oraTitolare(h, voci, occ) {
  const qui = voci.filter(v => v.ora === h);
  if (!qui.length) return occ.has(h) ? '' : libero(h);
  const ex = (dati.extra || []).includes(h);
  const n = voci.filter(v => h >= v.ora && h < v.ora + v.durata).length;
  const fissa = qui.length === 1 && !qui[0].blocco && !L.mobile(qui[0]) && qui[0].durata === 1;
  let html = qui.map(scheda).join('');
  if (ex && n < 2 && !occ.has(h)) html += libero(h, giorno, true);
  else if (!ex && fissa && giorno >= oggi() && L.ore(giorno).includes(h))
    html += `<button class="testo apri-posto" data-apri-posto="${h}">+ Apri un altro posto alle ${h}</button>`;
  return html;
}

function blocchiGiornata(occ, voci) {
  const libere = L.ore(giorno).some(h => !occ.has(h)), blocchi = voci.some(v => v.blocco);
  return `<div class="giornata">${libere ? '<button class="mini" data-blocca-giorno>Blocca tutta la giornata</button>' : ''}
    ${blocchi ? '<button class="mini" data-sblocca-giorno>Sblocca la giornata</button>' : ''}</div>`;
}

function giornata() {
  const occ = new Set(dati.occupate);
  const voci = [...dati.voci].sort((a, b) => a.ora - b.ora);
  if (admin()) return riepilogo() + blocchiGiornata(occ, voci) + L.ore(giorno).map(h => oraTitolare(h, voci, occ)).join('');
  // il cliente vede solo le ore libere, più le proprie prenotazioni
  const liberi = giorno >= oggi() ? L.ore(giorno).filter(h => oraLibera(dati, h)) : [];
  const fasce = giorno >= oggi() ? Object.keys(L.FASCE).filter(f => fasciaLibera(dati, f)) : [];
  return `${riepilogo()}${fasce.length ? `<h2>Senza orario preciso</h2><div class="fasce">${fasce.map(f => `<button class="btn" data-prenota-fascia="${f}">${L.NOMI[f]}</button>`).join('')}</div>` : ''}
    <h2>Orari liberi</h2>${liberi.map(h => libero(h)).join('') || '<p class="vuoto">Nessun orario prenotabile. Scegli un altro giorno.</p>'}
    ${voci.length ? '<h2>Le tue consegne</h2>' + voci.map(scheda).join('') : ''}`;
}

const doppie = (g, h) => sett[g].voci.filter(v => h >= v.ora && h < v.ora + v.durata).length;
// tutta la settimana in una tabella (negozi su PC e titolare)
function settimana() {
  const giorni = Object.keys(sett);
  return `<div class="tabella"><table><thead><tr><th><span class="nascosto">Orario</span></th>
    ${giorni.map(g => { const t = `<span class="gs">${esc(settGiorno(g))}</span><b class="gn">${Number(g.slice(8))}</b>`;
      return `<th class="${g === oggi() ? 'oggi' : ''}">${admin()
      ? `<button class="apri-giorno" data-vai="${g}">${t}</button>` : t}${g === oggi() ? '<small>oggi</small>' : ''}${L.festivo(g) ? `<small class="festa">${esc(L.festivo(g))}</small>` : ''}</th>`; }).join('')}</tr></thead>
    <tbody>${L.ORE.map(h => `<tr><th>${fascia(h)}</th>${giorni.map(g => {
      const mia = sett[g].voci.find(v => h >= v.ora && h < v.ora + v.durata);
      const td = `<td class="${g === oggi() ? 'col-oggi' : ''}${g < oggi() || (!admin() && L.passata(g, h)) ? ' passato' : ''}">`;
      if (!L.ore(g).includes(h)) return `<td class="chiusa fuori ${g === oggi() ? 'col-oggi' : ''}"></td>`;
      if (mia) return `${td}<button class="mia ${admin() ? colore(mia.cliente_id) : 'c-mio'}${daDef(mia)} ${mia.blocco ? 'bloccata' : ''} ${mia.fatto ? 'fatto' : ''} ${nuova(mia.id) ? 'da-vedere' : ''}" data-apri="${mia.id}" data-g="${g}">
        <strong>${nuova(mia.id) ? '● ' : ''}${esc(mia.blocco ? 'Bloccato' : mia.nome)}${admin() && doppie(g, h) > 1 ? ' <i class="piu-uno">+1</i>' : ''}</strong>${admin() && !mia.blocco ? `<em class="neg">${esc(nomeNegozio(mia.cliente_id))}</em>` : ''}<span>${esc(mia.fascia && !mia.confermata ? L.NOMI[mia.fascia] : mia.indirizzo)}</span></button></td>`;
      if (admin() && sett[g].occupate.includes(h)) return `<td class="chiusa ${g === oggi() ? 'col-oggi' : ''}"></td>`;
      if (!admin()) {
        // degli altri negozi si sa solo che l'ora è occupata: nessun nome, nessun indirizzo
        const via = L.passata(g, h);
        if (sett[g].occupate.includes(h) || (!via && !oraLibera(sett[g], h, 1, undefined, g))) return `${td}<span class="stato occupato"><span>Occupato</span></span></td>`;
        if (via) return `${td}</td>`;
      }
      return `${td}<button class="prenota" data-prenota="${h}" data-g="${g}" aria-label="Prenota ${esc(umano(g))}, ${fascia(h)}">+</button></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    ${admin() ? '' : '<p class="chiave-fascia chiave-occupato">Grigio: occupato</p>'}${chiaveFascia}${admin() ? legenda() + '<p class="vuoto">Tocca un giorno per aprirlo, oppure un orario.</p>'
      : '<p class="vuoto">Tocca un + per prenotare: anche per oggi, negli orari non ancora iniziati. Puoi anche trascinare qui il tuo file Excel.</p>'}`;
}

// consegne a fascia senza orario confermato: colore ambra
const daDef = p => L.mobile(p) ? ' a-fascia' : '';
const chiaveFascia = '<p class="chiave-fascia">Giallo: in mattinata, pomeriggio o giornata (orario da confermare)</p>';
const legenda = () => negozi().length ? `<ul class="legenda">${negozi().map(c => `<li class="${colore(c.id)}">${esc(c.nome)}</li>`).join('')}</ul>` : '';

const daFare = () => dati.voci.filter(p => !p.blocco && !p.fatto).sort((a, b) => a.ora - b.ora);

// ordine del giro: 'orario' (fasce prenotate), 'vicino' o 'lontano' (distanza dalla partenza)
let giroModo = 'orario', partenza = null, daGps = false, calcolo = { chiave: '', ordine: [] };
const cercate = new Map(); // indirizzi già cercati, per non ripetere le richieste
const chiaveGiro = t => [giroModo, partenza && partenza.lat, ...t.map(p => p.id + p.indirizzo + p.comune + p.ora + p.fascia + p.confermata)].join('|');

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
  const mobili = t.filter(L.mobile), fisse = t.filter(p => !L.mobile(p)).flatMap(p =>
    Array.from({ length: p.durata }, (_, i) => ({ ...p, ora: p.ora + i })));
  // ore chiuse: blocchi e consegne già fatte
  const chiuse = [...L.ORE.filter(h => !L.ore(giorno).includes(h)),
    ...dati.voci.filter(p => p.blocco || p.fatto).flatMap(p => Array.from({ length: p.durata }, (_, i) => p.ora + i))];
  const orari = I.programma(fisse, mobili, chiuse, partenza || I.CENTRO, giroModo, (h, f) => L.inFascia(h, f, giorno))
    || Object.fromEntries(mobili.map(p => [p.id, p.ora]));
  const oraDi = p => orari[p.id] ?? p.ora;
  calcolo = { chiave, orari, ordine: t.slice().sort((a, b) => oraDi(a) - oraDi(b)).map(p => p.id) };
  aggiornaGiro();
}

function aggiornaGiro() { document.querySelectorAll('.pannello-giro').forEach(el => { el.innerHTML = contenutoGiro(); }); }
const listaGiro = () => `<div class="pannello-giro">${contenutoGiro()}</div>`;

function contenutoGiro() {
  let t = daFare();
  const scelte = `<div class="modi" role="group" aria-label="Ordine del giro">${[['orario', 'Orario'], ['vicino', 'Vicino → lontano'], ['lontano', 'Lontano → vicino']]
    .map(([m, n]) => `<button type="button" data-modo="${m}" aria-pressed="${m === giroModo}">${n}</button>`).join('')}</div>`;
  if (!t.length) return scelte + '<p class="vuoto">Nessuna consegna da fare in questo giorno.</p>';
  let nota = 'In ordine di orario.', orari = {};
  if (giroModo !== 'orario') {
    if (calcolo.chiave !== chiaveGiro(t)) { setTimeout(calcolaGiro); return scelte + '<p class="vuoto">Calcolo il percorso…</p>'; }
    orari = calcolo.orari;
    t = calcolo.ordine.map(id => t.find(p => p.id === id));
    nota = t.some(L.mobile)
      ? `Gli orari precisi restano fermi, le consegne a fascia sono sistemate per fare meno strada. Partenza ${daGps ? 'dalla tua posizione' : 'dal centro di Bologna (posizione non disponibile)'}.`
      : 'Tutte le consegne hanno un orario fisso: il giro segue gli orari.';
  }
  const daConfermare = giroModo !== 'orario' && t.some(L.mobile);
  return `${scelte}<p class="sub">${nota}</p>
    <ol class="giro">${t.map(p => `<li class="${colore(p.cliente_id)}${daDef(p)}"><b>${fascia(orari[p.id] ?? p.ora, p.durata)}</b><span><strong>${esc(p.nome)}</strong><em class="neg">${esc(nomeNegozio(p.cliente_id))}</em>${esc(p.indirizzo)}, ${esc(p.comune)}
      ${L.mobile(p) ? `<em class="sub">${L.NOMI[p.fascia]}, da confermare</em>` : ''}
      ${giroModo !== 'orario' && !(p.lat && p.lon) ? '<em class="warn">Posizione non trovata: distanza non calcolata</em>' : ''}</span></li>`).join('')}</ol>
    ${daConfermare ? '<button type="button" class="btn primary" data-conferma>Conferma orari</button>' : ''}
    ${L.tratte(t).map(x => `<a class="btn primary" target="_blank" rel="noopener" href="${esc(x.url)}">Avvia in Google Maps${t.length > 10 ? ` (tappe ${x.da}–${x.a})` : ''}</a>`).join('')}`;
}

function strisciaGiorni() {
  return `<div class="giorni">${Object.keys(sett).map(g => {
    const n = sett[g].voci.filter(p => !p.blocco).length;
    return `<button data-vai="${g}" class="${g === giorno ? 'scelto' : ''}" ${g === giorno ? 'aria-current="date"' : ''}>
      <span>${esc(breve(g))}</span><b>${n || (L.festivo(g) ? 'festa' : '–')}</b>${barra(sett[g], g)}</button>`;
  }).join('')}</div>`;
}

// menu personale: nome, password, uscita
// installazione come app: Chrome/Android/PC offrono un invito, iPhone si installa a mano da Safari
let invitoInstalla = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); invitoInstalla = e; });
window.addEventListener('appinstalled', () => { invitoInstalla = null; });
const inApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const iPhone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const puoInstallare = () => !inApp() && (!!invitoInstalla || iPhone());
function menuUtente() {
  return `<details class="menu"><summary aria-label="Menu di ${esc(io.nome)}"><span class="avatar" aria-hidden="true">${esc(io.nome.trim().charAt(0).toUpperCase())}</span><span class="chi">${esc(io.nome)}</span></summary>
    <div class="voci"><div class="intesta"><strong>${esc(io.nome)}</strong><span>${admin() ? 'Titolare' : 'Negozio'}</span></div>
      ${puoInstallare() ? '<button data-installa>Installa l\'app</button>' : ''}
      ${admin() ? '<button class="solo-telefono" data-apri-stampa>Stampa / PDF</button><button data-email-negozi>Email dei negozi</button><button data-backup>Copia su Google Calendar</button>' : ''}
      <button data-password>Cambia password</button>
      <button data-esci>Esci</button><small class="versione">Versione ${VERSIONE}</small></div></details>`;
}
const chiudiMenu = () => document.querySelectorAll('.menu[open]').forEach(m => m.removeAttribute('open'));

// senza rete si vede l'ultimo giro scaricato
function bannerRete() {
  if (!DB.offline()) return '';
  const t = DB.ultimo();
  const quando = t ? new Date(t).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const vuoto = dati && dati.senzaDati ? ' Questo giorno non era stato scaricato.' : '';
  return `<div class="senza-rete" role="status">Senza rete: vedi i dati scaricati${quando ? ' ' + esc(quando) : ''}. Per prenotare o modificare serve la connessione.${vuoto}</div>`;
}

function disegna() {
  const vistaSett = vistaAttuale() === 'settimana';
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
      <div class="viste" role="group" aria-label="Vista">${['giorno', 'settimana'].map(v =>
        `<button data-vista="${v}" aria-pressed="${v === vistaAttuale()}">${v === 'giorno' ? 'Giorno' : 'Settimana'}</button>`).join('')}</div>
      <div class="azioni-top">
        <label class="btn">Carica Excel<input type="file" id="excel" accept=".xlsx,.xls,.csv" class="nascosto"></label>
        <button class="btn ${admin() ? 'non-telefono' : ''}" data-apri-stampa>Stampa / PDF</button>
        ${admin() && !vistaSett ? '<button class="btn primary solo-stretto" data-giro>Giro del giorno</button>' : ''}
        ${nuove.length ? `<button class="btn avvisi" data-nuove>Nuove: ${nuove.length}</button>` : ''}
        ${ricevuti.length ? `<button class="btn avvisi" data-ricevuti>Excel email: ${ricevuti.length}</button>` : ''}
        ${menuUtente()}</div>
    </header>
    ${bannerRete()}
    ${admin() && !vistaSett ? strisciaGiorni() : ''}
    ${admin() && !vistaSett ? `<div class="due"><main>${giornata()}</main><aside><h2>Giro del giorno</h2>${listaGiro()}
        ${legenda()}${chiaveFascia}</aside></div>`
      : `<main>${vistaSett ? settimana() : giornata()}</main>`}`;
}

// dal campo "Quando" ai dati salvati
function quandoDati(quando, durata, prima, g = giorno) {
  if (L.FASCE[quando]) return { fascia: quando, confermata: false, durata: 1,
    ora: prima && prima.fascia === quando ? prima.ora : L.limiti(g)[quando][0] };
  const ora = Number(quando), stessa = prima && prima.confermata && prima.ora === ora;
  return { ora, durata: Number(durata), fascia: stessa ? prima.fascia : '', confermata: !!stessa };
}

const ALTRO = '__altro';
// articoli: pulsanti raggruppati per categoria. Ogni tocco aggiunge un pezzo
const IC = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const CATEGORIE = [
  { nome: 'Lavastoviglie', ico: IC('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M8 5.5h.01M11 5.5h.01"/><circle cx="12" cy="14.5" r="3.5"/>'),
    voci: [['LAVASTOVIGLIE LIBERA', 'Libera'], ['LAVASTOVIGLIE A INCASSO', 'A incasso']] },
  { nome: 'Lavatrice', largo: true, ico: IC('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 7h16M7 5h.01"/><circle cx="12" cy="14" r="4"/>'),
    voci: [['LAVATRICE LIBERA', 'Libera'], ['LAVATRICE A INCASSO', 'A incasso']] },
  { nome: 'Frigorifero', ico: IC('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 9h14M8 5v2M8 12v4"/>'),
    voci: [['FRIGO LIBERO', 'Libero'], ['FRIGO A INCASSO', 'A incasso']] },
  { nome: 'Cappa', ico: IC('<path d="M9 3h6v6l5 6H4l5-6z"/><path d="M4 15v3h16v-3"/>'), voci: [['CAPPA', 'Cappa']] },
  { nome: 'Forno e piano cottura', largo: true, ico: IC('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><rect x="7" y="12" width="10" height="5" rx="1"/>'),
    voci: [['FORNO', 'Forno'], ['FORNO + PIANO COTTURA', 'Forno + piano cottura'], ['SOLO PIANO COTTURA', 'Solo piano cottura']] },
  { nome: 'Televisore', largo: true, ico: IC('<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>'),
    voci: [['TV', 'TV'], ['TV A MURO', 'TV a muro']] },
  { nome: 'Cucina', ico: IC('<rect x="3" y="6" width="18" height="14" rx="1.5"/><path d="M3 11h18M9 6v14M15 6v14"/>'), voci: [['CUCINA LIBERA', 'Cucina libera']] }
].sort((a, b) => a.nome.localeCompare(b.nome, 'it'));  // categorie in ordine alfabetico
const ARTICOLI = CATEGORIE.flatMap(c => c.voci.map(v => v[0]));
const POLLICI = [32, 43, 50, 55, 65, 75];
const eTv = a => /^TV\b/.test(a || '');
const conPezzi = p => Array.isArray(p.articoli) && p.articoli.length > 0;
// "TV A MURO" -> "TV a muro"; i nomi fuori elenco (es. da Excel) restano come sono scritti
const nomeArt = a => !ARTICOLI.includes(a) ? a : eTv(a) ? 'TV' + a.slice(2).toLowerCase() : a[0] + a.slice(1).toLowerCase();
// pezzi della consegna: [{ a: articolo, q: quantità, p: pollici (solo TV) }]
function pezziDi(v) {
  if (conPezzi(v)) return v.articoli.map(x => ({ ...x }));
  return [[v.articolo, v.pollici], [v.doppia ? v.articolo2 : '', v.pollici2]].filter(([a]) => a).map(([a, p]) => ({ a, q: 1, p: eTv(a) ? p || null : null }));
}
const totPezzi = l => l.reduce((n, x) => n + (Number(x.q) || 0), 0);
const testoPezzi = l => l.map(x => (x.q > 1 ? x.q + '× ' : '') + x.a + (x.p ? ' ' + x.p + '"' : '')).join(' + ');
function sceltaArticoli(v) {
  const pezzi = pezziDi(v);
  // un articolo già salvato con un nome diverso (es. da Excel) resta scelto e compare in "Altro"
  const vecchi = [...new Set(pezzi.map(x => x.a).filter(a => !ARTICOLI.includes(a)))];
  const cat = vecchi.length ? [...CATEGORIE, { nome: 'Altro', largo: true, ico: IC('<circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/>'), voci: vecchi.map(a => [a, a]) }] : CATEGORIE;
  return `<fieldset class="articoli">
    <legend>Articoli</legend><p class="sub">Tocca un articolo per aggiungerlo. Per più pezzi toccalo ancora, oppure usa <b>+</b> e <b>−</b> qui sotto.</p>
    <input type="hidden" name="articoli" value="${esc(JSON.stringify(pezzi))}">
    <div class="cat-griglia">${cat.map(c => `<div class="cat ${c.largo ? 'largo' : ''}"><div class="cat-testa"><span class="cat-ico">${c.ico}</span>${esc(c.nome)}</div>
      <div class="cat-opz">${c.voci.map(([val, et]) => `<button type="button" class="art" data-art="${esc(val)}" data-et="${esc(et)}">${esc(et)}</button>`).join('')}</div>
      ${c.nome === 'Televisore' ? '<div class="tv-righe"></div>' : ''}</div>`).join('')}</div>
    <div class="art-scelti" aria-live="polite"></div></fieldset>`;
}
const leggiPezzi = f => { try { return JSON.parse(f.articoli.value) || []; } catch (e) { return []; } };
// il primo articolo scelto è nero, gli altri verdi: stesso colore sul pulsante e nel riepilogo
function disegnaScelti(fs, pezzi) {
  const tot = totPezzi(pezzi);
  fs.querySelector('.art-scelti').innerHTML = !pezzi.length ? '<span class="k">Nessun articolo scelto</span>'
    : `<span class="k">${tot} ${tot === 1 ? 'pezzo' : 'pezzi'}</span><div class="tags">${pezzi.map((x, i) => { const n = esc(nomeArt(x.a) + (x.p ? ' ' + x.p + '"' : ''));
      return `<span class="tag ${x.a === pezzi[0].a ? 't1' : 't2'}"><b>${x.q}</b><span class="tag-nome">${n}</span>
        <button type="button" data-art-meno="${i}" aria-label="${x.q > 1 ? 'Un pezzo in meno' : 'Togli'}: ${n}">${x.q > 1 ? '−' : '×'}</button><button type="button" data-art-piu="${i}" aria-label="Un pezzo in più: ${n}">+</button></span>`; }).join('')}</div>
      <button type="button" class="testo pericolo" data-art-svuota>Svuota</button>`;
}
// ridisegna pulsanti, pollici e riepilogo dopo ogni tocco
function aggiornaArticoli(fs) {
  const pezzi = leggiPezzi(fs.form);
  fs.querySelectorAll('[data-art]').forEach(b => {
    const n = totPezzi(pezzi.filter(x => x.a === b.dataset.art));
    b.className = 'art' + (n ? pezzi[0].a === b.dataset.art ? ' on1' : ' on2' : '');
    b.innerHTML = esc(b.dataset.et) + (n ? `<span class="n">${n}</span>` : '');
  });
  // una riga di pollici per ogni TV scelta
  const tv = pezzi.map((x, i) => ({ ...x, i })).filter(x => eTv(x.a));
  fs.querySelector('.tv-righe').innerHTML = tv.map(x => { const suo = x.p && !POLLICI.includes(Number(x.p));
    return `<div class="pollici"><span>${tv.length > 1 ? `<b>${esc(nomeArt(x.a))}</b> ` : ''}Pollici</span>${POLLICI.map(n => `<button type="button" class="pol ${n === Number(x.p) ? 'on' : ''}" data-pol-i="${x.i}" data-val="${n}">${n}</button>`).join('')}
      <button type="button" class="pol" data-pol-altro ${suo ? 'hidden' : ''}>Altro…</button><input type="number" class="pol-altro" data-pol-campo="${x.i}" min="10" max="120" inputmode="numeric" value="${suo ? x.p : ''}" aria-label="Pollici, altro valore" ${suo ? '' : 'hidden'}></div>`; }).join('');
  disegnaScelti(fs, pezzi);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-art],[data-pol-i],[data-pol-altro],[data-art-svuota],[data-art-piu],[data-art-meno]');
  if (!b) return;
  const fs = b.closest('.articoli'), f = fs.form, d = b.dataset;
  if ('polAltro' in d) { b.hidden = true; b.nextElementSibling.hidden = false; return b.nextElementSibling.focus(); }
  let pezzi = leggiPezzi(f);
  const piu1 = x => { if (x.q < 99) x.q++; };
  if ('artSvuota' in d) pezzi = [];
  else if (d.polI !== undefined) { const x = pezzi[d.polI]; x.p = Number(x.p) === Number(d.val) ? null : Number(d.val); }
  else if (d.artPiu !== undefined) piu1(pezzi[d.artPiu]);
  else if (d.artMeno !== undefined) { if (--pezzi[d.artMeno].q < 1) pezzi.splice(d.artMeno, 1); }
  else {
    // le TV restano righe separate, così ognuna ha i suoi pollici
    const uguale = !eTv(d.art) && pezzi.find(x => x.a === d.art);
    if (uguale) piu1(uguale);
    else if (pezzi.length >= 30) return avviso('Troppi articoli in una sola consegna.');
    else pezzi.push({ a: d.art, q: 1, p: null });
  }
  f.articoli.value = JSON.stringify(pezzi);
  aggiornaArticoli(fs);
});
document.addEventListener('input', e => {
  if (!e.target.dataset || e.target.dataset.polCampo === undefined) return;
  const f = e.target.form, pezzi = leggiPezzi(f), x = pezzi[e.target.dataset.polCampo];
  x.p = Number(e.target.value) || null;
  f.articoli.value = JSON.stringify(pezzi);
  e.target.closest('.pollici').querySelectorAll('.pol').forEach(p => p.classList.toggle('on', Number(p.dataset.val) === x.p));
  disegnaScelti(f.querySelector('.articoli'), pezzi);
});
// la cifra già salvata, senza il simbolo; vuota se era segnato solo "SI"
const cifraDi = t => { const n = L.importo(t); return n ? L.euro(n).replace(' €', '') : ''; };
const conIncasso = t => !!t && !/^\s*(no|0)?\s*$/i.test(t);

// riconosce il comune anche se scritto in maiuscolo o come "BO"
const comuneNoto = t => /^bo$/i.test(t) ? 'Bologna' : I.COMUNI.find(c => c.toLowerCase() === String(t || '').trim().toLowerCase()) || t;

// separa "Via Roma 12/A" in via e numero civico
function separa(indirizzo) {
  const m = String(indirizzo || '').match(/^(.*?)[\s,]+(\d+\s*(?:[\/-]?\s*[A-Za-z0-9]{1,3})?|snc)$/i);
  return m ? { via: m[1], civico: m[2] } : { via: indirizzo || '', civico: '' };
}

// il titolare sceglie sempre per quale negozio inserisce, così la consegna non finisce a nome suo per sbaglio
const sceltaNegozio = (scelto, nome = 'negozio') => `<label>Negozio<select name="${nome}" required><option value="">Scegli il negozio…</option>
  ${negozi().map(c => `<option value="${c.id}" ${c.id === scelto ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}
  <option value="${io.id}" ${io.id === scelto ? 'selected' : ''}>${esc(io.nome)} (titolare)</option></select></label>`;

// orari e fasce prenotabili nel giorno g; "scelto" resta in elenco anche se l'ora è occupata da questa stessa consegna
function opzioniQuando(d, g, scelto, id) {
  const fasce = Object.keys(L.FASCE).filter(f => fasciaLibera(d, f, id, g) || f === scelto);
  const ore = L.ore(g).filter(h => oraLibera(d, h, 1, id, g) || h === scelto);
  if (!fasce.length && !ore.length) return '<option value="">Nessun orario libero in questo giorno</option>';
  return `${scelto === '' ? '<option value="">Scegli l\'orario…</option>' : ''}
      <optgroup label="Senza orario preciso">${fasce.map(f => `<option value="${f}" ${f === scelto ? 'selected' : ''}>${L.NOMI[f]}${f === 'giornata' ? '' : ` (${L.limiti(g)[f].join('–')})`}</option>`).join('')}</optgroup>
      <optgroup label="Orario preciso">${ore.map(h => `<option value="${h}" ${h === scelto ? 'selected' : ''}>${h}:00</option>`).join('')}</optgroup>`;
}
const quandoDi = p => p.fascia && !p.confermata ? p.fascia : p.ora;
// spostamento a un altro giorno: ricarica gli orari liberi di quel giorno
async function cambiaGiorno(f) {
  const campo = f.data_consegna, g = campo.value, p = dati.voci.find(x => x.id === f.dataset.id), n = f.dataset.volta = String(Number(f.dataset.volta || 0) + 1);
  const torna = t => { campo.value = f.dataset.del; avviso(t); };
  if (!g) return torna('Scegli un giorno.');
  if (chiuso(g)) return torna('Quel giorno è chiuso (domenica o festivo): scegline un altro.');
  if (!admin() && g < oggi()) return torna('Quel giorno è già passato: scegline un altro.');
  const salva = f.querySelector('.primary'), prima = f.quando.value;
  salva.disabled = true;
  await prova(async () => {
    const d = g === giorno ? dati : await DB.giorno(g);
    if (n !== f.dataset.volta) return;   // nel frattempo è stato scelto un altro giorno
    if (DB.offline()) throw new Error('Sei senza rete: per cambiare giorno serve la connessione.');
    f.dataset.del = g;
    f.quando.innerHTML = opzioniQuando(d, g, g === giorno ? quandoDi(p) : '', p.id);
    // si tiene l'orario di prima, se è libero anche nel nuovo giorno
    if ([...f.quando.options].some(o => o.value === prima)) f.quando.value = prima;
    f.querySelector('.solo-preciso').hidden = !!L.FASCE[f.quando.value];
  });
  if (n === f.dataset.volta) { campo.value = f.dataset.del; salva.disabled = false; }
}

function modulo(ora, p) {
  if (DB.offline()) return avviso('Sei senza rete: per prenotare serve la connessione.');
  const v = p || { nome: '', indirizzo: '', comune: '', telefono: '', articolo: '', incasso: '', note: '', durata: 1, ora };
  const ind = separa(v.indirizzo);
  const altro = !!String(v.comune || '').trim() && !I.COMUNI.includes(comuneNoto(v.comune));
  const campo = (n, t, extra = '') => `<label>${t}<input name="${n}" value="${esc(v[n])}" ${extra}></label>`;
  const durate = admin() ? [1, 2, 3, 4] : [1, 2];
  if (!durate.includes(v.durata)) durate.push(v.durata);   // durata già data dal titolare: resta com'è
  const scelto = p ? quandoDi(p) : ora ?? '';
  const id = p ? p.id : undefined;
  apri(`<form id="modulo" data-id="${p ? p.id : ''}" data-quando="${esc(scelto)}" data-del="${giorno}">
    <h2>${p ? 'Modifica' : 'Nuova consegna'} · ${esc(umano(giorno))}</h2>
    ${admin() ? sceltaNegozio(p ? p.cliente_id : '') : ''}
    ${p ? `<label>Giorno<input type="date" name="data_consegna" value="${giorno}" ${admin() ? '' : `min="${oggi()}"`} required></label>` : ''}
    <label>Quando<select name="quando" required>${opzioniQuando(dati, giorno, scelto, id)}</select></label>
    <label class="solo-preciso" ${L.FASCE[scelto] ? 'hidden' : ''}>Durata<select name="durata">${durate.map(d => `<option value="${d}" ${d === v.durata ? 'selected' : ''}>${d} ${d > 1 ? 'ore' : 'ora'}</option>`).join('')}</select></label>
    ${campo('nome', 'Nome del destinatario', 'required maxlength="120"')}
    <label>Comune<select name="comune" required><option value="">Scegli…</option>
      ${I.COMUNI.map(c => `<option value="${esc(c)}" ${c === comuneNoto(v.comune) ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      <option value="${ALTRO}" ${altro ? 'selected' : ''}>Altro comune…</option>
    </select></label>
    <label class="solo-altro" ${altro ? '' : 'hidden'}>Nome del comune<input name="comune_altro" value="${esc(altro ? v.comune : '')}" maxlength="80" autocomplete="off" ${altro ? 'required' : ''}></label>
    <div class="riga-via">
      <label>Via<input name="via" value="${esc(ind.via)}" required maxlength="180" autocomplete="off" placeholder="Scrivi e scegli"></label>
      <label>Civico<input name="civico" value="${esc(ind.civico)}" required maxlength="12" autocomplete="off"></label>
    </div>
    <div id="suggerimenti" aria-live="polite"></div>
    ${campo('telefono', 'Telefono (obbligatorio)', 'type="tel" maxlength="40" required minlength="6" inputmode="tel" autocomplete="off"')}
    ${sceltaArticoli(v)}
    <label class="check"><input type="checkbox" name="montaggio" ${v.montaggio ? 'checked' : ''}> Montaggio a incasso</label>
    <label class="check"><input type="checkbox" name="ritiro" ${v.ritiro ? 'checked' : ''}> Ritiro dell'usato</label>
    <label class="check"><input type="checkbox" name="incasso" ${conIncasso(v.incasso) ? 'checked' : ''}> Incasso alla consegna</label>
    <label class="solo-incasso" ${conIncasso(v.incasso) ? '' : 'hidden'}>Cifra da incassare in euro (obbligatoria)<input name="cifra" value="${esc(cifraDi(v.incasso))}" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Es. 450,00" ${conIncasso(v.incasso) ? 'required' : ''}></label>
    <label>Note<textarea name="note" rows="3" maxlength="500" placeholder="Es. piano, ascensore, citofono, cosa sapere prima di arrivare">${esc(v.note)}</textarea></label>
    <button class="btn primary">${p ? 'Salva le modifiche' : 'Salva'}</button><button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
  aggiornaArticoli($('#modulo .articoli'));
  scelta = null;
}

// comune scelto nel modulo (dalla tendina o scritto a mano)
const comuneForm = f => (f.comune.value === ALTRO ? f.comune_altro.value : f.comune.value).trim();

// suggerimenti delle vie mentre si scrive
let scelta = null, attesa, richiesta = 0;
function suggerisci(f) {
  clearTimeout(attesa);
  const box = f.querySelector('#suggerimenti'), testo = f.via.value.trim(), comune = comuneForm(f), n = ++richiesta;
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
  apri(`<div><h2>Prenotazioni nuove o modificate</h2>
    ${nuove.map(n => `<button class="btn riga-nuova" data-nuova="${n.giorno}" data-quale="${n.id}">${esc(umano(n.giorno))}, ${fascia(n.ora, n.durata)}: ${esc(n.nome)} <small>· ${esc(nomeNegozio(n.cliente_id))}${n.modificata_il ? ' · modificata' : ''}</small></button>`).join('')}
    <button class="btn primary" data-viste>Segna tutte come viste</button><button class="btn" data-chiudi>Chiudi</button></div>`);
}

/* ---------- Excel ricevuti per email ---------- */
const nomeNegozio = id => (clienti.find(c => c.id === id) || {}).nome || 'Mittente sconosciuto';
function elencoRicevuti() {
  apri(`<div><h2>Excel ricevuti via email</h2>
    ${ricevuti.length ? ricevuti.map(r => `<div class="riga-ric"><button class="btn riga-nuova" data-apri-ricevuto="${r.id}">${esc(nomeNegozio(r.cliente_id))}: ${esc(r.nome_file)}<small> · ${esc(new Date(r.ricevuto_il).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</small></button>
      <button class="testo" data-scarta-ricevuto="${r.id}">Scarta</button></div>`).join('') : '<p>Nessun Excel da controllare.</p>'}
    <p class="sub">Aprendo un file vedi l'anteprima: nulla viene prenotato finché non premi Prenota.</p>
    <button class="btn" data-chiudi>Chiudi</button></div>`);
}
async function apriRicevuto(id) {
  const r = ricevuti.find(x => x.id === id);
  await prova(async () => {
    const b64 = await DB.ricevutoDati(id);
    if (!b64) throw new Error('Il file non è più disponibile.');
    const wb = XLSX.read(b64, { type: 'base64' });
    ricevutoId = id; perCliente = r && r.cliente_id;
    await analizza(wb);
  });
}
async function moduloEmailNegozi() {
  apri(`<form id="emailnegozi"><h2>Email dei negozi</h2>
    <p class="sub">Scrivi l'indirizzo da cui ogni negozio ti manda l'Excel. Gli Excel da altri indirizzi vengono ignorati.</p>
    ${negozi().map(c => `<label>${esc(c.nome)}<input type="email" name="e_${c.id}" value="${esc(c.email_ordini || '')}" placeholder="email del negozio" autocomplete="off" maxlength="120"></label>`).join('') || '<p>Non ci sono ancora negozi.</p>'}
    <label>Codice per lo script della posta (privato)<input id="codice" readonly value="…"></label>
    <p class="sub">Come attivare la lettura della posta: file GUIDA-EMAIL.md.</p>
    <button class="btn primary">Salva</button><button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
  try { $('#codice').value = await DB.codiceEmail(); }
  catch (e) { $('#codice').value = 'Prima lancia aggiornamento-email.sql su Supabase'; }
}

// copia di sicurezza: uno script nell'account Google del titolare copia le consegne nel suo calendario e in un foglio
let statoBackup = null, testoScript = '';
async function moduloBackup() {
  try {
    statoBackup = await DB.backupStato();
    testoScript = (await (await fetch('backup-calendario.gs', { cache: 'no-store' })).text()).replace('__CODICE__', statoBackup.codice);
  }
  catch (e) { return avviso('Prima lancia aggiornamento-backup.sql su Supabase.'); }
  const email = statoBackup.email || '';
  let u = null; try { u = statoBackup.ultimo && JSON.parse(statoBackup.ultimo); } catch (e) {}
  let info = {}; try { info = u && u.info ? JSON.parse(u.info) : {}; } catch (e) {}
  const vecchia = u && Date.now() - new Date(u.quando) > 30 * 60000;
  const stato = !u ? '<p class="warn">Non ancora attiva: segui i passaggi qui sotto.</p>'
    : `<p class="${vecchia ? 'warn' : 'ok-box'}">${vecchia ? '⚠ Ultima copia' : '✓ Attiva. Ultima copia'}: ${esc(new Date(u.quando).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}
       · ${esc(String(info.consegne ?? '?'))} consegne · account ${esc(u.account)}
       ${email && u.account && u.account.toLowerCase() !== email ? `<br>⚠ Lo script gira su ${esc(u.account)}, non su ${esc(email)}.` : ''}
       ${info.frenato ? '<br>⚠ All\'ultimo giro sono sparite molte consegne insieme: il calendario non è stato toccato.' : ''}
       ${vecchia ? '<br>Lo script non ha girato nell\'ultima mezz\'ora: controlla su script.google.com.' : ''}</p>`;
  const conAccount = url => email ? url + (url.includes('?') ? '&' : '?') + 'authuser=' + encodeURIComponent(email) : url;
  apri(`<form id="backup"><h2>Copia su Google Calendar</h2>
    <p class="sub">Ogni 10 minuti tutte le consegne (cliente, negozio, indirizzo, telefono, articolo, incasso, note) vengono copiate nel calendario <b>MNT Consegne</b> e in un foglio Google, con una copia fissa al giorno. Se l'app si guasta, i dati restano lì.</p>
    ${stato}
    <label>Account Google del titolare<input type="email" name="email" value="${esc(email)}" placeholder="nome@gmail.com" required maxlength="120" autocomplete="email"></label>
    <button class="btn primary">Salva</button>
    ${email ? `<ol class="passi">
      <li><button type="button" class="btn" data-copia-script>1. Copia lo script</button></li>
      <li><a class="btn" target="_blank" rel="noopener" href="${esc(conAccount('https://script.google.com/home/projects/create'))}">2. Apri Google Script</a>
        <span class="sub">Controlla che in alto a destra ci sia ${esc(email)}. Se non si apre un progetto nuovo, premi «Nuovo progetto». Cancella il testo che c'è e incolla (Ctrl+V), poi salva.</span></li>
      <li><span class="sub">3. In alto scegli la funzione <b>attiva</b> e premi <b>Esegui</b>. Google chiede i permessi: scegli l'account, «Avanzate», «Vai a… (non sicuro)», <b>Consenti</b>. È normale: lo script è tuo.</span></li>
      <li><span class="sub">4. Fatto. Riapri questa schermata: deve dire «Attiva».</span></li></ol>
      <a class="btn" target="_blank" rel="noopener" href="${esc(conAccount('https://calendar.google.com/calendar/r'))}">Apri Google Calendar</a>` : '<p class="sub">Scrivi l\'indirizzo e premi Salva per vedere i passaggi.</p>'}
    <button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
}
async function copiaScript() {
  const testo = testoScript;
  try { await navigator.clipboard.writeText(testo); avviso('Script copiato: ora aprilo su Google Script e incollalo.'); }
  catch (e) {
    apri(`<div><h2>Copia lo script</h2><p class="sub">Seleziona tutto il testo (Ctrl+A) e copialo (Ctrl+C).</p>
      <textarea class="script" readonly>${esc(testo)}</textarea><button class="btn" data-backup>Indietro</button></div>`);
    $('textarea.script').select();
  }
}

// Chiama: su un tablet senza SIM il link tel: apre "salva contatto", quindi si offre anche il QR da inquadrare col telefono
function finestraChiama(telefono, nome) {
  const num = telefono.replace(/[^\d+]/g, '');
  let qr = '';
  try { const q = qrcode(0, 'M'); q.addData('tel:' + num); q.make(); qr = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch (e) {}
  apri(`<div class="chiama"><h2>Chiama ${esc(nome)}</h2>
    <p class="numero">${esc(telefono)}</p>
    <a class="btn primary" href="tel:${esc(num)}">${I_CHIAMA}Chiama da questo dispositivo</a>
    ${qr ? `<div class="qr">${qr}</div><p class="sub">Dal tablet senza SIM: inquadra il codice con la fotocamera del telefono e tocca il numero che compare.</p>` : ''}
    <button type="button" class="btn" data-copia-numero="${esc(num)}">Copia numero</button>
    <button type="button" class="btn" data-chiudi>Chiudi</button></div>`);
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
  if (DB.offline()) return avviso('Sei senza rete: per caricare un Excel serve la connessione.');
  ricevutoId = null; perCliente = null;
  await prova(async () => analizza(XLSX.read(await file.arrayBuffer())));
}

async function analizza(wb) {
  {
    const righe = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true });
    const { giorno: g, voci } = L.leggiFoglio(righe);
    if (!voci.length) throw new Error('Nel file non ci sono righe con nome e indirizzo.');
    if (g) giorno = g;
    if (!L.ore(giorno).length) throw new Error('Quel giorno è chiuso (domenica o festivo): scegli un altro giorno.');
    dati = await DB.giorno(giorno); disegna();
    if (!admin() && giorno < oggi()) throw new Error('La data del file è già passata.');
    bozza = L.assegna(voci.map(v => ({ ...v, fascia: L.fasciaDaTesto(v.preferenza) })), [...dati.occupate, ...passate(giorno)], giorno)
      .map(r => ({ ...r, quando: r.fascia || (r.ora === null ? '' : r.ora) }));
    anteprima(!g);
  }
}

const telOk = t => String(t || '').replace(/\D/g, '').length >= 6;
function anteprima(senzaData) {
  const occ = new Set(dati.occupate);
  apri(`<form id="importa"><h2>Controlla: ${esc(umano(giorno))}</h2>
    ${senzaData ? '<p class="warn">Nel file non ho trovato la data: uso il giorno selezionato.</p>' : ''}
    ${admin() ? sceltaNegozio(perCliente || '', 'cliente') : ''}
    ${bozza.map((r, i) => `<fieldset><strong>${esc(r.nome)}</strong><div>${esc(r.indirizzo)}</div>
      <div class="sub">Richiesto: ${esc(r.preferenza || 'qualsiasi')}</div>
      ${L.avvisi(r).length ? `<div class="warn">⚠ ${esc(L.avvisi(r).join(', '))}</div>` : ''}
      ${r.quando === '' ? '<div class="warn">⚠ nessun posto nella fascia richiesta</div>' : ''}
      ${telOk(r.telefono) ? '' : `<label class="tel-manca">Telefono mancante (obbligatorio)<input name="t${i}" type="tel" maxlength="40" inputmode="tel" autocomplete="off" placeholder="Scrivi il numero"></label>`}
      ${r.incasso === 'SI' ? `<label class="tel-manca">Cifra da incassare in euro (obbligatoria)<input name="c${i}" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Es. 450,00"></label>` : conIncasso(r.incasso) ? `<div class="sub">Incasso: ${esc(r.incasso)}</div>` : ''}
      <select name="o${i}" aria-label="Quando per ${esc(r.nome)}"><option value="">Non importare</option>
      ${Object.keys(L.FASCE).filter(f => fasciaLibera(dati, f)).map(f => `<option value="${f}" ${f === r.quando ? 'selected' : ''}>${L.NOMI[f]}</option>`).join('')}
      ${L.ore(giorno).filter(h => oraLibera(dati, h)).map(h => `<option value="${h}" ${h === r.quando ? 'selected' : ''}>${fascia(h)}</option>`).join('')}</select></fieldset>`).join('')}
    <button class="btn primary">Prenota</button><button type="button" class="btn" data-chiudi>Annulla</button></form>`);
}

/* ---------- giro ---------- */
function giro() {
  apri(`<div><h2>Giro di ${esc(umano(giorno))}</h2>${listaGiro()}<button class="btn" data-chiudi>Chiudi</button></div>`);
}

/* ---------- password dimenticata ---------- */
const logo = '<h1><img src="logo.png" alt="MNT Trasporti" width="220"></h1>';
function moduloRecupero() {
  $('#app').innerHTML = `<div class="login">${logo}
    <form id="recupero"><p>Scrivi la tua email: riceverai un link per scegliere una nuova password.</p>
    <input name="email" type="email" placeholder="Email" autocomplete="username" required>
    <button class="btn primary">Invia il link</button></form>
    <button class="collegamento" data-accesso>Torna all'accesso</button></div>`;
}
function moduloNuovaPassword() {
  const campo = (n, t) => `<input type="password" name="${n}" placeholder="${t}" autocomplete="new-password" minlength="8" required>`;
  $('#app').innerHTML = `<div class="login">${logo}
    <form id="scegli"><p>Scegli la nuova password (almeno 8 caratteri).</p>
    ${campo('nuova', 'Nuova password')}${campo('ripeti', 'Ripeti la password')}
    <button class="btn primary">Salva la password</button></form></div>`;
}

/* ---------- eventi ---------- */
async function entrato(u) {
  io = u;
  if (!io) return accesso();
  clienti = admin() ? await DB.clienti() : [];
  // i negozi partono da oggi, se c'è ancora un orario da prenotare; altrimenti dal primo giorno aperto
  if (!admin()) giorno = senzaDomenica(L.ore(oggi()).some(h => !L.passata(oggi(), h)) ? oggi() : piu(oggi(), 1));
  await carica();
}

// il menu si chiude toccando fuori, scegliendo una voce o con Esc
document.addEventListener('click', e => { if (!e.target.closest('.menu summary')) chiudiMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') chiudiMenu(); });

// toccare una consegna nuova la segna come aperta
document.addEventListener('click', e => {
  const s = e.target.closest('.slot.presa[data-id]');
  if (s && nuova(s.dataset.id)) segnaAperta(s.dataset.id);
});

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-demo],[data-esci],[data-giorno],[data-prenota],[data-blocca],[data-cancella],[data-fatto],[data-modifica],[data-giro],[data-ricevuti],[data-apri-ricevuto],[data-scarta-ricevuto],[data-email-negozi],[data-chiudi],[data-vai],[data-apri],[data-vista],[data-password],[data-nuove],[data-nuova],[data-viste],[data-blocca-giorno],[data-sblocca-giorno],[data-modo],[data-via],[data-dimenticata],[data-accesso],[data-prenota-fascia],[data-conferma],[data-installa],[data-backup],[data-copia-script],[data-chiama],[data-copia-numero],[data-apri-posto],[data-chiudi-posto]');
  if (!el) return;
  const d = el.dataset;
  const voce = id => dati.voci.find(p => p.id === id);
  if ('demo' in d) return entrato(await DB.entra(d.demo));
  if ('esci' in d) { await DB.esci(); return entrato(null); }
  if ('chiudi' in d) return chiudi();
  if ('ricevuti' in d) return elencoRicevuti();
  if ('apriRicevuto' in d) return apriRicevuto(d.apriRicevuto);
  if ('scartaRicevuto' in d) {
    if (!confirm('Scartare questo Excel? Il file verrà cancellato.')) return;
    await prova(() => DB.segnaRicevuto(d.scartaRicevuto, 'scartato'));
    await carica(true); return elencoRicevuti();
  }
  if ('emailNegozi' in d) { chiudiMenu(); return moduloEmailNegozi(); }
  if ('backup' in d) { chiudiMenu(); return moduloBackup(); }
  if ('chiama' in d) return finestraChiama(d.chiama, d.nome);
  if ('copiaNumero' in d) {
    try { await navigator.clipboard.writeText(d.copiaNumero); avviso('Numero copiato'); } catch (e) { avviso('Non riesco a copiarlo: ' + d.copiaNumero); }
    return;
  }
  if ('copiaScript' in d) return prova(copiaScript);
  if ('installa' in d) {
    chiudiMenu();
    if (invitoInstalla) { invitoInstalla.prompt(); invitoInstalla = null; return; }
    return avviso('Su iPhone: tocca Condividi in Safari, poi Aggiungi alla schermata Home.');
  }
  if ('prenotaFascia' in d) return modulo(d.prenotaFascia);
  if ('conferma' in d) {
    const orari = daFare().filter(L.mobile).map(p => ({ id: p.id, ora: calcolo.orari[p.id] }));
    if (await prova(() => DB.conferma(orari))) avviso('Orari confermati: ora puoi avvisare i clienti.');
    calcolo = { chiave: '', ordine: [] };
    return carica();
  }
  if ('dimenticata' in d) return moduloRecupero();
  if ('accesso' in d) return accesso();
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
  if ('nuova' in d) {
    chiudi(); giorno = d.nuova; cambiaVista('giorno');
    await carica(); segnaAperta(d.quale);
    const s = document.querySelector(`.slot[data-id="${d.quale}"]`);
    if (s) { s.scrollIntoView({ block: 'center' }); s.classList.add('evidenza'); }
    return;
  }
  if ('viste' in d) {
    segnaViste(nuove.map(n => n.modificata_il || n.creata_il).sort((a, b) => Date.parse(a) - Date.parse(b)).pop()); chiudi(); return carica();
  }
  if ('bloccaGiorno' in d) {
    if (dati.voci.some(v => !v.blocco) && !confirm('Ci sono già consegne in questo giorno: restano confermate. Bloccare le ore libere?')) return;
    const occ = new Set(dati.occupate);
    await prova(() => DB.aggiungi(L.ore(giorno).filter(h => !occ.has(h)).map(h => ({ giorno, ora: h, durata: 1, blocco: true, cliente_id: io.id }))));
    return carica();
  }
  if ('sbloccaGiorno' in d) {
    await prova(async () => { for (const v of dati.voci.filter(v => v.blocco)) await DB.cancella(v.id); });
    return carica();
  }
  if ('giro' in d) return giro();
  if ('giorno' in d) { const n = Number(d.giorno); giorno = senzaDomenica(piu(giorno, n), Math.sign(n)); return carica(); }
  if ('vai' in d) { giorno = d.vai; dati = sett[giorno]; cambiaVista('giorno'); return disegna(); }
  if ('vista' in d) { cambiaVista(d.vista); return disegna(); }
  if (d.g) { giorno = d.g; dati = sett[giorno]; }
  if ('apri' in d && nuova(d.apri)) { segnaAperta(d.apri); disegna(); }
  if ('apri' in d) return apri(`<div><h2>${esc(umano(giorno))}</h2>${scheda(voce(d.apri))}<button class="btn" data-chiudi>Chiudi</button></div>`);
  if ('prenota' in d) return modulo(Number(d.prenota));
  if ('modifica' in d) return modulo(null, voce(d.modifica));
  if ('apriPosto' in d) await prova(() => DB.apriPosto(giorno, Number(d.apriPosto)));
  if ('chiudiPosto' in d) await prova(() => DB.chiudiPosto(giorno, Number(d.chiudiPosto)));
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
  if (!f || f.id !== 'modulo' || !['via', 'comune', 'comune_altro'].includes(e.target.name)) return;
  scelta = null; suggerisci(f);
});

document.addEventListener('change', e => {
  // la durata si sceglie solo con un orario preciso
  if (e.target.name === 'quando') e.target.form.querySelector('.solo-preciso').hidden = !!L.FASCE[e.target.value];
  if (e.target.name === 'data_consegna') return cambiaGiorno(e.target.form);
  if (e.target.name === 'incasso' && e.target.form.id === 'modulo') {
    const f = e.target.form, si = e.target.checked;
    f.querySelector('.solo-incasso').hidden = !si; f.cifra.required = si;
    if (si) f.cifra.focus();
  }
  if (e.target.name === 'comune' && e.target.form.id === 'modulo') {
    const f = e.target.form, a = e.target.value === ALTRO;
    f.querySelector('.solo-altro').hidden = !a; f.comune_altro.required = a;
    if (a) f.comune_altro.focus();
  }
  if (e.target.id === 'data' && e.target.value) { giorno = senzaDomenica(e.target.value); carica(); }
  if (e.target.id === 'excel' && e.target.files[0]) leggiExcel(e.target.files[0]);
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'login') return prova(async () => entrato(await DB.entra(v.email, v.password)));
  if (f.id === 'recupero') {
    if (await prova(() => DB.recupera(v.email.trim()))) {
      accesso(); avviso('Se l\'email è registrata, tra poco arriva il link. Controlla anche lo spam.');
    }
    return;
  }
  if (f.id === 'scegli') {
    if (v.nuova !== v.ripeti) return avviso('Le due password non coincidono.');
    return prova(async () => {
      await DB.nuovaPassword(v.nuova);
      history.replaceState(null, '', location.pathname);
      avviso('Password cambiata');
      await entrato(await DB.sessione());
    });
  }
  if (f.id === 'password') {
    if (v.nuova !== v.ripeti) return avviso('Le due nuove password non coincidono.');
    if (await prova(() => DB.password(v.attuale, v.nuova))) { chiudi(); avviso('Password cambiata'); }
    return;
  }
  if (f.id === 'backup') {
    if (await prova(() => DB.backupStato(v.email.trim()))) { avviso('Indirizzo salvato'); return moduloBackup(); }
    return;
  }
  if (f.id === 'emailnegozi') {
    const cambiati = negozi().filter(c => (v['e_' + c.id] || '').trim().toLowerCase() !== (c.email_ordini || ''));
    if (await prova(async () => { for (const c of cambiati) await DB.impostaEmail(c.id, v['e_' + c.id]); })) {
      clienti = await DB.clienti(); chiudi(); avviso('Email salvate');
    }
    return;
  }
  let ok, fatta = 'Salvato';
  if (f.id === 'modulo') {
    const prima = dati.voci.find(x => x.id === f.dataset.id);
    const { quando, durata, comune_altro, negozio, data_consegna, cifra, ...resto } = v;
    const g = f.dataset.del, spostata = !!prima && g !== giorno;
    if (admin()) { if (!negozio) return avviso('Scegli il negozio.'); resto.cliente_id = negozio; }
    const pezzi = leggiPezzi(f).filter(x => x.q > 0)
      .map(x => ({ a: x.a, q: Math.min(99, Math.round(x.q)), p: eTv(x.a) && x.p >= 10 && x.p <= 120 ? Math.round(x.p) : null }));
    // il testo riassuntivo resta in "articolo", così si legge ovunque (giro, Excel, copia su calendario)
    resto.articoli = pezzi; resto.articolo = testoPezzi(pezzi).slice(0, 200);
    resto.articolo2 = ''; resto.pollici = null; resto.pollici2 = null;
    resto.doppia = totPezzi(pezzi) > 1; resto.montaggio = 'montaggio' in v;
    resto.comune = comuneNoto(comuneForm(f));
    if (!resto.comune) return avviso('Scrivi il nome del comune.');
    if (resto.telefono.replace(/\D/g, '').length < 6) return avviso('Il numero di telefono è obbligatorio.');
    const daIncassare = 'incasso' in v ? L.importo(cifra) : null;
    if ('incasso' in v && !daIncassare) { f.cifra.focus(); return avviso('Scrivi la cifra da incassare, per esempio 450 oppure 450,50.'); }
    // se l'orario non è stato toccato non si rimanda: resta valido anche se il titolare l'ha confermato nel frattempo
    const stessoQuando = prima && !spostata && quando === f.dataset.quando && (L.FASCE[quando] || Number(durata) === prima.durata);
    const p = await conPosizione({ ...resto, ...(stessoQuando ? {} : quandoDati(quando, durata, spostata ? null : prima, g)), ...(spostata ? { giorno: g } : {}), ritiro: 'ritiro' in v,
      incasso: daIncassare ? L.euro(daIncassare) : 'NO' }, prima);
    ok = await prova(() => f.dataset.id ? DB.modifica(f.dataset.id, p) : DB.aggiungi([{ ...p, giorno, cliente_id: admin() ? negozio : io.id }]));
    if (ok && spostata) { giorno = g; fatta = 'Spostata a ' + umano(g); }
  } else {
    const lista = bozza.map(({ quando, ...r }, i) => v['o' + i] === '' ? null
      : { ...r, telefono: telOk(r.telefono) ? r.telefono : String(v['t' + i] || '').trim(), giorno, cliente_id: v.cliente || io.id, ...quandoDati(v['o' + i], 1), ...(r.incasso === 'SI' ? { incasso: L.importo(v['c' + i]) ? L.euro(L.importo(v['c' + i])) : 'SI' } : {}) }).filter(Boolean);
    const senza = lista.find(r => !telOk(r.telefono));
    if (senza) return avviso('Manca il telefono di ' + senza.nome + ': scrivilo, oppure scegli "Non importare".');
    const senzaCifra = lista.find(r => r.incasso === 'SI');
    if (senzaCifra) return avviso('Manca la cifra da incassare per ' + senzaCifra.nome + ': scrivila, per esempio 450 oppure 450,50.');
    if (!lista.length) return avviso('Nessuna riga selezionata.');
    const rid = ricevutoId;
    ok = await prova(() => DB.aggiungi(lista)); // tutto o niente
    if (ok && rid) await prova(() => DB.segnaRicevuto(rid, 'importato'));
  }
  if (ok) { chiudi(); avviso(fatta); }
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
document.addEventListener('visibilitychange', () => { if (!document.hidden && io && !$('#foglio').open && !DB.recupero()) carica(); });

// controlla le nuove prenotazioni ogni 30 secondi, con l'app in primo piano
setInterval(() => { if (io && !document.hidden && !$('#foglio').open && !document.querySelector('.menu[open]') && !DB.recupero()) carica(true); }, 30000);

// un link scaduto o già usato torna indietro con un errore nell'indirizzo
const linkScaduto = /error_code=|error=/.test(location.hash);
prova(async () => {
  const u = await DB.sessione();
  if (DB.recupero()) return moduloNuovaPassword();
  await entrato(u);
  if (linkScaduto) avviso('Il link è scaduto o già usato: richiedine uno nuovo.');
}).then(ok => { if (!ok) accesso(); });

// ---- aggiornamento automatico: se su GitHub c'è una versione nuova, ogni terminale la scarica da solo
// si confronta la versione scritta in questo file, non la prima letta dal server: così se il browser apre una copia vecchia se ne accorge
let aggiornando = false;
async function controllaVersione() {
  if (aggiornando || location.protocol === 'file:') return;
  try {
    const r = await fetch('versione.json?' + Date.now(), { cache: 'no-store' });
    const { v } = await r.json();
    if (!v || v === VERSIONE) return;
    // non interrompe chi sta scrivendo: aspetta che la finestra sia chiusa
    if ($('#foglio').open || document.querySelector('.menu[open]') || DB.recupero()) return;
    // se dopo aver ricaricato la versione è ancora vecchia (GitHub sta pubblicando) si riprova dopo 2 minuti, senza ricaricare di continuo
    const [provata, quando] = (sessionStorage.getItem('consegne:aggiorna') || '').split('|');
    if (provata === v && Date.now() - Number(quando) < 120000) return;
    sessionStorage.setItem('consegne:aggiorna', v + '|' + Date.now());
    aggiornando = true;
    const file = ['./', 'index.html', 'stile.css', 'config.js', 'logica.js', 'indirizzi.js', 'dati.js', 'qrcode.js', 'app.js', 'stampa.js', 'manifest.json'];
    await Promise.all(file.map(f => fetch(f, { cache: 'reload' }).catch(() => {})));
    location.reload();
  } catch (e) { aggiornando = false; /* offline: riprova al prossimo giro */ }
}
controllaVersione();
setInterval(controllaVersione, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) controllaVersione(); });

// uso senza rete: l'app resta salvata sul dispositivo e si apre anche senza segnale
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.addEventListener('online', () => { if (io) carica(true); });
window.addEventListener('offline', () => { if (io) carica(true); });

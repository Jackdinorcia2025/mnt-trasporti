// Stampa e PDF delle giornate di consegna: il negozio ha le sue, il titolare quelle di tutti o di un negozio. Foglio stampato e PDF nascono dagli stessi dati: righeStampa().
const MAX_GIORNI = 62;
const dataLunga = g => new Date(g + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dataCorta = g => g.split('-').reverse().join('/');
const maiuscola = t => t.charAt(0).toUpperCase() + t.slice(1);
const quante = n => `${n} ${n === 1 ? 'consegna' : 'consegne'}`;
const periodoTesto = r => r.da === r.a ? maiuscola(dataLunga(r.da)) : `Dal ${dataCorta(r.da)} al ${dataCorta(r.a)}`;

let resoconto = null, letturaStampa = 0;   // { da, a, voci, titolo, tutti } pronto da stampare

function moduloStampa() {
  if (DB.offline()) return avviso('Sei senza rete: per stampare serve la connessione.');
  const sett_ = vistaAttuale() === 'settimana', lun = lunedi(giorno);
  apri(`<form id="stampaform"><h2>Stampa o salva in PDF</h2>
    <div class="modi due-modi"><button type="button" data-periodo="${giorno}|${giorno}">${esc(maiuscola(breve(giorno)))}</button>
      <button type="button" data-periodo="${lun}|${piu(lun, 5)}">Settimana ${Number(lun.slice(8))}–${Number(piu(lun, 5).slice(8))}</button></div>
    <div class="dal-al"><label>Dal<input type="date" name="da" value="${sett_ ? lun : giorno}" required></label>
      <label>Al<input type="date" name="a" value="${sett_ ? piu(lun, 5) : giorno}" required></label></div>
    ${admin() ? `<label>Negozio<select name="negozio"><option value="">Tutti i negozi</option>
      ${negozi().map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}<option value="${io.id}">${esc(io.nome)} (titolare)</option></select></label>` : ''}
    <p id="stampa-stato" role="status"></p>
    <button type="button" class="btn primary" data-stampa disabled>Stampa</button>
    <button type="button" class="btn" data-pdf disabled>Scarica PDF</button>
    <button type="button" class="btn" data-chiudi>Chiudi</button></form>`);
  leggiPeriodo();
}

// legge le consegne del periodo appena cambiano le date, così i pulsanti rispondono subito
async function leggiPeriodo() {
  const f = $('#stampaform'), da = f.da.value, a = f.a.value, negozio = f.negozio ? f.negozio.value : '', n = ++letturaStampa;
  const stato = f.querySelector('#stampa-stato'), tasti = f.querySelectorAll('[data-stampa],[data-pdf]');
  resoconto = null; tasti.forEach(b => { b.disabled = true; });
  f.querySelectorAll('[data-periodo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.periodo === da + '|' + a));
  if (!da || !a) { stato.textContent = 'Scegli le due date.'; return; }
  if (a < da) { stato.textContent = 'La seconda data viene prima della prima.'; return; }
  if (piu(da, MAX_GIORNI) <= a) { stato.textContent = 'Scegli al massimo due mesi alla volta.'; return; }
  stato.textContent = 'Leggo le consegne…';
  try {
    const voci = await DB.periodo(da, a, negozio);
    if (n !== letturaStampa || !f.isConnected) return;
    stato.textContent = voci.length ? quante(voci.length) + ' da stampare.' : 'Nessuna consegna in questo periodo.';
    if (!voci.length) return;
    const tutti = admin() && !negozio;
    resoconto = { da, a, voci, tutti, titolo: tutti ? 'tutti i negozi' : negozio ? nomeNegozio(negozio) : io.nome }; tasti.forEach(b => { b.disabled = false; });
  } catch (e) { if (n === letturaStampa && f.isConnected) stato.textContent = e.message; }
}

// [{ giorno, righe: [{ quando, nome, telefono, indirizzo, articoli, note }] }], ogni campo è testo (righe separate da \n)
function righeStampa(voci) {
  const giorni = {};
  [...voci].sort((x, y) => x.giorno.localeCompare(y.giorno) || x.ora - y.ora).forEach(p => {
    (giorni[p.giorno] = giorni[p.giorno] || []).push({
      // orario da confermare: il negozio vede solo la fascia, il titolare anche l'ora provvisoria
      quando: (p.fascia && !p.confermata && !admin() ? L.NOMI[p.fascia] : `${ora2(p.ora)}–${ora2(p.ora + p.durata)}`)
        + (p.fascia && !p.confermata && admin() ? `\n${L.NOMI[p.fascia]}, da confermare` : '') + (p.fatto ? '\nConsegnata' : ''),
      negozio: admin() ? nomeNegozio(p.cliente_id) : '', nome: p.nome, telefono: p.telefono || '',
      indirizzo: [p.indirizzo, p.comune].filter(Boolean).join('\n'),
      articoli: pezziDi(p).map(x => (x.q > 1 ? x.q + '× ' : '') + nomeArt(x.a) + (x.p ? ' ' + x.p + '"' : '')).join('\n'),
      // le consegne più vecchie possono avere l'incasso senza la cifra
      incasso: !conIncasso(p.incasso) ? '' : /^s[iì]$/i.test(p.incasso) ? 'Sì (cifra non indicata)' : p.incasso,
      note: [p.montaggio && 'Montaggio a incasso', p.ritiro && 'Ritiro usato',
        p.preferenza && 'Richiesto: ' + p.preferenza, p.note].filter(Boolean).join('\n')
    });
  });
  return Object.entries(giorni).map(([g, righe]) => ({ giorno: g, righe, titolo: `${maiuscola(dataLunga(g))} · ${quante(righe.length)}${totaleIncassi(righe)}` }));
}
// " · incassi 530 €", con l'avviso se di qualche consegna manca la cifra
function totaleIncassi(righe) {
  const con = righe.filter(x => x.incasso), cifre = con.map(x => L.importo(x.incasso)).filter(Boolean), senza = con.length - cifre.length;
  if (!con.length) return '';
  return ' · incassi ' + [cifre.length && L.euro(cifre.reduce((a, b) => a + b, 0)), senza && senza + ' senza cifra'].filter(Boolean).join(' + ');
}
// colonne: titolo, larghezza in mm (l'ultima prende il resto). "Negozio" solo quando si stampano tutti insieme
const colonne = r => r.tutti ? [['Orario', 24], ['Negozio', 24], ['Cliente', 30], ['Indirizzo', 31], ['Articoli', 28], ['Incasso', 22], ['Servizi e note', 27]]
  : [['Orario', 25], ['Cliente', 35], ['Indirizzo', 37], ['Articoli', 34], ['Incasso', 22], ['Servizi e note', 33]];
const nomeFile = r => `Consegne ${r.titolo} ${r.da}${r.a === r.da ? '' : ' - ' + r.a}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
const stampatoIl = () => 'Aggiornato al ' + new Date().toLocaleString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ---------- stampa ---------- */
let titoloPagina = '';
function fineStampa() {
  if (!document.documentElement.classList.contains('in-stampa')) return;
  document.documentElement.classList.remove('in-stampa'); document.title = titoloPagina;
}
async function stampa() {
  const r = resoconto;
  if (!r) return;
  const col = colonne(r);
  let el = $('#stampa');
  if (!el) { el = document.createElement('div'); el.id = 'stampa'; document.body.append(el); }
  el.innerHTML = `<div class="st-testa"><img src="logo-barra.png" alt="MNT Trasporti"><div><h1>Consegne di ${esc(r.titolo)}</h1>
      <p>${esc(periodoTesto(r))} · ${quante(r.voci.length)}</p><p>${esc(stampatoIl())}</p></div></div>
    ${righeStampa(r.voci).map(d => `<table><colgroup>${col.map(c => `<col style="width:${c[1] / 1.86}%">`).join('')}</colgroup><thead><tr><th colspan="${col.length}" class="st-giorno">${esc(d.titolo)}</th></tr>
      <tr>${col.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead>
      <tbody>${d.righe.map(x => `<tr><td><b>${esc(x.quando)}</b></td>${r.tutti ? `<td>${esc(x.negozio)}</td>` : ''}<td><b>${esc(x.nome)}</b>\n${esc(x.telefono)}</td><td>${esc(x.indirizzo)}</td><td>${esc(x.articoli)}</td><td><b>${esc(x.incasso)}</b></td><td>${esc(x.note)}</td></tr>`).join('')}</tbody></table>`).join('')}`;
  await el.querySelector('img').decode().catch(() => {});
  chiudi();
  // il titolo diventa il nome del file se dalla stampa si sceglie "Salva come PDF"
  fineStampa(); titoloPagina = document.title; document.title = nomeFile(r);
  document.documentElement.classList.add('in-stampa');
  window.print();
}
// su iPhone la stampa resta aperta mentre la pagina prosegue: si torna alla vista normale al primo tocco
document.addEventListener('pointerdown', fineStampa);
document.addEventListener('keydown', fineStampa);

/* ---------- PDF ---------- */
// la parte che crea i PDF è pesante: si scarica solo la prima volta che serve
let attesaPdf = null;
const caricaPdf = () => attesaPdf = attesaPdf || new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'pdf.js?v=' + VERSIONE; s.onload = ok;
  s.onerror = () => { attesaPdf = null; s.remove(); no(new Error('Non riesco a preparare il PDF: controlla la connessione e riprova.')); };
  document.head.append(s);
});
// i caratteri del PDF coprono le lingue occidentali: per gli altri si toglie il segno (ș -> s)
const SPECIALI = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' };
const perPdf = t => [...String(t || '')].map(c => /[\n\x20-\x7e\xa0-\xff€‚„…†‡‰Š‹ŒŽ‘’“”•–—™š›œžŸ]/.test(c) ? c
  : SPECIALI[c] || c.normalize('NFD').replace(/[^\x20-\x7e]/g, '')).join('');

async function immagine(src) {
  const img = new Image(); img.src = src; await img.decode();
  return img;
}
async function creaPdf(r) {
  await caricaPdf();
  const doc = new jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12;
  doc.setProperties({ title: nomeFile(r) });
  try { const img = await immagine('logo-barra.png'); doc.addImage(img, 'PNG', M, 10, 16 * img.width / img.height, 16); } catch (e) {}
  const destra = (t, y, dim, stile, colore) => { doc.setFont('helvetica', stile); doc.setFontSize(dim); doc.setTextColor(colore); doc.text(perPdf(t), W - M, y, { align: 'right' }); };
  let titolo = 'Consegne di ' + r.titolo;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  const largo = W - 2 * M - 58;
  if (doc.getTextWidth(perPdf(titolo)) > largo) titolo = doc.splitTextToSize(perPdf(titolo), largo)[0] + '…';
  destra(titolo, 15, 15, 'bold', '#17222E');
  destra(`${periodoTesto(r)} · ${quante(r.voci.length)}`, 21, 10, 'normal', '#17222E');
  destra(stampatoIl(), 26, 8.5, 'normal', '#5A6775');
  let y = 36;
  for (const d of righeStampa(r.voci)) {
    if (y > H - 50) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor('#2F7D27');
    doc.text(perPdf(d.titolo), M, y);
    doc.autoTable({
      startY: y + 2.5, margin: { left: M, right: M, top: 14, bottom: 16 }, theme: 'grid', rowPageBreak: 'avoid',
      head: [colonne(r).map(c => c[0])],
      body: d.righe.map(x => [x.quando, ...(r.tutti ? [x.negozio] : []), x.nome + (x.telefono ? '\n' + x.telefono : ''), x.indirizzo, x.articoli, x.incasso, x.note].map(perPdf)),
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, textColor: '#17222E', lineColor: '#C9D0C5', lineWidth: 0.2, overflow: 'linebreak' },
      headStyles: { fillColor: '#E3F1DC', textColor: '#1E5A18', fontStyle: 'bold' },
      columnStyles: Object.fromEntries(colonne(r).map((c, i) => [i, { cellWidth: c[1], fontStyle: i ? 'normal' : 'bold' }]))
    });
    y = doc.lastAutoTable.finalY + 11;
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor('#5A6775');
    doc.text('MNT Trasporti', M, H - 8); doc.text(`Pagina ${i} di ${n}`, W - M, H - 8, { align: 'right' });
  }
  return doc;
}
async function scaricaPdf(tasto) {
  const r = resoconto;
  if (!r) return;
  tasto.disabled = true; tasto.textContent = 'Preparo il PDF…';
  if (await prova(async () => (await creaPdf(r)).save(nomeFile(r) + '.pdf'))) avviso('PDF pronto: lo trovi tra i file scaricati.');
  tasto.disabled = !resoconto; tasto.textContent = 'Scarica PDF';
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-apri-stampa],[data-periodo],[data-stampa],[data-pdf]');
  if (!el) return;
  if ('apriStampa' in el.dataset) return moduloStampa();
  if ('stampa' in el.dataset) return prova(stampa);
  if ('pdf' in el.dataset) return scaricaPdf(el);
  const f = el.form; [f.da.value, f.a.value] = el.dataset.periodo.split('|');
  leggiPeriodo();
});
document.addEventListener('change', e => { if (e.target.form && e.target.form.id === 'stampaform') leggiPeriodo(); });

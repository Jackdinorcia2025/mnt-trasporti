/**
 * MNT Trasporti - copia di sicurezza delle consegne su Google Calendar e Fogli Google.
 *
 * Va installato nell'account Google del TITOLARE (script.google.com).
 * Ogni 10 minuti legge le consegne dall'app e:
 *  - le copia nel calendario "MNT Consegne", con cliente, negozio, indirizzo, telefono, articolo, incasso e note;
 *  - aggiorna il foglio "MNT Consegne - copia di sicurezza" con tutta la tabella,
 *    più una copia al giorno (si tengono le ultime 30).
 * Se l'app è irraggiungibile o risulta svuotata, il calendario NON viene cancellato.
 * Passaggi: nell'app, menu > "Copia su Google Calendar".
 */

// Il codice viene inserito dall'app quando premi "Copia lo script". Se vedi ancora il testo qui sotto, copialo dall'app.
const CODICE = '__CODICE__';

const SUPABASE_URL = 'https://znqpcwcrfavtymziqqxg.supabase.co';
const SUPABASE_KEY = 'sb_publishable_oTxZT41X8gZvUpq17cZVJg_DMdEDqNq';

const NOME_CALENDARIO = 'MNT Consegne';
const NOME_FOGLIO = 'MNT Consegne - copia di sicurezza';
const FUSO = 'Europe/Rome';
const GIORNI_INDIETRO = 60;       // nel calendario si tengono allineati i giorni da 60 giorni fa in poi
const MAX_PER_GIRO = 120;         // eventi creati o cambiati al massimo per ogni giro (il resto al giro dopo)
const COPIE_GIORNALIERE = 30;

function sincronizza() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const tutte = chiama('backup_dati', { token: CODICE });
    if (!Array.isArray(tutte)) throw new Error('Risposta inattesa dall\'app');
    const consegne = tutte.filter(p => !p.blocco);
    const cal = calendario();
    const esito = allineaCalendario(cal, consegne);
    if (!esito.frenato) salvaFoglio(tutte);   // con il freno tirato non si sovrascrive nemmeno il foglio
    esito.consegne = consegne.length;
    chiama('backup_esito', { token: CODICE, account: Session.getEffectiveUser().getEmail(), info: JSON.stringify(esito) });
    console.log(JSON.stringify(esito));
  } finally {
    lock.releaseLock();
  }
}

function allineaCalendario(cal, consegne) {
  const da = new Date(Date.now() - GIORNI_INDIETRO * 86400000);
  const a = new Date(Date.now() + 400 * 86400000);
  const esistenti = {};
  cal.getEvents(da, a).forEach(e => {
    const id = e.getTag('mnt_id');
    if (!id) return;
    if (esistenti[id]) e.deleteEvent(); else esistenti[id] = e;   // doppioni da un giro interrotto
  });
  const esito = { nuove: 0, cambiate: 0, tolte: 0, rimandate: 0, frenato: false };
  const viste = {};
  let lavori = 0;
  consegne.forEach(p => {
    const inizio = quando(p.giorno, p.ora), fine = quando(p.giorno, p.ora + (p.durata || 1));
    if (fine < da || inizio > a) return;
    viste[p.id] = true;
    const firma = impronta(p);
    const e = esistenti[p.id];
    if (e && e.getTag('mnt_firma') === firma) return;
    if (lavori >= MAX_PER_GIRO) { esito.rimandate++; return; }
    lavori++;
    if (e) { e.deleteEvent(); esito.cambiate++; } else esito.nuove++;
    const ev = cal.createEvent(titolo(p), inizio, fine, { description: descrizione(p), location: [p.indirizzo, p.comune].filter(Boolean).join(', ') });
    ev.setTag('mnt_id', p.id);
    ev.setTag('mnt_firma', firma);
    if (p.fatto) ev.setColor(CalendarApp.EventColor.GRAY);
    else if (p.fascia && !p.confermata) ev.setColor(CalendarApp.EventColor.YELLOW);
  });
  // consegne annullate: si tolgono dal calendario, ma con un freno.
  // Se ne sparirebbero troppe insieme (database svuotato o guasto) non si tocca niente.
  const daTogliere = Object.keys(esistenti).filter(id => !viste[id]);
  const totale = Object.keys(esistenti).length;
  if (daTogliere.length > 5 && daTogliere.length > totale * 0.3) {
    esito.frenato = true;
    console.warn('Spariscono ' + daTogliere.length + ' consegne su ' + totale + ': non cancello nulla dal calendario.');
  } else {
    daTogliere.forEach(id => { esistenti[id].deleteEvent(); esito.tolte++; });
  }
  return esito;
}

const NOMI_FASCIA = { mattina: 'In mattinata', pomeriggio: 'Nel pomeriggio', giornata: 'In giornata' };

function titolo(p) {
  return (p.fatto ? '✓ ' : '') + (p.fascia && !p.confermata ? '[' + NOMI_FASCIA[p.fascia] + '] ' : '') + p.nome + (p.negozio ? ' · ' + p.negozio : '');
}

function descrizione(p) {
  return [
    ['Negozio', p.negozio],
    ['Cliente', p.nome],
    ['Telefono', p.telefono],
    ['Indirizzo', [p.indirizzo, p.comune].filter(Boolean).join(', ')],
    ['Articolo', p.articolo + (p.pollici ? ' ' + p.pollici + '"' : '')],
    ['Doppia (2 pezzi)', p.doppia ? 'Sì' + (p.articolo2 ? ', secondo articolo: ' + p.articolo2 + (p.pollici2 ? ' ' + p.pollici2 + '"' : '') : '') : ''],
    ['Montaggio a incasso', p.montaggio ? 'Sì' : ''],
    ['Ritiro usato', p.ritiro ? 'Sì' : ''],
    ['Incasso alla consegna', p.incasso],
    ['Fascia', p.fascia ? NOMI_FASCIA[p.fascia] + (p.confermata ? ' (orario confermato)' : ' (orario da confermare)') : ''],
    ['Richiesto', p.preferenza],
    ['Note', p.note],
    ['Stato', p.fatto ? 'Consegnata' : 'Da consegnare']
  ].filter(r => r[1]).map(r => r[0] + ': ' + r[1]).join('\n') + '\n\n(copia automatica dall\'app MNT Trasporti)';
}

function impronta(p) {
  const testo = JSON.stringify([titolo(p), descrizione(p), p.giorno, p.ora, p.durata, p.indirizzo, p.comune]);
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, testo, Utilities.Charset.UTF_8));
}

function quando(giorno, ora) {
  return Utilities.parseDate(giorno + ' ' + ora, FUSO, 'yyyy-MM-dd H');
}

function calendario() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('calendario');
  let cal = id && CalendarApp.getCalendarById(id);
  if (!cal) {
    cal = CalendarApp.getCalendarsByName(NOME_CALENDARIO)[0] || CalendarApp.createCalendar(NOME_CALENDARIO, { timeZone: FUSO, color: CalendarApp.Color.GREEN });
    p.setProperty('calendario', cal.getId());
  }
  return cal;
}

const COLONNE = ['giorno', 'ora', 'durata', 'negozio', 'nome', 'telefono', 'indirizzo', 'comune', 'articolo', 'pollici', 'doppia', 'articolo2', 'pollici2', 'montaggio', 'ritiro', 'incasso',
  'note', 'preferenza', 'fascia', 'confermata', 'fatto', 'blocco', 'creata_il', 'id'];

function salvaFoglio(tutte) {
  const p = PropertiesService.getScriptProperties();
  let ss = null;
  try { ss = p.getProperty('foglio') && SpreadsheetApp.openById(p.getProperty('foglio')); } catch (e) { ss = null; }
  if (!ss) { ss = SpreadsheetApp.create(NOME_FOGLIO); p.setProperty('foglio', ss.getId()); }
  const righe = [COLONNE].concat(tutte.map(r => COLONNE.map(c => r[c] === null || r[c] === undefined ? '' : r[c])));
  const scrivi = sh => {
    sh.clearContents();
    sh.getRange(1, 1, righe.length, COLONNE.length).setNumberFormat('@').setValues(righe.map(r => r.map(String)));
    sh.setFrozenRows(1);
  };
  let tutto = ss.getSheetByName('Tutte le consegne');
  if (!tutto) { tutto = ss.getSheets()[0]; tutto.setName('Tutte le consegne'); }
  scrivi(tutto);
  // una copia fissa al giorno: se oggi qualcosa va storto, resta quella di ieri
  const oggi = 'Copia ' + Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  if (!ss.getSheetByName(oggi)) {
    scrivi(ss.insertSheet(oggi));
    ss.getSheets().filter(s => /^Copia \d{4}-\d\d-\d\d$/.test(s.getName())).map(s => s.getName()).sort().reverse()
      .slice(COPIE_GIORNALIERE).forEach(n => ss.deleteSheet(ss.getSheetByName(n)));
  }
}

function chiama(funzione, corpo) {
  const r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + funzione, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_KEY },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true
  });
  const testo = r.getContentText();
  if (r.getResponseCode() >= 300) throw new Error('Errore ' + r.getResponseCode() + ': ' + testo);
  return testo ? JSON.parse(testo) : null;
}

/** Da lanciare UNA volta a mano: crea calendario e foglio e attiva la copia ogni 10 minuti. */
function attiva() {
  if (CODICE.indexOf('__') === 0) throw new Error('Manca il codice: copia lo script dal pulsante nell\'app.');
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizza').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sincronizza').timeBased().everyMinutes(10).create();
  sincronizza();
}

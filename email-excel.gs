/**
 * MNT Trasporti - lettura automatica degli Excel dalla posta.
 *
 * Va installato nel Google Script dell'account Gmail del TRASPORTATORE (quello che riceve gli Excel).
 * Ogni 10 minuti cerca le mail con allegato Excel e le passa all'app; nell'app il titolare vede
 * "Excel email: N", controlla l'anteprima e prenota. Non viene prenotato nulla in automatico.
 * Passaggi: vedi GUIDA-EMAIL.md.
 */

// 1) Incolla qui il codice che vedi nell'app: menu > "Email dei negozi" (campo "Codice per lo script").
const CODICE = 'INCOLLA-QUI-IL-CODICE';

// 2) Questi due valori sono già giusti (la chiave "publishable" non è segreta).
const SUPABASE_URL = 'https://znqpcwcrfavtymziqqxg.supabase.co';
const SUPABASE_KEY = 'sb_publishable_oTxZT41X8gZvUpq17cZVJg_DMdEDqNq';

const GIORNI_INDIETRO = 5;        // guarda le mail degli ultimi giorni (i doppioni vengono ignorati)
const MAX_BYTE = 1500000;         // allegati più grandi di 1,5 MB vengono saltati

function controllaPosta() {
  const filoni = GmailApp.search('has:attachment (filename:xlsx OR filename:xls) newer_than:' + GIORNI_INDIETRO + 'd', 0, 50);
  const esiti = {};
  filoni.forEach(filo => filo.getMessages().forEach(m => {
    const mittente = indirizzo(m.getFrom());
    m.getAttachments({ includeInlineImages: false, includeAttachments: true }).forEach((a, i) => {
      if (!/\.xlsx?$/i.test(a.getName()) || a.getSize() > MAX_BYTE) return;
      const e = invia(mittente, a.getName(), m.getId() + '/' + i, Utilities.base64Encode(a.getBytes()));
      esiti[e] = (esiti[e] || 0) + 1;
    });
  }));
  console.log(JSON.stringify(esiti));   // ok = nuovo, duplicato = già visto, sconosciuto = email non registrata nell'app
}

function indirizzo(da) {
  const m = String(da).match(/<([^>]+)>/);
  return (m ? m[1] : String(da)).trim().toLowerCase();
}

function invia(mittente, nomeFile, idMessaggio, dati) {
  const r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/ricevi_excel', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_KEY },
    payload: JSON.stringify({ token: CODICE, mittente: mittente, nome_file: nomeFile, message_id: idMessaggio, dati: dati }),
    muteHttpExceptions: true
  });
  const testo = r.getContentText();
  if (r.getResponseCode() !== 200) { console.error('Errore ' + r.getResponseCode() + ': ' + testo); return 'errore'; }
  return JSON.parse(testo);
}

/** Da lanciare UNA volta a mano: attiva il controllo automatico ogni 10 minuti. */
function attiva() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'controllaPosta').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('controllaPosta').timeBased().everyMinutes(10).create();
  controllaPosta();
}

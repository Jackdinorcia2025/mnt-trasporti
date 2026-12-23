# Consegne: app di prenotazione slot

## Provarla subito (demo)
Apri `index.html` nel browser (serve internet). Entri come titolare o come negozio.
I dati sono finti e restano solo sul tuo dispositivo.

## Metterla in funzione
1. Crea un progetto su supabase.com, scegliendo una regione europea.
2. SQL Editor: incolla tutto `schema.sql` ed esegui (una volta sola).
3. Authentication: **disattiva la registrazione libera** (Allow new users to sign up).
4. Authentication > Users > Add user: crea un utente per il titolare e uno per ogni negozio.
5. SQL Editor: abilita ciascun utente, cambiando email, nome e ruolo:

       insert into public.profili (id, nome, ruolo)
       select id, 'Nome del titolare', 'admin' from auth.users where email = 'titolare@esempio.it';

       insert into public.profili (id, nome, ruolo)
       select id, 'Nome del negozio', 'cliente' from auth.users where email = 'negozio@esempio.it';

6. In `config.js` incolla URL del progetto e chiave anon/publishable. Mai la chiave service_role.
7. Pubblica la cartella in un **nuovo** repository (non in giro-pagani) e attiva GitHub Pages.

## Dispositivi
- **Negozi, da PC:** vedono la settimana intera e possono trascinare il file Excel nella pagina.
- **Titolare, da tablet Android:** aprire l'indirizzo in Chrome, menu ⋮, "Aggiungi a schermata Home" (o "Installa app").
  In orizzontale il giro del giorno resta a fianco degli orari. Serve la connessione a internet.

- **iPhone:** aprire l'indirizzo in Safari, tasto Condividi, "Aggiungi alla schermata Home".

## Regole
- Slot di un'ora dalle 8 alle 18. I negozi possono prenotare 1 o 2 ore.
- I negozi prenotano, modificano (tutto, anche giorno e orario) e annullano anche in giornata, finché l'ora della consegna non è iniziata, e vedono solo le proprie prenotazioni.
- Il titolare vede tutto, blocca ore, modifica, segna le consegne fatte e apre il giro.
- Excel: stesse colonne del file di esempio (ORARIO, CLIENTE, INDIRIZZO...). Si importa dopo un'anteprima.

## Limiti di questa versione
- Il giro si ordina per orario o per distanza in linea d'aria (non tempi di guida).
- Vie e posizioni arrivano da OpenStreetMap tramite photon.komoot.io, servizio gratuito senza garanzie:
  riceve gli indirizzi cercati. Se non risponde, si scrive la via a mano.
- Il calendario si aggiorna da solo ogni 30 secondi (non in tempo reale).
- Le nuove prenotazioni sono segnalate dentro l'app ("Nuove"), senza notifiche ad app chiusa. Il segno di "vista" vale per quel dispositivo.
- "Avvisa" apre WhatsApp con il messaggio pronto: l'invio resta manuale.
- Si conservano nomi, indirizzi e telefoni di privati: conviene cancellare periodicamente i vecchi dati
  e verificare con il cliente gli obblighi privacy (GDPR).

## Email per "Password dimenticata"
Senza un server SMTP proprio, Supabase spedisce solo ai membri del team del progetto.
1. Authentication > Emails > SMTP Settings: attiva Custom SMTP. Con Gmail: host smtp.gmail.com,
   porta 465, utente = indirizzo Gmail, password = "password per le app" (serve la verifica in due passaggi).
2. Authentication > URL Configuration: Site URL e Redirect URLs =
   https://jackdinorcia2025.github.io/mnt-trasporti/

## Fasce orarie
Eseguire in SQL Editor **aggiornamento-fasce.sql** (una volta) e poi **aggiornamento-slot.sql**, prima di caricare questa versione.
- L'ora tenuta da una consegna a fascia è occupata per tutti.
- Mattina 8–13, pomeriggio 13–18, giornata 8–18: occupano comunque uno dei 10 posti (1 ora).
- L'ora resta provvisoria finché il titolare non preme "Conferma orari" nel giro (modo vicino o lontano).

## Calendario
Domenica chiusa; sabato 6 slot (9-15); lunedì-venerdì 9-19. Eseguire **aggiornamento-sabato.sql** in SQL Editor (dopo gli altri due).

Orari 9-19: eseguire **aggiornamento-orari.sql** dopo aggiornamento-sabato.sql.

## Aggiornamenti automatici
Ad ogni aggiornamento il numero di versione va cambiato in tre punti: **versione.json**, `VERSIONE` in cima ad app.js e i `?v=` in index.html. Il numero in uso si legge in fondo al menu personale. I terminali lo controllano ogni minuto e all'apertura: se è diverso, si ricaricano da soli appena non c'è una finestra aperta. La prima volta che si passa a questa versione serve un normale Ctrl+F5 / riapertura dell'app.

## Uso senza rete, telefono obbligatorio, altro comune
- **Senza rete**: dopo la prima apertura con segnale, l'app resta salvata sul dispositivo. Se in furgone manca il segnale si apre lo stesso e mostra l'ultimo giro scaricato (con l'avviso "Senza rete"); Chiama e Naviga funzionano dai dati salvati. Prenotare o modificare richiede la connessione. Aprire l'app almeno una volta con segnale ogni mattina.
- **Telefono obbligatorio**: lanciare una volta **aggiornamento-telefono.sql** nell'SQL Editor di Supabase. Le vecchie consegne senza numero non danno problemi.
- **Altro comune**: in fondo alla tendina dei comuni c'è "Altro comune…" per scrivere un comune fuori provincia.

## Festività
Capodanno (1 gen), Epifania (6 gen), Natale (25 dic) e Santo Stefano (26 dic) sono chiusi: nessuno slot, e l'app salta quei giorni. Lanciare **aggiornamento-festivi.sql** su Supabase (dopo aggiornamento-orari.sql). Per aggiungere altre feste: elenco `FESTIVI` in logica.js e lista nel file SQL.

## Copia di sicurezza su Google Calendar
1. Su Supabase lancia `aggiornamento-backup.sql` (dopo `aggiornamento-email.sql`).
2. Nell'app, da titolare: menu > **Copia su Google Calendar**. Scrivi l'account Google del titolare e segui i 4 passaggi.
3. Lo script (`backup-calendario.gs`) gira ogni 10 minuti nell'account del titolare: calendario "MNT Consegne" e foglio "MNT Consegne - copia di sicurezza" (una copia al giorno, ultime 30).
   Se spariscono molte consegne insieme non cancella nulla. Lo stato si vede nella stessa schermata dell'app.

## Più pezzi e modifiche dei negozi
Lanciare **aggiornamento-negozi.sql** (contiene anche aggiornamento-articolo.sql) prima di caricare questa versione. Se un negozio modifica una prenotazione, il titolare la ritrova tra le "Nuove" con il segno "Modificata".

## Stampa e PDF
Il pulsante **Stampa / PDF** in alto fa scegliere un giorno, la settimana o un periodo (massimo due mesi) e stampa le consegne del negozio oppure le salva in PDF. Nessun SQL da lanciare. File nuovi: **stampa.js** e **pdf.js** (quest'ultimo si scarica solo al primo PDF).
Il titolare ha lo stesso pulsante (sul telefono è nel menu personale) e sceglie se stampare tutti i negozi insieme o uno solo.

## Incasso
Se è segnato "Incasso alla consegna", la cifra in euro è obbligatoria. Vale anche per gli Excel: se nel file c'è solo "SI", l'anteprima chiede la cifra prima di prenotare.

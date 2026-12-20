# Excel dalla posta: attivazione (una volta sola)

Cosa fa: un piccolo programma nella Gmail del trasportatore controlla la posta ogni 10 minuti. Quando un negozio registrato manda un Excel, il file arriva nell'app. Il titolare vede **"Excel email: N"** in alto, apre l'anteprima, controlla e preme Prenota. Non si prenota nulla senza il suo controllo.

## 1. Database (una volta)
Su Supabase, SQL Editor: lancia **aggiornamento-email.sql**.

## 2. Email dei negozi
Nell'app, da titolare: menu in alto a destra, **Email dei negozi**. Scrivi per ogni negozio l'indirizzo da cui manda l'Excel e premi Salva. Gli Excel da indirizzi non registrati vengono ignorati.
In quella schermata c'è anche il **codice** (campo "Codice per lo script della posta"): copialo.

## 3. Script nella Gmail del trasportatore
1. Accedi a Google con l'account Gmail del trasportatore (quello che riceve gli Excel) e vai su script.google.com, poi **Nuovo progetto**.
2. Cancella il testo presente e incolla tutto il contenuto di **email-excel.gs**.
3. Nella riga `const CODICE = 'INCOLLA-QUI-IL-CODICE';` sostituisci il testo tra apici con il codice copiato dall'app.
4. Salva (icona del dischetto). In alto scegli la funzione **attiva** e premi **Esegui**.
5. Google chiede i permessi (leggere la posta, collegarsi a internet): scegli l'account, "Avanzate", "Vai a ... (non sicuro)", **Consenti**. È normale: lo script è tuo.
6. Fatto: da ora controlla da solo ogni 10 minuti.

## Prova
Fai mandare da un negozio registrato una mail con un Excel. Entro 10 minuti nell'app compare "Excel email: 1".
Per non aspettare: nello script scegli la funzione **controllaPosta**, premi Esegui, poi apri "Registro esecuzioni": `ok` = file arrivato, `sconosciuto` = l'email del mittente non è registrata nell'app, `duplicato` = già ricevuto.

## Note
- Il file nell'app viene cancellato appena lo importi o lo scarti.
- Se il codice finisse in mani sbagliate: nell'app non c'è ancora il pulsante per cambiarlo; chiedilo a chi gestisce il progetto.
- Gmail aziendali (Google Workspace) funzionano allo stesso modo. Caselle non Gmail (Aruba, Libero…) non si possono leggere con questo script: bisogna inoltrare le mail a una Gmail.

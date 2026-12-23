// Accesso ai dati. Senza configurazione l'app parte in DEMO (dati finti, solo su questo dispositivo).
(function () {
  const cfg = window.CONFIG || {};
  const DEMO = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY;
  const OCCUPATO = 'Uno di questi orari è appena stato preso. Scegline un altro.';

  const NON_MODIFICABILE = 'Non puoi più modificare questa prenotazione. Per un cambio chiama il titolare.';

  function demo() {
    const utenti = [
      { id: 'a', nome: 'Titolare (demo)', ruolo: 'admin' },
      { id: 'c1', nome: 'Negozio Uno (demo)', ruolo: 'cliente' },
      { id: 'c2', nome: 'Negozio Due (demo)', ruolo: 'cliente' }
    ];
    let memoria = [];
    try { memoria = JSON.parse(localStorage.getItem('consegne:demo')) || []; } catch (e) {}
    let io = null;
    const salva = () => { try { localStorage.setItem('consegne:demo', JSON.stringify(memoria)); } catch (e) {} };
    const ore = p => Array.from({ length: p.durata }, (_, i) => p.ora + i);
    // posti in più aperti dal titolare ("giorno|ora")
    const leggiExtra = () => { try { return JSON.parse(localStorage.getItem('consegne:demo:extra')) || []; } catch (e) { return []; } };
    const extra = (g, h) => leggiExtra().includes(g + '|' + h);
    const scriviExtra = l => localStorage.setItem('consegne:demo:extra', JSON.stringify(l));
    // in un'ora con il posto in più ci stanno due consegne a orario preciso (non blocchi, non a fascia)
    const doppiaOk = (g, h, lista) => lista.length === 2 && extra(g, h) && lista.every(p => !p.blocco && !L.mobile(p));
    // stesse regole del database: niente sovrapposizioni, le consegne a fascia si spostano
    const sistema = g => {
      const tutte = memoria.filter(p => p.giorno === g);
      if (!L.riordina(tutte)) throw new Error(OCCUPATO);
      const prese = tutte.flatMap(ore);
      const aperte = L.ore(g);
      if (tutte.some(p => !ore(p).every(h => aperte.includes(h)))) throw new Error('Questo orario non è disponibile.');
      for (const h of new Set(prese)) {
        const qui = tutte.filter(p => ore(p).includes(h));
        if (qui.length > 1 && !doppiaOk(g, h, qui)) throw new Error(OCCUPATO);
      }
    };
    // un orario preciso non può prendere l'ora tenuta da una consegna a fascia
    const telefonoOk = p => p.blocco || String(p.telefono || '').replace(/\D/g, '').length >= 6;
    const controlla = (p, id) => {
      if (!telefonoOk(p)) throw new Error('Il numero di telefono è obbligatorio.');
      if (p.fascia) return;
      const nuove = ore({ durata: 1, ...p });
      if (nuove.length === 1 && extra(p.giorno, nuove[0])) return;
      if (memoria.some(x => x.id !== id && x.giorno === p.giorno && L.mobile(x) && ore(x).some(h => nuove.includes(h)))) throw new Error(OCCUPATO);
    };
    const tutto = (fai, giorni) => {
      const prima = JSON.stringify(memoria);
      try { fai(); giorni().forEach(sistema); } catch (e) { memoria = JSON.parse(prima); throw e; }
      salva();
    };
    return {
      utenti,
      async sessione() { return io; },
      async entra(id) { io = utenti.find(u => u.id === id); return io; },
      async esci() { io = null; },
      async clienti() { return utenti; },
      async giorno(g) {
        const tutte = memoria.filter(p => p.giorno === g);
        const righe = tutte.flatMap(p => ore(p).map(h => ({ ora: h, mobile: L.mobile(p) ? p.fascia : '', blocco: p.blocco })));
        // un'ora con il posto in più ancora libero non risulta occupata
        const stato = righe.filter(r => !(extra(g, r.ora) && righe.filter(x => x.ora === r.ora).length === 1 && !r.mobile && !r.blocco))
          .map(({ ora, mobile }) => ({ ora, mobile }));
        return {
          occupate: stato.map(r => r.ora),
          stato,
          extra: io.ruolo === 'admin' ? leggiExtra().filter(x => x.startsWith(g + '|')).map(x => Number(x.split('|')[1])) : [],
          voci: tutte.filter(p => io.ruolo === 'admin' || p.cliente_id === io.id).map(p => ({ ...p }))
        };
      },
      async periodo(da, a, negozio) {
        const chi = io.ruolo === 'admin' ? negozio : io.id;
        return memoria.filter(p => p.giorno >= da && p.giorno <= a && !p.blocco && (!chi || p.cliente_id === chi)).map(p => ({ ...p }));
      },
      async conferma(orari) {
        const giorni = new Set();
        tutto(() => orari.forEach(o => {
          const p = memoria.find(x => x.id === o.id);
          p.ora = o.ora; p.confermata = true; giorni.add(p.giorno);
        }), () => [...giorni]);
      },
      async nuove(dopo) {
        return memoria.filter(p => !p.blocco && p.cliente_id !== io.id && (p.modificata_il || p.creata_il) > dopo).map(p => ({ ...p }));
      },
      recupero: () => false,
      offline: () => false, ultimo: () => null,
      async ricevuti() { return JSON.parse(localStorage.getItem('consegne:demo:ricevuti') || '[]').filter(r => r.stato === 'nuovo').map(({ dati, ...r }) => r); },
      async ricevutoDati(id) { return (JSON.parse(localStorage.getItem('consegne:demo:ricevuti') || '[]').find(r => r.id === id) || {}).dati || null; },
      async segnaRicevuto(id, stato) {
        const l = JSON.parse(localStorage.getItem('consegne:demo:ricevuti') || '[]');
        l.forEach(r => { if (r.id === id) { r.stato = stato; r.dati = null; } });
        localStorage.setItem('consegne:demo:ricevuti', JSON.stringify(l));
      },
      async impostaEmail(id, email) { const u = utenti.find(x => x.id === id); if (u) u.email_ordini = String(email || '').trim().toLowerCase() || null; },
      async codiceEmail() { return 'codice-demo-0000'; },
      async backupStato(email) {
        if (email !== undefined) localStorage.setItem('consegne:demo:backup', email.toLowerCase());
        return { email: localStorage.getItem('consegne:demo:backup') || '', codice: 'codice-demo-backup', ultimo: null };
      },
      async recupera() { throw new Error('In demo non si inviano email.'); },
      async nuovaPassword() {},
      async password() { throw new Error('In demo la password non si può cambiare.'); },
      async aggiungi(lista) {
        lista = lista.slice().sort((a, b) => !!a.fascia - !!b.fascia);
        tutto(() => lista.forEach(p => controlla(p)) || lista.forEach(p => memoria.push({ durata: 1, fatto: false, blocco: false, fascia: '', confermata: false, ...p, id: crypto.randomUUID(), creata_il: new Date().toISOString() })),
          () => [...new Set(lista.map(p => p.giorno))]);
      },
      async modifica(id, campi) {
        const p = memoria.find(x => x.id === id);
        if (io.ruolo !== 'admin') {
          if (!p || p.cliente_id !== io.id || p.fatto || L.passata(p.giorno, p.ora)) throw new Error(NON_MODIFICABILE);
          campi = { ...campi, modificata_il: new Date().toISOString() };
        }
        const dopo = { ...p, ...campi };
        if (dopo.ora !== p.ora || dopo.durata !== p.durata || dopo.giorno !== p.giorno || (!dopo.fascia && p.fascia && !p.confermata)) controlla(dopo, id);
        tutto(() => Object.assign(p, campi), () => [p.giorno]);
      },
      async cancella(id) { memoria = memoria.filter(p => p.id !== id); salva(); },
      async apriPosto(g, h) { if (!extra(g, h)) scriviExtra([...leggiExtra(), g + '|' + h]); },
      async chiudiPosto(g, h) {
        if (memoria.filter(p => p.giorno === g && ore(p).includes(h)).length > 1) throw new Error('Il secondo posto è già prenotato: annulla prima quella consegna.');
        scriviExtra(leggiExtra().filter(x => x !== g + '|' + h));
      }
    };
  }

  function vero() {
    // il link ricevuto per email riporta qui con "type=recovery" (letto prima che Supabase lo cancelli)
    let recupero = /type=recovery/.test(location.hash);
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    sb.auth.onAuthStateChange(evento => { if (evento === 'PASSWORD_RECOVERY') recupero = true; });
    let io = null, fuoriRete = false;
    const OFFLINE = 'Sei senza rete: questa operazione richiede la connessione.';
    // copia sul dispositivo dell'ultimo giro scaricato, per quando in furgone manca il segnale
    const K = 'consegne:cache:';
    const leggi = k => { try { return JSON.parse(localStorage.getItem(K + k)); } catch (e) { return null; } };
    const scrivi = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) {} };
    const svuota = () => { try { Object.keys(localStorage).filter(k => k.startsWith(K)).forEach(k => localStorage.removeItem(k)); } catch (e) {} };
    const manca = e => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed|fetch/i.test(String((e && e.message) || e || ''));
    const segna = ok => { fuoriRete = !ok; if (ok) scrivi('sync', Date.now()); };
    const ok = ({ data, error }) => {
      if (error) throw new Error(error.code === '23P01' ? OCCUPATO : error.message);
      return data;
    };
    // per le modifiche: senza rete si ferma con un messaggio chiaro
    const scrittura = async fn => {
      if (!navigator.onLine) throw new Error(OFFLINE);
      try { return await fn(); } catch (e) { if (manca(e)) throw new Error(OFFLINE); throw e; }
    };
    async function profilo() {
      try {
        const { data } = await sb.auth.getSession();
        if (!data.session) {
          // senza rete il rinnovo della sessione non riesce: si usa l'ultimo profilo noto
          const salvato = leggi('profilo');
          if (!navigator.onLine && salvato) { fuoriRete = true; return (io = salvato); }
          return (io = null);
        }
        const r = await sb.from('profili').select('*').eq('id', data.session.user.id).maybeSingle();
        if (r.error && manca(r.error)) throw r.error;
        const p = ok(r);
        if (!p) { await sb.auth.signOut(); svuota(); throw new Error('Utente non abilitato: chiedi al titolare.'); }
        scrivi('profilo', p); segna(true);
        return (io = p);
      } catch (e) {
        const salvato = leggi('profilo');
        if (manca(e) && salvato) { fuoriRete = true; return (io = salvato); }
        throw e;
      }
    }
    return {
      sessione: profilo,
      async entra(email, password) {
        if (!navigator.onLine) throw new Error(OFFLINE);
        ok(await sb.auth.signInWithPassword({ email, password })); return profilo();
      },
      async esci() { await sb.auth.signOut().catch(() => {}); io = null; svuota(); },
      offline: () => fuoriRete,
      ultimo: () => leggi('sync'),
      async clienti() {
        try { const r = ok(await sb.from('profili').select('*').order('nome')); scrivi('clienti', r); return r; }
        catch (e) { const c = leggi('clienti'); if (manca(e) && c) { fuoriRete = true; return c; } throw e; }
      },
      async giorno(g) {
        try {
          const [voci, stato, ex] = await Promise.all([
            sb.from('prenotazioni').select('*').eq('giorno', g).order('ora'),
            sb.rpc('stato_giorno', { g }),
            io && io.ruolo === 'admin' ? sb.from('posti_extra').select('ora').eq('giorno', g) : Promise.resolve({ data: [] })
          ]);
          const righe = ok(stato);
          // posti_extra manca finché non si lancia aggiornamento-posti.sql: l'app funziona lo stesso
          const r = { voci: ok(voci), stato: righe, occupate: righe.map(r => r.ora), extra: ex.error ? [] : (ex.data || []).map(x => x.ora) };
          scrivi('g' + g, r); segna(true);
          return r;
        } catch (e) {
          if (!manca(e)) throw e;
          fuoriRete = true;
          return leggi('g' + g) || { voci: [], stato: [], occupate: [], senzaDati: true };
        }
      },
      // consegne dal giorno "da" al giorno "a" compresi (per la stampa): il negozio ha solo le sue, il titolare tutte o quelle di un negozio
      async periodo(da, a, negozio) {
        const chi = io.ruolo === 'admin' ? negozio : io.id, PAGINA = 1000;   // il database dà al massimo 1000 righe per volta
        return scrittura(async () => {
          const tutte = [];
          for (;;) {
            let q = sb.from('prenotazioni').select('*').eq('blocco', false).gte('giorno', da).lte('giorno', a);
            if (chi) q = q.eq('cliente_id', chi);
            const r = ok(await q.order('giorno').order('ora').order('id').range(tutte.length, tutte.length + PAGINA - 1));
            tutte.push(...r);
            if (r.length < PAGINA) return tutte;
          }
        });
      },
      async nuove(dopo) {
        try {
          const cerca = () => sb.from('prenotazioni').select('*').eq('blocco', false).neq('cliente_id', io.id);
          const r = await cerca().or(`creata_il.gt."${dopo}",modificata_il.gt."${dopo}"`).order('creata_il');
          // modificata_il manca finché non si lancia aggiornamento-negozi.sql: l'app funziona lo stesso
          if (r.error && r.error.code === '42703') return ok(await cerca().gt('creata_il', dopo).order('creata_il'));
          return ok(r);
        } catch (e) { if (manca(e)) return []; throw e; }
      },
      // Excel arrivati per email (solo titolare)
      async ricevuti() {
        try { return ok(await sb.from('excel_ricevuti').select('id,ricevuto_il,mittente,cliente_id,nome_file,stato').eq('stato', 'nuovo').order('ricevuto_il')); }
        catch (e) { return []; }
      },
      async ricevutoDati(id) { return ok(await sb.rpc('excel_dati', { id_: id })); },
      async segnaRicevuto(id, stato) { return scrittura(async () => ok(await sb.rpc('segna_excel', { id_: id, nuovo: stato }))); },
      async impostaEmail(cliente, email) { return scrittura(async () => ok(await sb.rpc('imposta_email_ordini', { cliente, email }))); },
      async codiceEmail(rigenera) { return ok(await sb.rpc('codice_email', { rigenera: !!rigenera })); },
      async backupStato(email) { return ok(await sb.rpc('backup_stato', email === undefined ? {} : { email })); },
      recupero: () => recupero,
      async recupera(email) {
        ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
      },
      async nuovaPassword(nuova) { ok(await sb.auth.updateUser({ password: nuova })); recupero = false; },
      async password(attuale, nuova) {
        return scrittura(async () => {
          const { data } = await sb.auth.getSession();
          const prova = await sb.auth.signInWithPassword({ email: data.session.user.email, password: attuale });
          if (prova.error) throw new Error('La password attuale non è corretta.');
          ok(await sb.auth.updateUser({ password: nuova, current_password: attuale }));
        });
      },
      async conferma(orari) { return scrittura(async () => ok(await sb.rpc('conferma_orari', { orari }))); },
      async aggiungi(lista) {
        lista = lista.slice().sort((a, b) => !!a.fascia - !!b.fascia);
        return scrittura(async () => ok(await sb.from('prenotazioni').insert(lista)));
      },
      async modifica(id, campi) {
        return scrittura(async () => {
          const cambiate = ok(await sb.from('prenotazioni').update(campi).eq('id', id).select('id'));
          if (!cambiate.length) throw new Error(NON_MODIFICABILE);
        });
      },
      async apriPosto(g, h) { return scrittura(async () => ok(await sb.from('posti_extra').insert({ giorno: g, ora: h }))); },
      async chiudiPosto(g, h) { return scrittura(async () => ok(await sb.from('posti_extra').delete().eq('giorno', g).eq('ora', h))); },
      async cancella(id) {
        return scrittura(async () => {
          const tolte = ok(await sb.from('prenotazioni').delete().eq('id', id).select());
          if (!tolte.length) throw new Error('Non puoi più annullare questa prenotazione.');
        });
      }
    };
  }

  window.DEMO = DEMO;
  window.DB = DEMO ? demo() : vero();
})();

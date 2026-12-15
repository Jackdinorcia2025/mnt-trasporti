// Accesso ai dati. Senza configurazione l'app parte in DEMO (dati finti, solo su questo dispositivo).
(function () {
  const cfg = window.CONFIG || {};
  const DEMO = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY;
  const OCCUPATO = 'Uno di questi orari è appena stato preso. Scegline un altro.';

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
    // stesse regole del database: niente sovrapposizioni, le consegne a fascia si spostano
    const sistema = g => {
      const tutte = memoria.filter(p => p.giorno === g);
      if (!L.riordina(tutte)) throw new Error(OCCUPATO);
      const prese = tutte.flatMap(ore);
      const aperte = L.ore(g);
      if (tutte.some(p => !ore(p).every(h => aperte.includes(h)))) throw new Error('Questo orario non è disponibile.');
      if (new Set(prese).size !== prese.length) throw new Error(OCCUPATO);
    };
    // un orario preciso non può prendere l'ora tenuta da una consegna a fascia
    const controlla = (p, id) => {
      if (p.fascia) return;
      const nuove = ore({ durata: 1, ...p });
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
        return {
          occupate: tutte.flatMap(ore),
          stato: tutte.flatMap(p => ore(p).map(h => ({ ora: h, mobile: L.mobile(p) ? p.fascia : '' }))),
          voci: tutte.filter(p => io.ruolo === 'admin' || p.cliente_id === io.id).map(p => ({ ...p }))
        };
      },
      async conferma(orari) {
        const giorni = new Set();
        tutto(() => orari.forEach(o => {
          const p = memoria.find(x => x.id === o.id);
          p.ora = o.ora; p.confermata = true; giorni.add(p.giorno);
        }), () => [...giorni]);
      },
      async nuove(dopo) {
        return memoria.filter(p => !p.blocco && p.cliente_id !== io.id && p.creata_il > dopo).map(p => ({ ...p }));
      },
      recupero: () => false,
      async recupera() { throw new Error('In demo non si inviano email.'); },
      async nuovaPassword() {},
      async password() { throw new Error('In demo la password non si può cambiare.'); },
      async aggiungi(lista) {
        lista = lista.slice().sort((a, b) => !!a.fascia - !!b.fascia);
        tutto(() => lista.forEach(p => controlla(p)) || lista.forEach(p => memoria.push({ durata: 1, fatto: false, blocco: false, fascia: '', confermata: false, ...p, id: crypto.randomUUID(), creata_il: new Date().toISOString() })),
          () => [...new Set(lista.map(p => p.giorno))]);
      },
      async modifica(id, campi) {
        const p = memoria.find(x => x.id === id), dopo = { ...p, ...campi };
        if (dopo.ora !== p.ora || dopo.durata !== p.durata || dopo.giorno !== p.giorno || (!dopo.fascia && p.fascia && !p.confermata)) controlla(dopo, id);
        tutto(() => Object.assign(p, campi), () => [p.giorno]);
      },
      async cancella(id) { memoria = memoria.filter(p => p.id !== id); salva(); }
    };
  }

  function vero() {
    // il link ricevuto per email riporta qui con "type=recovery" (letto prima che Supabase lo cancelli)
    let recupero = /type=recovery/.test(location.hash);
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    sb.auth.onAuthStateChange(evento => { if (evento === 'PASSWORD_RECOVERY') recupero = true; });
    let io = null;
    const ok = ({ data, error }) => {
      if (error) throw new Error(error.code === '23P01' ? OCCUPATO : error.message);
      return data;
    };
    async function profilo() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return (io = null);
      const p = ok(await sb.from('profili').select('*').eq('id', data.session.user.id).maybeSingle());
      if (!p) { await sb.auth.signOut(); throw new Error('Utente non abilitato: chiedi al titolare.'); }
      return (io = p);
    }
    return {
      sessione: profilo,
      async entra(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); return profilo(); },
      async esci() { await sb.auth.signOut(); io = null; },
      async clienti() { return ok(await sb.from('profili').select('*').order('nome')); },
      async giorno(g) {
        const [voci, stato] = await Promise.all([
          sb.from('prenotazioni').select('*').eq('giorno', g).order('ora'),
          sb.rpc('stato_giorno', { g })
        ]);
        const righe = ok(stato);
        return { voci: ok(voci), stato: righe, occupate: righe.map(r => r.ora) };
      },
      async nuove(dopo) {
        return ok(await sb.from('prenotazioni').select('*').eq('blocco', false).neq('cliente_id', io.id)
          .gt('creata_il', dopo).order('creata_il'));
      },
      recupero: () => recupero,
      async recupera(email) {
        ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
      },
      async nuovaPassword(nuova) { ok(await sb.auth.updateUser({ password: nuova })); recupero = false; },
      async password(attuale, nuova) {
        const { data } = await sb.auth.getSession();
        const prova = await sb.auth.signInWithPassword({ email: data.session.user.email, password: attuale });
        if (prova.error) throw new Error('La password attuale non è corretta.');
        ok(await sb.auth.updateUser({ password: nuova, current_password: attuale }));
      },
      async conferma(orari) { ok(await sb.rpc('conferma_orari', { orari })); },
      async aggiungi(lista) { lista = lista.slice().sort((a, b) => !!a.fascia - !!b.fascia); ok(await sb.from('prenotazioni').insert(lista)); },
      async modifica(id, campi) { ok(await sb.from('prenotazioni').update(campi).eq('id', id)); },
      async cancella(id) {
        const tolte = ok(await sb.from('prenotazioni').delete().eq('id', id).select());
        if (!tolte.length) throw new Error('Non puoi più annullare questa prenotazione.');
      }
    };
  }

  window.DEMO = DEMO;
  window.DB = DEMO ? demo() : vero();
})();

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
    const libera = (p, escludi) => {
      if (p.ora + p.durata > 18) throw new Error('La consegna finirebbe dopo le 18.');
      const prese = memoria.filter(x => x.giorno === p.giorno && x.id !== escludi).flatMap(ore);
      if (ore(p).some(h => prese.includes(h))) throw new Error(OCCUPATO);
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
          voci: tutte.filter(p => io.ruolo === 'admin' || p.cliente_id === io.id).map(p => ({ ...p }))
        };
      },
      async nuove(dopo) {
        return memoria.filter(p => !p.blocco && p.cliente_id !== io.id && p.creata_il > dopo).map(p => ({ ...p }));
      },
      recupero: () => false,
      async recupera() { throw new Error('In demo non si inviano email.'); },
      async nuovaPassword() {},
      async password() { throw new Error('In demo la password non si può cambiare.'); },
      async aggiungi(lista) {
        const prima = memoria.slice();
        try {
          for (const p of lista) {
            const n = { durata: 1, fatto: false, blocco: false, ...p, id: crypto.randomUUID(), creata_il: new Date().toISOString() };
            libera(n); memoria.push(n);
          }
        } catch (e) { memoria = prima; throw e; }
        salva();
      },
      async modifica(id, campi) {
        const i = memoria.findIndex(p => p.id === id);
        const n = { ...memoria[i], ...campi };
        libera(n, id); memoria[i] = n; salva();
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
        const [voci, occupate] = await Promise.all([
          sb.from('prenotazioni').select('*').eq('giorno', g).order('ora'),
          sb.rpc('ore_occupate', { g })
        ]);
        return { voci: ok(voci), occupate: ok(occupate) };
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
      async aggiungi(lista) { ok(await sb.from('prenotazioni').insert(lista)); },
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

// Funzioni pure: orari, lettura Excel, assegnazione slot. Usate dall'app e dai test.
(function (root) {
  const ORE = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];

  // calendario: lun-ven 9-19, sabato 9-15 (6 slot), domenica chiusa
  const dow = g => new Date(g + 'T12:00:00Z').getUTCDay();
  // giorni festivi (ogni anno): non si consegna e non si prenota. Per aggiungerne uno: "MM-GG": 'Nome'.
  // Se cambi questo elenco, cambia anche aggiornamento-festivi.sql.
  const FESTIVI = { '01-01': 'Capodanno', '01-06': 'Epifania', '12-25': 'Natale', '12-26': 'Santo Stefano' };
  const festivo = g => (g && FESTIVI[g.slice(5)]) || '';
  const ore = g => !g ? ORE : festivo(g) ? [] : dow(g) === 0 ? [] : dow(g) === 6 ? ORE.filter(h => h >= 9 && h < 15) : ORE;

  // data e ora in Italia, qualunque sia il fuso del dispositivo
  const roma = o => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', ...o }).format(new Date());
  const oggi = () => roma({});
  // l'ora h del giorno g è già iniziata? (alle 12:05 le 12 sono passate, le 13 no)
  const passata = (g, h) => g < oggi() || (g === oggi() && h <= Number(roma({ hour: '2-digit', hourCycle: 'h23' })));

  // "9 10,30" -> [9, 10.5]  "ENTRO LE 12" -> [8, 12]  "DOPO LE 17" -> [17, 18]
  function finestra(testo) {
    const t = String(testo || '').toUpperCase();
    const n = (t.match(/\d{1,2}([.,:]\d{2})?/g) || []).map(x => {
      const [h, m] = x.split(/[.,:]/);
      return Number(h) + (m ? Number(m) / 60 : 0);
    });
    let a = 9, b = 19;
    if (/ENTRO|PRIMA/.test(t) && n.length) b = n[0];
    else if (/DOPO|DALLE/.test(t) && n.length === 1) a = n[0];
    else if (n.length >= 2) { a = n[0]; b = n[1]; }
    else if (n.length === 1) { a = n[0]; b = n[0] + 1; }
    return [a, b];
  }

  // Ore di inizio possibili dentro la finestra richiesta.
  function oreCompatibili(testo, g) {
    const [a, b] = finestra(testo);
    return ore(g).filter(h => h >= Math.floor(a) && h < b);
  }

  // Assegna un'ora a ogni riga, partendo da quelle con la finestra più stretta.
  function assegna(righe, occupate, g) {
    const prese = new Set(occupate);
    const out = righe.map(r => ({ ...r, ora: null }));
    out.map((r, i) => ({ i, ore: oreCompatibili(r.preferenza, g) }))
      .sort((x, y) => x.ore.length - y.ore.length || x.ore[0] - y.ore[0] || x.i - y.i)
      .forEach(({ i, ore }) => {
        const h = ore.find(h => !prese.has(h));
        if (h !== undefined) { out[i].ora = h; prese.add(h); }
      });
    return out;
  }

  function avvisi(r) {
    const a = [];
    if (!/\d/.test(r.indirizzo || '')) a.push('manca il numero civico');
    const tel = String(r.telefono || '').replace(/^\+39/, '').replace(/\D/g, '');
    if (tel && tel[0] === '3' && tel.length !== 10) a.push('cellulare di ' + tel.length + ' cifre');
    return a;
  }

  // cifra in euro scritta all'italiana: "450", "450,50", "1.250,00", "€ 90" -> numero; null se non è una cifra
  function importo(v) {
    if (typeof v === 'number') return v > 0 && v < 100000 ? Math.round(v * 100) / 100 : null;
    let s = String(v ?? '').replace(/€|euro?/gi, '').replace(/\s/g, '');
    if (s.includes(',')) { if (!/^(\d+|\d{1,3}(\.\d{3})+),\d{0,2}$/.test(s)) return null; s = s.replace(/\./g, '').replace(',', '.'); }
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    const n = Number(s);
    return n > 0 && n < 100000 ? n : null;
  }
  // 1250.5 -> "1.250,50 €", 450 -> "450 €"
  const euro = n => {
    const [i, d] = n.toFixed(2).split('.');
    return i.replace(/\B(?=(\d{3})+$)/g, '.') + (d === '00' ? '' : ',' + d) + ' €';
  };

  const pulisci = v => (v === undefined || v === null) ? '' : String(v).trim();

  // righe = matrice di celle (SheetJS con header:1, raw:true)
  function leggiFoglio(righe) {
    const norm = v => pulisci(v).toUpperCase();
    const iTesta = righe.findIndex(r => r && r.some(c => norm(c) === 'CLIENTE') && r.some(c => norm(c) === 'INDIRIZZO'));
    if (iTesta < 0) throw new Error('Non trovo la riga con le colonne CLIENTE e INDIRIZZO.');
    const testa = Array.from(righe[iTesta], norm);
    const col = nome => testa.findIndex(t => t.startsWith(nome));
    const c = {
      orario: col('ORARIO'), nome: col('CLIENTE'), indirizzo: col('INDIRIZZO'), comune: col('CAP'),
      telefono: col('TELEFONO'), articolo: col('ARTICOLO'), ritiro: col('RITIRO'),
      incasso: col('INCASSO'), note: col('NOTE')
    };
    // la data è una cella sopra l'intestazione (numero seriale di Excel o gg/mm/aaaa)
    let giorno = null;
    for (const r of righe.slice(0, iTesta)) for (const v of (r || [])) {
      if (typeof v === 'number' && v > 40000 && v < 60000) {
        giorno = new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
      } else {
        const m = pulisci(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (m) giorno = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      }
    }
    const voci = righe.slice(iTesta + 1).map(r => {
      const g = k => c[k] < 0 ? '' : pulisci((r || [])[c[k]]);
      // "1" nel file vuol dire sì, non un euro
      const cifra = g('incasso') === '1' ? null : importo((r || [])[c.incasso]);
      return {
        nome: g('nome'), indirizzo: g('indirizzo'), comune: g('comune'), telefono: g('telefono'),
        articolo: g('articolo'), ritiro: /^S/i.test(g('ritiro')), incasso: /^\s*(no|0)?\s*$/i.test(g('incasso')) ? 'NO' : cifra ? euro(cifra) : 'SI',
        // un incasso scritto a parole non va perso: finisce nelle note
        note: [g('note'), cifra || /^\s*(no|0|1|s[iì]?)?\s*$/i.test(g('incasso')) ? '' : 'Incasso: ' + g('incasso')].filter(Boolean).join(' - '), preferenza: g('orario')
      };
    }).filter(v => v.nome && v.indirizzo);
    return { giorno, voci };
  }

  function testoMappa(r) {
    const comune = /^BO$/i.test(r.comune) ? 'Bologna' : r.comune;
    return [r.indirizzo, comune, 'Italia'].filter(Boolean).join(', ');
  }

  // Google Maps: al massimo 9 tappe intermedie + destinazione per collegamento.
  function tratte(tappe) {
    const out = [];
    let origine = null;
    for (let i = 0; i < tappe.length; i += 10) {
      const g = tappe.slice(i, i + 10);
      const p = new URLSearchParams({ api: '1', travelmode: 'driving', destination: testoMappa(g[g.length - 1]) });
      if (origine) p.set('origin', testoMappa(origine));
      if (g.length > 1) p.set('waypoints', g.slice(0, -1).map(testoMappa).join('|'));
      out.push({ url: 'https://www.google.com/maps/dir/?' + p, da: i + 1, a: i + g.length });
      origine = g[g.length - 1];
    }
    return out;
  }

  // Collegamento WhatsApp, solo per cellulari italiani scritti correttamente.
  function whatsapp(telefono, testo) {
    const n = String(telefono || '').replace(/\D/g, '').replace(/^(00)?39(?=3\d{9}$)/, '');
    return /^3\d{9}$/.test(n) ? `https://wa.me/39${n}?text=${encodeURIComponent(testo)}` : '';
  }

  // fasce larghe: [prima ora, limite]
  const FASCE = { mattina: 1, pomeriggio: 1, giornata: 1 };
  // [prima ora, limite] di ogni fascia nel giorno g
  function limiti(g) {
    const o = ore(g), a = o[0] ?? 9, b = (o[o.length - 1] ?? 18) + 1;
    return { mattina: [a, 13], pomeriggio: [13, b], giornata: [a, b] };
  }
  const NOMI = { mattina: 'In mattinata', pomeriggio: 'Nel pomeriggio', giornata: 'In giornata' };
  const mobile = p => !!p.fascia && !p.confermata && !p.fatto;
  const oreDi = p => Array.from({ length: p.durata || 1 }, (_, i) => p.ora + i);
  const inFascia = (h, f, g) => { const l = limiti(g)[f]; return h >= l[0] && h < l[1]; };

  // tutte le consegne a fascia trovano ancora un'ora? (fisse = ore non spostabili, mobili = elenco di fasce)
  function ciSta(fisse, mobili, g) {
    const libere = ore(g).filter(h => !fisse.includes(h));
    const n = f => mobili.filter(x => x === f).length;
    return mobili.length <= libere.length
      && n('mattina') <= libere.filter(h => h < 13).length
      && n('pomeriggio') <= libere.filter(h => h >= 13).length;
  }

  // come la funzione del database: ridà un'ora alle consegne a fascia; false se non ci stanno
  function riordina(voci) {
    const prese = new Set(voci.filter(p => !mobile(p)).flatMap(oreDi));
    const ordine = voci.filter(mobile).sort((a, b) => (a.fascia === 'giornata') - (b.fascia === 'giornata'));
    return ordine.every(p => {
      const h = ore(p.giorno).filter(h => inFascia(h, p.fascia, p.giorno) && !prese.has(h)).pop();
      if (h === undefined) return false;
      prese.add(h); p.ora = h; return true;
    });
  }

  // testo dell'Excel che indica una fascia larga ('' = orario preciso)
  function fasciaDaTesto(t) {
    const s = String(t || '').toUpperCase().trim();
    if (/\d/.test(s)) return '';
    if (/MATTIN/.test(s)) return 'mattina';
    if (/POMER/.test(s)) return 'pomeriggio';
    return 'giornata';
  }

  const api = { oggi, passata, festivo, ore, limiti, FASCE, NOMI, mobile, inFascia, ciSta, riordina, fasciaDaTesto, importo, euro, whatsapp, ORE, finestra, oreCompatibili, assegna, avvisi, leggiFoglio, testoMappa, tratte };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(this);

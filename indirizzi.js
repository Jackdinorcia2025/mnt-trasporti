// Comuni e vie (OpenStreetMap tramite il servizio gratuito Photon) e ordine del giro per distanza.
(function (root) {
  const COMUNI = ["Alto Reno Terme","Anzola dell'Emilia","Argelato","Baricella","Bentivoglio","Bologna","Borgo Tossignano","Budrio","Calderara di Reno","Camugnano","Casalecchio di Reno","Casalfiumanese","Castel d'Aiano","Castel del Rio","Castel di Casio","Castel Guelfo di Bologna","Castel Maggiore","Castel San Pietro Terme","Castello d'Argile","Castenaso","Castiglione dei Pepoli","Crevalcore","Dozza","Fontanelice","Gaggio Montano","Galliera","Granarolo dell'Emilia","Grizzana Morandi","Imola","Lizzano in Belvedere","Loiano","Malalbergo","Marzabotto","Medicina","Minerbio","Molinella","Monghidoro","Monte San Pietro","Monterenzio","Monzuno","Mordano","Ozzano dell'Emilia","Pianoro","Pieve di Cento","Sala Bolognese","San Benedetto Val di Sambro","San Giorgio di Piano","San Giovanni in Persiceto","San Lazzaro di Savena","San Pietro in Casale","Sant'Agata Bolognese","Sasso Marconi","Valsamoggia","Vergato","Zola Predosa"];
  const CENTRO = { lat: 44.4949, lon: 11.3426 }; // Bologna

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nomeComune = c => /^bo$/i.test(c || '') ? 'Bologna' : (c || '');
  // "VIA S. STEFANO" -> "VIA Santo STEFANO", "S. FELICE" -> "San FELICE"
  const espandi = v => String(v || '').replace(/\bS\.\s*(?=S[^AEIOU\s])/gi, 'Santo ').replace(/\bS\.\s*/gi, 'San ');

  async function photon(q, extra) {
    const p = new URLSearchParams({ q, lat: CENTRO.lat, lon: CENTRO.lon, limit: '15', ...extra });
    const r = await fetch('https://photon.komoot.io/api/?' + p, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error('Servizio mappe non disponibile');
    return (await r.json()).features || [];
  }
  const nelComune = (f, comune) => [f.properties.city, f.properties.town, f.properties.village, f.properties.district]
    .some(x => norm(x) === norm(nomeComune(comune)));
  const punto = f => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] });

  async function vie(testo, comune) {
    const trovate = new Map();
    for (const f of await photon(`${espandi(testo)}, ${nomeComune(comune)}`, { layer: 'street' })) {
      const nome = f.properties.name;
      if (nome && nelComune(f, comune) && !trovate.has(norm(nome))) trovate.set(norm(nome), { nome, ...punto(f) });
    }
    return [...trovate.values()].slice(0, 7);
  }

  async function posizione(indirizzo, comune) {
    const f = (await photon(`${espandi(indirizzo)}, ${nomeComune(comune)}`)).find(f => nelComune(f, comune)
      && ['house', 'street'].includes(f.properties.type));
    return f ? punto(f) : null;
  }

  function km(a, b) {
    const r = x => x * Math.PI / 180;
    const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  // catena del più vicino, poi scambi (2-opt) per togliere gli incroci; la prima tappa resta fissa
  function catena(prima, resto, fine) {
    const out = [prima], liberi = resto.slice();
    while (liberi.length) {
      const u = out[out.length - 1];
      let i = 0;
      liberi.forEach((t, j) => { if (km(u, t) < km(u, liberi[i])) i = j; });
      out.push(...liberi.splice(i, 1));
    }
    const lungo = o => o.reduce((s, t, i) => s + (i ? km(o[i - 1], t) : 0), 0) + (fine ? km(o[o.length - 1], fine) : 0);
    let migliore = out, meglio = true;
    while (meglio) {
      meglio = false;
      for (let i = 1; i < migliore.length - 1; i++) for (let j = i + 1; j < migliore.length; j++) {
        const prova = [...migliore.slice(0, i), ...migliore.slice(i, j + 1).reverse(), ...migliore.slice(j + 1)];
        if (lungo(prova) < lungo(migliore) - 0.001) { migliore = prova; meglio = true; }
      }
    }
    return migliore;
  }

  // modo: 'vicino' (dal più vicino al più lontano) oppure 'lontano' (parte dal più lontano e torna)
  function ordina(tappe, partenza, modo) {
    if (tappe.length < 2) return tappe.slice();
    const s = tappe.slice().sort((a, b) => km(partenza, a) - km(partenza, b));
    const prima = modo === 'lontano' ? s.pop() : s.shift();
    return catena(prima, s, modo === 'lontano' ? partenza : null);
  }

  // Gli orari precisi restano fermi; le consegne a fascia vengono messe nelle ore rimaste
  // in modo da fare meno strada (programmazione dinamica: al massimo 10 consegne).
  function programma(fisse, mobili, oreChiuse, partenza, modo, ammessa) {
    const tutte = [...mobili, ...fisse], n = tutte.length, m = mobili.length;
    const d = (a, b) => (a && b && a.lat && b.lat) ? km(a, b) : 0;
    let stati = new Map([['0|-1', { costo: 0, scelte: [] }]]);
    for (let h = 9; h < 19; h++) {
      const prossimi = new Map();
      const metti = (k, v) => { const x = prossimi.get(k); if (!x || v.costo < x.costo) prossimi.set(k, v); };
      for (const [k, s] of stati) {
        const [mask, ultimo] = k.split('|').map(Number);
        // "lontano": il tratto fino alla prima tappa non conta, conta il ritorno alla partenza
        const tratto = j => ultimo < 0 ? (modo === 'lontano' ? 0 : d(partenza, tutte[j])) : d(tutte[ultimo], tutte[j]);
        const fissa = fisse.findIndex(f => f.ora === h);
        if (fissa >= 0) {
          const j = m + fissa;
          metti(mask + '|' + j, { costo: s.costo + tratto(j), scelte: s.scelte });
          continue;
        }
        metti(k, s);
        if (oreChiuse.includes(h)) continue;
        for (let j = 0; j < m; j++) if (!(mask & 1 << j) && ammessa(h, mobili[j].fascia))
          metti((mask | 1 << j) + '|' + j, { costo: s.costo + tratto(j) + h * 1e-6, scelte: [...s.scelte, [mobili[j].id, h]] });
      }
      stati = prossimi;
    }
    let migliore = null, minimo = Infinity;
    for (const [k, s] of stati) {
      const [mask, ultimo] = k.split('|').map(Number);
      if (mask !== (1 << m) - 1) continue;
      const costo = s.costo + (modo === 'lontano' && ultimo >= 0 ? d(tutte[ultimo], partenza) : 0);
      if (costo < minimo) { minimo = costo; migliore = s.scelte; }
    }
    return migliore && Object.fromEntries(migliore);
  }

  const api = { programma, COMUNI, CENTRO, espandi, vie, posizione, km, ordina };
  if (typeof module !== 'undefined') module.exports = api; else root.I = api;
})(this);

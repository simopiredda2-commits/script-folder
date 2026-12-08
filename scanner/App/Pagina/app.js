'use strict';

const codice = document.querySelector('meta[name="codice"]').content;
const $ = (id) => document.getElementById(id);
let pdfUrl = null;

async function api(percorso, corpo) {
  const opzioni = { headers: { 'X-Token': codice } };
  if (corpo !== undefined) {
    opzioni.method = 'POST';
    opzioni.headers['Content-Type'] = 'application/json';
    opzioni.body = JSON.stringify(corpo);
  }
  const risposta = await fetch(percorso, opzioni);
  if (!risposta.ok) {
    let messaggio = `Errore ${risposta.status}.`;
    try {
      messaggio = (await risposta.json()).messaggio || messaggio;
    } catch {
      /* risposta senza JSON */
    }
    throw new Error(messaggio);
  }
  return risposta;
}

/** Un messaggio con simbolo e parola, come nel resto del programma. */
function messaggio(tipo, testo, extra) {
  const p = document.createElement('p');
  p.className = `messaggio ${tipo}`;
  const simbolo = document.createElement('span');
  simbolo.setAttribute('aria-hidden', 'true');
  simbolo.textContent = tipo === 'esito' ? '✓ ' : tipo === 'errore' ? '✕ ' : '! ';
  const parola = document.createElement('strong');
  parola.textContent = tipo === 'esito' ? 'Fatto: ' : tipo === 'errore' ? 'Errore: ' : 'Avviso: ';
  p.append(simbolo, parola, testo);
  if (extra) p.append(' ', ...extra);
  return p;
}

async function stato() {
  const s = await (await api('/api/stato')).json();
  $('versione').textContent = s.versione;
  if (s.prodotto) $('prodotto').textContent = s.prodotto;
  if (s.azienda) {
    $('azienda').textContent = s.azienda;
    $('firma-azienda').hidden = false;
  }
  $('simulato').hidden = !s.simulato;
  $('avvio').checked = s.avvioAutomatico.attivo;
  $('avvio').disabled = !s.avvioAutomatico.disponibile;
  $('errori').replaceChildren(
    ...s.errori.map((e) => {
      const li = document.createElement('li');
      li.textContent = `${e.quando}: ${e.messaggio}`;
      return li;
    }),
  );
  $('sezione-errori').hidden = s.errori.length === 0;
}

async function elenco() {
  $('aggiorna').disabled = true;
  $('elenco').replaceChildren(messaggio('avviso', 'ricerca degli scanner in corso…'));
  try {
    const scanner = await (await api('/api/scanner')).json();
    $('elenco').replaceChildren(
      ...scanner.map((s, i) => {
        const label = document.createElement('label');
        label.className = 'scelta';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'scanner';
        input.value = s.id;
        input.checked = i === 0;
        input.addEventListener('change', () => caratteristiche(s.id));
        const driver = document.createElement('span');
        driver.className = 'driver';
        driver.textContent = s.driver;
        label.append(input, ` ${s.nome} `, driver);
        return label;
      }),
    );
    $('nessuno').hidden = scanner.length > 0;
    $('scansiona').disabled = scanner.length === 0;
    if (scanner.length > 0) await caratteristiche(scanner[0].id);
  } catch (e) {
    $('elenco').replaceChildren(messaggio('errore', e.message));
  } finally {
    $('aggiorna').disabled = false;
    await stato();
  }
}

/** Le scelte offerte dallo scanner scelto: lati, colori e risoluzioni. */
async function caratteristiche(id) {
  const c = await (await api(`/api/scanner/${encodeURIComponent(id)}`)).json();
  for (const option of $('lato').options) option.disabled = !c.lati.includes(option.value);
  for (const option of $('colori').options) option.disabled = !c.colori.includes(option.value);
  if ($('lato').selectedOptions[0]?.disabled) $('lato').value = c.lati[0];
  if ($('colori').selectedOptions[0]?.disabled) $('colori').value = c.colori[0];
  $('dpi').replaceChildren(
    ...c.dpi.map((d) => {
      const option = document.createElement('option');
      option.value = String(d);
      option.textContent = `${d} punti per pollice`;
      option.selected = d === c.dpiPerDifetto;
      return option;
    }),
  );
}

async function prova(evento) {
  evento.preventDefault();
  const scelto = document.querySelector('input[name="scanner"]:checked');
  if (!scelto) return;
  $('scansiona').disabled = true;
  $('esito-prova').replaceChildren(messaggio('avviso', 'scansione in corso…'));
  try {
    const risposta = await api('/api/prova', {
      scanner: scelto.value,
      lato: $('lato').value,
      colori: $('colori').value,
      dpi: Number($('dpi').value),
    });
    const pagine = Number(risposta.headers.get('X-Pagine'));
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = URL.createObjectURL(await risposta.blob());
    const apri = document.createElement('a');
    apri.href = pdfUrl;
    apri.target = '_blank';
    apri.rel = 'noopener';
    apri.textContent = 'Apri il PDF';
    const salva = document.createElement('a');
    salva.href = pdfUrl;
    salva.download = 'prova-di-scansione.pdf';
    salva.textContent = 'Salva il PDF';
    $('esito-prova').replaceChildren(
      messaggio('esito', `prova riuscita, ${pagine} ${pagine === 1 ? 'pagina' : 'pagine'}.`, [
        apri,
        ' · ',
        salva,
      ]),
    );
  } catch (e) {
    $('esito-prova').replaceChildren(messaggio('errore', e.message));
  } finally {
    $('scansiona').disabled = false;
    await stato();
  }
}

async function avvio() {
  try {
    const r = await (await api('/api/avvio-automatico', { attivo: $('avvio').checked })).json();
    $('avvio').checked = r.attivo;
    $('esito-avvio').replaceChildren(
      messaggio(
        'esito',
        r.attivo
          ? 'il programma partirà con il computer.'
          : 'il programma non partirà più con il computer.',
      ),
    );
  } catch (e) {
    $('esito-avvio').replaceChildren(messaggio('errore', e.message));
    await stato();
  }
}

async function licenze() {
  const dati = await (await api('/api/licenze')).json();
  $('licenze').replaceChildren(
    ...dati.voci.map((v) => {
      const tr = document.createElement('tr');
      for (const testo of [v.nome, v.versione, v.licenza, v.copyright]) {
        const td = document.createElement('td');
        td.textContent = testo;
        tr.append(td);
      }
      if (v.nota) {
        const nota = document.createElement('span');
        nota.className = 'nota';
        nota.textContent = v.nota;
        tr.firstElementChild.append(document.createElement('br'), nota);
      }
      return tr;
    }),
  );
}

async function chiudi() {
  $('chiudi').disabled = true;
  try {
    await api('/api/chiudi', {});
    document
      .querySelectorAll('main button, main input, main select')
      .forEach((e) => (e.disabled = true));
    $('esito-chiusura').replaceChildren(
      messaggio('esito', 'il programma è chiuso. Per riaprirlo, lo avvii di nuovo dal computer.'),
    );
  } catch (e) {
    $('chiudi').disabled = false;
    $('esito-chiusura').replaceChildren(messaggio('errore', e.message));
  }
}

$('aggiorna').addEventListener('click', elenco);
$('prova').addEventListener('submit', prova);
$('avvio').addEventListener('change', avvio);
$('chiudi').addEventListener('click', chiudi);
stato()
  .then(elenco)
  .catch((e) => $('esito-prova').replaceChildren(messaggio('errore', e.message)));
licenze().catch(() => {});

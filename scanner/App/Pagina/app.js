'use strict';

const codice = document.querySelector('meta[name="codice"]').content;
const $ = (id) => document.getElementById(id);
let pdfUrl = null;
let verificato = null;
let attesaVerifica = 0;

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
  abbinamento(s.abbinamento);
}

/** Uno stato con simbolo e parola: per il collegamento con lo studio. */
function riga(tipo, parola, testo) {
  const p = document.createElement('p');
  p.className = `messaggio ${tipo}`;
  const simbolo = document.createElement('span');
  simbolo.setAttribute('aria-hidden', 'true');
  simbolo.textContent = tipo === 'esito' ? '✓ ' : tipo === 'errore' ? '✕ ' : '! ';
  const strong = document.createElement('strong');
  strong.textContent = `${parola}: `;
  p.append(simbolo, strong, testo);
  return p;
}

/** L'abbinamento allo studio e il collegamento (D433). */
function abbinamento(a) {
  $('non-abbinato').hidden = a.abbinato;
  $('abbinato').hidden = !a.abbinato;
  if (!a.abbinato) {
    if (a.problema && !$('esito-abbinamento').hasChildNodes())
      $('esito-abbinamento').replaceChildren(messaggio('avviso', a.problema));
    return;
  }
  $('dati-abbinamento').textContent =
    `Abbinato allo studio «${a.studio}» come «${a.nome}», sul servizio ${a.servizio}, dal ${a.abbinatoIl}.`;
  $('collegamento').replaceChildren(
    a.collegato
      ? riga('esito', 'Collegato', 'il programma aspetta le richieste di scansione dalla cartella.')
      : a.problema
        ? riga(
            'avviso',
            'Non collegato',
            `dalle ${a.problemaDal.slice(-5)} del ${a.problemaDal.slice(0, 10)}: ${a.problema} Il programma riprova da solo.`,
          )
        : riga(
            'avviso',
            'Collegamento in corso',
            'il programma si presenta al servizio dello studio.',
          ),
  );
  $('ultima-richiesta').hidden = !a.ultima;
  if (a.ultima)
    $('ultima-richiesta').textContent =
      `Ultima richiesta, ${a.ultima.quando}, con «${a.ultima.scanner}»: ${a.ultima.esito}`;
}

/** Il testo incollato si controlla subito: lo studio e il nome del PC, prima di abbinare. */
function verifica() {
  const testo = $('testo-abbinamento').value.trim();
  const numero = ++attesaVerifica;
  verificato = null;
  $('pulsante-abbina').disabled = true;
  if (!testo) {
    $('verifica').replaceChildren();
    return;
  }
  setTimeout(async () => {
    if (numero !== attesaVerifica) return;
    $('verifica').replaceChildren(messaggio('avviso', 'controllo del codice in corso…'));
    try {
      const v = await (await api('/api/abbinamento/verifica', { testo })).json();
      if (numero !== attesaVerifica) return;
      verificato = testo;
      $('verifica').replaceChildren(
        riga(
          'esito',
          'Codice valido',
          `studio «${v.studio}», PC «${v.nome}», servizio ${v.servizio}. Il codice vale fino alle ${v.scade}.`,
        ),
      );
      $('pulsante-abbina').disabled = false;
    } catch (e) {
      if (numero === attesaVerifica) $('verifica').replaceChildren(messaggio('errore', e.message));
    }
  }, 300);
}

async function abbina(evento) {
  evento.preventDefault();
  if (!verificato) return;
  $('pulsante-abbina').disabled = true;
  try {
    const a = await (await api('/api/abbinamento', { testo: verificato })).json();
    $('testo-abbinamento').value = '';
    $('verifica').replaceChildren();
    verificato = null;
    $('esito-abbinamento').replaceChildren(
      messaggio('esito', `il PC è abbinato allo studio «${a.studio}» come «${a.nome}».`),
    );
    abbinamento(a);
  } catch (e) {
    $('esito-abbinamento').replaceChildren(messaggio('errore', e.message));
    $('pulsante-abbina').disabled = false;
  }
}

async function togli() {
  if (
    !confirm(
      "Togliere l'abbinamento allo studio? Per scansionare di nuovo dalla cartella servirà un codice nuovo dall'amministratore.",
    )
  )
    return;
  $('togli').disabled = true;
  try {
    const r = await (await api('/api/abbinamento/togli', {})).json();
    $('esito-abbinamento').replaceChildren(
      r.informato
        ? messaggio('esito', "l'abbinamento è tolto.")
        : messaggio(
            'avviso',
            "l'abbinamento è tolto da questo PC, ma il servizio dello studio non si raggiunge: in Strumenti il PC resta nell'elenco finché l'amministratore non toglie l'abbinamento.",
          ),
    );
    abbinamento(r.abbinamento);
  } catch (e) {
    $('esito-abbinamento').replaceChildren(messaggio('errore', e.message));
  } finally {
    $('togli').disabled = false;
  }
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
$('testo-abbinamento').addEventListener('input', verifica);
$('abbina').addEventListener('submit', abbina);
$('togli').addEventListener('click', togli);
// Il collegamento cambia da sé: la pagina lo rilegge ogni cinque secondi.
setInterval(() => stato().catch(() => {}), 5000);
stato()
  .then(elenco)
  .catch((e) => $('esito-prova').replaceChildren(messaggio('errore', e.message)));
licenze().catch(() => {});

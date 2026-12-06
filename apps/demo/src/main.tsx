/**
 * La dimostrazione nel browser (D221): l'interfaccia vera (apps/web) e il servizio vero (apps/api)
 * in un Web Worker, con PGlite al posto di Postgres. Dati inventati, solo simulatori; niente esce
 * dal browser. Prima si avvia il servizio, poi l'interfaccia.
 */
// Per primo: l'indirizzo d'avvio, prima di qualunque cambio di pagina (D232).
import './start';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from '../../web/src/App';
import '../../web/src/styles/global.css';
import './demo.css';
import { installFetch, startService } from './bridge';
import { DemoPanel } from './DemoPanel';
import { installDialogs } from './dialogs';
import { installNavigation } from './navigation';
import { installDocumentViewer } from './viewer';
import { ocrSettings } from '../../web/src/lib/report-reading';
import workerUrl from './worker/index.ts?worker&url';

const status = document.getElementById('avvio-stato');
const startedAt = performance.now();

function show(message: string) {
  if (status) status.textContent = message;
}

function fail(message: string) {
  const box = document.getElementById('avvio');
  if (!box) return;
  box.classList.add('avvio-errore');
  show('La dimostrazione non è partita in questo browser.');
  const detail = document.getElementById('avvio-dettaglio');
  if (detail) {
    detail.hidden = false;
    detail.textContent = `Motivo tecnico: ${message}. Prova con una versione recente di Chrome, Edge, Safari o Firefox su computer.`;
  }
}

let appRoot: Root | null = null;
let generation = 0;
/** Disegna l'interfaccia; di nuovo da zero quando il programma vero ricaricherebbe la pagina. */
function renderApp() {
  appRoot?.render(
    <StrictMode>
      <App key={generation++} />
    </StrictMode>,
  );
}

installFetch();
installDocumentViewer();
// Il riconoscimento del testo dei referti (D370): i file stanno accanto alla pagina, come il Worker
// del servizio; il modello arriva in base64 compresso, perché l'artifact serve solo file di testo.
ocrSettings.base = () => new URL('.', new URL(workerUrl, document.baseURI)).href;
ocrSettings.modelFile = 'ocr-ita.traineddata.txt';
ocrSettings.decodeModel = async (res) => {
  const bytes = Uint8Array.from(atob(await res.text()), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};
installDialogs();
installNavigation(renderApp);

startService(workerUrl, show).then(
  (ready) => {
    document.getElementById('avvio')?.remove();
    appRoot = createRoot(document.getElementById('root')!);
    renderApp();
    const panel = document.getElementById('dimostrazione')!;
    createRoot(panel).render(
      <DemoPanel ready={ready} seconds={Math.round((performance.now() - startedAt) / 1000)} />,
    );
  },
  (err: unknown) => fail(err instanceof Error ? err.message : String(err)),
);

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { readStored, usePersistentState, writeStored } from '../src/lib/storage';

/**
 * La ricetta in corso è ricordata per paziente (D68). Passando a un altro paziente sulla stessa
 * pagina, la pagina resta montata: il suo stato si legge già nel primo disegno, e nemmeno per un
 * attimo si vedono le righe del paziente di prima (D400). Pazienti e farmaci inventati.
 */

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

function Lines({ patient, seen }: { patient: string; seen: string[] }) {
  const [lines, setLines] = usePersistentState<string[]>(`bozza-prova-${patient}-righe`, []);
  // Ogni disegno arrivato sullo schermo, con il paziente in vista e le sue righe.
  useLayoutEffect(() => {
    seen.push(`${patient}: ${lines.join(', ') || 'nessuna riga'}`);
  });
  return (
    <button type="button" onClick={() => setLines((l) => [...l, `riga di ${patient}`])}>
      Aggiungi
    </button>
  );
}

describe('stato ricordato per paziente sulla stessa pagina (D400)', () => {
  it('passando da un paziente all’altro si vedono subito le sue righe, mai quelle di prima', () => {
    writeStored('bozza-prova-a-righe', ['amlodipina']);
    writeStored('bozza-prova-b-righe', ['ramipril']);
    const seen: string[] = [];
    const { rerender } = render(<Lines patient="a" seen={seen} />);
    rerender(<Lines patient="b" seen={seen} />);
    rerender(<Lines patient="c" seen={seen} />);
    rerender(<Lines patient="a" seen={seen} />);
    expect(seen).toEqual(['a: amlodipina', 'b: ramipril', 'c: nessuna riga', 'a: amlodipina']);
  });

  it('ciò che si aggiunge dopo il passaggio va al paziente in vista', async () => {
    writeStored('bozza-prova-a-righe', ['amlodipina']);
    const seen: string[] = [];
    const { rerender } = render(<Lines patient="a" seen={seen} />);
    rerender(<Lines patient="b" seen={seen} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Aggiungi' }));
    expect(readStored('bozza-prova-b-righe', [])).toEqual(['riga di b']);
    expect(readStored('bozza-prova-a-righe', [])).toEqual(['amlodipina']);
    expect(seen.at(-1)).toBe('b: riga di b');
  });
});

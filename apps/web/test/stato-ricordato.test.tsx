import { render, screen } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePersistentState } from '../src/lib/storage';

/**
 * Lo stato ricordato nella scheda (D68): al montaggio non si rilegge la memoria, che non ha ancora
 * ciò che un altro effetto ha appena scritto. Con StrictMode gli effetti girano due volte, e il
 * referto passato dall'importazione si prende una volta sola: rileggendo, le righe lette sparivano
 * (D370).
 */
let handed: string | null = null;

function Form({ storageKey }: { storageKey: string }) {
  const [v, setV] = usePersistentState(storageKey, { testo: '' });
  useEffect(() => {
    const t = handed;
    handed = null;
    if (t) setV((x) => ({ ...x, testo: t }));
  }, [storageKey]);
  return <p>{v.testo || 'vuoto'}</p>;
}

describe('stato ricordato nella scheda', () => {
  afterEach(() => sessionStorage.clear());

  it('ciò che un effetto scrive una volta sola al montaggio resta, anche con StrictMode', () => {
    handed = 'letto dal referto';
    render(
      <StrictMode>
        <Form storageKey="prova-a" />
      </StrictMode>,
    );
    screen.getByText('letto dal referto');
    expect(JSON.parse(sessionStorage.getItem('prova-a')!)).toEqual({ testo: 'letto dal referto' });
  });

  it('cambiando chiave si legge lo stato dell’altra, e tornando quello di prima', () => {
    sessionStorage.setItem('prova-a', JSON.stringify({ testo: 'di A' }));
    sessionStorage.setItem('prova-b', JSON.stringify({ testo: 'di B' }));
    const { rerender } = render(<Form storageKey="prova-a" />);
    screen.getByText('di A');
    rerender(<Form storageKey="prova-b" />);
    screen.getByText('di B');
    rerender(<Form storageKey="prova-a" />);
    screen.getByText('di A');
  });
});

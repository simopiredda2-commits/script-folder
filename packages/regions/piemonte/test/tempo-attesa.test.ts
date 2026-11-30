import { SimulatedGateway } from '@mmg/integrations';
import { describe, expect, it } from 'vitest';
import { SAR_SEND_TIMEOUT, sarPrescription } from '../integrations/sar';

/**
 * Il tempo di attesa della risposta del SAR (D94, D265, D303): «al momento definiti in 8 secondi»
 * (SIRPED, «Cartelle cliniche MMG e PLS», V06 del 10/04/2026, 3.5.2). La V05 diceva «6-8
 * secondi»: con la V06 anche 7 secondi sono fuori, e la pagina dello studio lo avvisa.
 */
describe('tempo di attesa del SAR (D303)', () => {
  it('8 secondi, dalla V06, detti dalla Regione', () => {
    expect(SAR_SEND_TIMEOUT).toEqual({
      min: 8,
      max: 8,
      indicatedBy: 'La Regione Piemonte',
      source: 'SIRPED, «Cartelle cliniche MMG e PLS», V06, 3.5.2',
    });
  });

  it('il servizio delle ricette del Piemonte lo dà al nucleo', () => {
    expect(sarPrescription(new SimulatedGateway('regional')).sendTimeout).toBe(SAR_SEND_TIMEOUT);
  });
});

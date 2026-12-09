// @vitest-environment node
import type { DeathCertificateInput } from '@mmg/domain/death-certificate';
import { describe, expect, it } from 'vitest';
import { deathBodyOf, numberOf } from '../src/lib/death-certificate';

/**
 * Il corpo della scheda di morte per il servizio (D430): senza la persona e il nome del medico, che
 * il programma prende dalla cartella e dal profilo; le date svuotate nella pagina come null.
 * Persona inventata, cause di prova.
 */
function scheda(): DeathCertificateInput {
  const blank = { text: null, duration: null, unit: null };
  return {
    deceased: { lastName: 'Verdi', firstName: 'Marta', sex: 'F', birthDate: '1940-03-15' },
    deathDate: '',
    ascertainedAt: '',
    infantAge: { value: null, unit: null },
    place: {
      code: '1',
      other: null,
      municipality: 'Comune di prova',
      province: 'xx',
      aslCode: '000',
    },
    diagnosticCheck: false,
    pregnancy: '',
    infant: { birthWeightGrams: null, gestationalWeeks: null, parity: null, motherAge: null },
    sequence: [{ text: 'Causa iniziale di prova', duration: 3, unit: 'anni' }, blank, blank, blank],
    contributing: [blank, blank, blank],
    injury: {
      present: false,
      event: null,
      manner: null,
      atWork: null,
      transport: null,
      vehicle: null,
      role: null,
      accidentType: null,
      counterpart: null,
      date: '',
      time: null,
      placeCode: null,
      placeOther: null,
    },
    doctor: { lastName: 'Marchi', firstName: 'Elena', role: '1', phone: '000 0000001', date: '' },
  };
}

describe('scheda di morte: il corpo per il servizio (D430)', () => {
  it('senza la persona e il nome del medico, date vuote come null, il resto come lo scrive la pagina', () => {
    const body = deathBodyOf(scheda()).scheda;
    expect(body).not.toHaveProperty('deceased');
    expect(body.doctor).toEqual({ role: '1', phone: '000 0000001', date: null });
    expect(body.deathDate).toBeNull();
    expect(body.ascertainedAt).toBeNull();
    expect(body.injury.date).toBeNull();
    expect(body.pregnancy).toBeNull();
    // Il resto lo pulisce il servizio: la provincia in maiuscolo, le righe vuote.
    expect(body.place.province).toBe('xx');
    expect(body.sequence[0]).toEqual({
      text: 'Causa iniziale di prova',
      duration: 3,
      unit: 'anni',
    });
    expect(body.sequence).toHaveLength(4);
  });

  it('i numeri: vuoto come null; se interi e limiti tornano lo dicono i controlli', () => {
    expect(numberOf('')).toBeNull();
    expect(numberOf('  ')).toBeNull();
    expect(numberOf('12')).toBe(12);
    expect(numberOf('0')).toBe(0);
    expect(numberOf('2.5')).toBe(2.5);
    expect(numberOf('dodici')).toBeNull();
  });
});

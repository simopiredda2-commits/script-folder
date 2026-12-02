// @vitest-environment node
import { INAIL_ITALY } from '@mmg/domain/work-injury';
import { describe, expect, it } from 'vitest';
import {
  bodyOf,
  diseaseFromList,
  formOf,
  type ListedDisease,
  type OccupationalDisease,
} from '../src/lib/occupational-disease';

/**
 * Il modulo del certificato di malattia professionale (D320): dal certificato del servizio ai
 * campi della pagina, dai campi al corpo per il servizio, e dalla riga dell'elenco dell'art. 139
 * alla malattia. Lavoratore inventato, nato in un comune immaginario (X001): il codice fiscale non
 * può essere di una persona vera.
 */
function certificate(over: Partial<OccupationalDisease['certificato']> = {}): OccupationalDisease {
  return {
    id: '00000000-0000-4000-8000-000000000011',
    pazienteId: '00000000-0000-4000-8000-000000000012',
    medicoId: '00000000-0000-4000-8000-000000000013',
    stato: 'draft',
    etichettaStato: 'Bozza',
    tipo: 'primo',
    etichettaTipo: 'Primo',
    dataRilascio: '2026-12-02',
    termine: { il: '2026-12-03', stato: 'in_time' },
    certificato: {
      issueIstat: '001272',
      worker: {
        fiscalCode: 'NVNLRT85L09X001Z',
        lastName: 'Inventato',
        firstName: 'Lavoratore',
        sex: 'M',
        birthDate: '1985-07-09',
        citizenship: INAIL_ITALY,
        birthPlace: { nation: INAIL_ITALY, istatCode: '999001' },
        email: null,
        phone: { prefix: '39', number: '0000000000' },
        mobile: null,
        residence: {
          street: 'Via delle Prove',
          number: '1',
          postalCode: '10121',
          place: { nation: INAIL_ITALY, istatCode: '001272' },
          asl: 'TO301',
        },
      },
      work: {
        currentlyWorking: true,
        insuredKind: 'dipendente',
        last: {
          name: 'Officina di prova',
          from: '2001-03-01',
          to: '2020-01-31',
          istatCode: '001272',
          sector: 'industria',
          subsector: 'Fabbricazione di prodotti in metallo',
          task: 'Saldatore',
        },
        lastIsCausing: true,
        risk: 'RUMORE OTOLESIVO',
        riskList: 'I',
        previous: [],
      },
      diseases: [
        {
          inList: true,
          list: 'I',
          code: 'I.2.01.',
          description: 'IPOACUSIA PERCETTIVA BILATERALE',
          icd10: 'H83.3',
          firstDiagnosisDate: '2026-11-20',
        },
      ],
      prognosis: { kind: 'absent' },
      anamnesis: {
        remote: null,
        priorSequelae: false,
        priorSequelaeNotes: null,
        civilInvalid: false,
        inpsInvalid: false,
        otherInvalidity: null,
        recent: null,
      },
      objectiveExam: 'Deficit percettivo bilaterale',
      ...over,
    },
    medico: { fiscalCode: '', lastName: 'Prova', firstName: 'Medica' },
    primoId: null,
    numero: null,
    inviatoIl: null,
    scarto: null,
    modificabile: true,
    scartabile: true,
    numeroDaSegnare: true,
    continuabile: false,
    denuncia139: { dovuta: true, registrabile: false, inviataIl: null, destinatari: null },
  };
}

const row = (over: Partial<ListedDisease> = {}): ListedDisease => ({
  lista: 'I',
  gruppo: '2',
  titoloGruppo: 'MALATTIE DA AGENTI FISICI',
  numeroAgente: '04',
  agente: null,
  lavorazione: 'Lavorazioni svolte in modo non occasionale con movimenti ripetuti',
  sezione: null,
  titolo: 'SINDROME DA SOVRACCARICO BIOMECCANICO DELLA SPALLA:',
  malattia: 'TENDINITE DEL SOVRASPINOSO',
  codice: 'I.2.04.',
  codiceStampato: 'I.2.04.',
  icd10: 'M75.1',
  notaTrascrizione: null,
  notaDecreto: null,
  ...over,
});

describe('modulo del certificato di malattia professionale (D320)', () => {
  it('una registrazione vuota non ferma la pagina: i valori di partenza del modulo', () => {
    const empty = certificate();
    empty.certificato = {} as OccupationalDisease['certificato'];
    const f = formOf(empty);
    expect(f.currentlyWorking).toBe(true);
    expect(f.insuredKind).toBe('dipendente');
    expect(f.lastIsCausing).toBe(true);
    expect(f.conAltraAzienda).toBe(false);
    expect(f.diseases).toEqual([]);
    expect(f.previous).toEqual([]);
    expect(f.prognosis).toEqual({ kind: 'none' });
    expect(f.autopsy).toBeNull();
    expect(f.worker.sex).toBe('M');
  });

  it('dai campi al corpo: le parti non scelte non si mandano', () => {
    const f = formOf(certificate());
    // In attività: la fine del rapporto non si manda. Il datore che ha causato la malattia è lo
    // stesso: il secondo datore non si manda. «Altro» solo con l'assicurato «altro».
    f.insuredOther = 'non va';
    f.causing.name = 'Non va';
    const b = bodyOf(f).certificato;
    expect(b.work.last.to).toBeNull();
    expect(b.work.last.from).toBe('2001-03-01');
    expect(b.work.insuredOther).toBeNull();
    expect(b.work.causing).toBeNull();
    expect(b.work.workplace).toBeNull();
    expect(b.work.otherCompany).toBeNull();
    expect(b.prognosis).toEqual({ kind: 'absent' });
    expect(b.autopsy).toBeNull();

    f.currentlyWorking = false;
    f.insuredKind = 'altro';
    f.insuredOther = '  Lavoratore parasubordinato  ';
    f.lastIsCausing = false;
    f.causing.name = '  Altra officina  ';
    f.conAltraAzienda = true;
    f.otherCompany = { name: ' Cantiere di prova ', istatCode: '001272', postalCode: '' };
    f.workplace = {
      street: 'Via del Lavoro',
      number: '',
      postalCode: '',
      istatCode: '001272',
      asl: 'to301',
    };
    const c = bodyOf(f).certificato;
    expect(c.work.last.to).toBe('2020-01-31');
    expect(c.work.insuredOther).toBe('Lavoratore parasubordinato');
    expect(c.work.causing?.name).toBe('Altra officina');
    expect(c.work.otherCompany).toEqual({
      name: 'Cantiere di prova',
      istatCode: '001272',
      postalCode: null,
    });
    expect(c.work.workplace).toEqual({
      street: 'Via del Lavoro',
      number: null,
      postalCode: null,
      istatCode: '001272',
      asl: 'TO301',
    });
  });

  it('con la morte la prognosi non si manda e l’autopsia sì; senza, l’autopsia no', () => {
    const f = formOf(certificate());
    f.prognosis = { kind: 'normal', start: '2026-12-02', end: '' };
    f.autopsy = true;
    expect(bodyOf(f).certificato.prognosis).toEqual({
      kind: 'normal',
      start: '2026-12-02',
      end: null,
    });
    expect(bodyOf(f).certificato.autopsy).toBeNull();
    f.deathDate = '2026-11-30';
    expect(bodyOf(f).certificato.prognosis).toEqual({ kind: 'none' });
    expect(bodyOf(f).certificato.autopsy).toBe(true);
  });

  it('una malattia fuori dall’elenco non manda lista e codice', () => {
    const f = formOf(certificate());
    f.diseases[0] = { ...f.diseases[0]!, inList: false, description: '  Altra malattia  ' };
    const [d] = bodyOf(f).certificato.diseases;
    expect(d).toEqual({
      inList: false,
      list: null,
      code: null,
      description: 'Altra malattia',
      icd10: 'H83.3',
      firstDiagnosisDate: '2026-11-20',
    });
  });

  it('dalla riga dell’elenco: lista, codice e ICD-10 come stampati, il titolo con la malattia', () => {
    expect(diseaseFromList(row(), '2026-11-20')).toEqual({
      inList: true,
      list: 'I',
      code: 'I.2.04.',
      description: 'SINDROME DA SOVRACCARICO BIOMECCANICO DELLA SPALLA: TENDINITE DEL SOVRASPINOSO',
      icd10: 'M75.1',
      firstDiagnosisDate: '2026-11-20',
    });
    // Le righe dell'agente III.6.10 senza la malattia stampata: la descrizione è l'agente.
    expect(
      diseaseFromList(
        row({
          lista: 'III',
          codice: 'III.6.10.02.',
          titolo: null,
          malattia: null,
          agente: 'AGENTE DI PROVA',
          lavorazione: null,
          icd10: null,
        }),
        '',
      ),
    ).toMatchObject({
      list: 'III',
      code: 'III.6.10.02.',
      description: 'AGENTE DI PROVA',
      icd10: '',
    });
  });
});

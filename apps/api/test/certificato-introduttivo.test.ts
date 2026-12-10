import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildFiscalCode,
  italianDate,
  oldProcedureDeadline,
  romeDay,
  type DisabilityCertificateInput,
} from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, attachment, doctorProfile, patient, patientRelative } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { importCheckedTranscriptions } from './helpers/checked-transcriptions';
import { middayOf } from './helpers/dates';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Certificato medico introduttivo per l'INPS nel servizio (D427): bozza proposta dalla cartella,
 * rappresentante legale dai familiari, controlli, catalogo ICD-9-CM e documentazione del DM
 * 94/2025, documenti fra gli allegati, invio registrato con il numero dell'INPS, procedura
 * previgente dai 70 anni, scarto, scheda in PDF, permessi, registro degli accessi e Oggi. Pazienti
 * e studio inventati, nati in un comune immaginario.
 */
describe('certificato medico introduttivo per l’INPS (D427)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let work: string;
  let today = '';
  let draftId = '';
  let sentId = '';
  let proposed: DisabilityCertificateInput;
  const files = { relazione: '', esami: '', foto: '', anziano: '' };

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = (id: string) => `/api/certificati-introduttivi/${id}`;
  const create = async (patientId: string) => {
    const res = await req(titolare, 'POST', `/api/pazienti/${patientId}/certificati-introduttivi`);
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const at = (ms: number) => new Date(s.clock.now().getTime() + ms).toISOString();
  const messages = (issues: { message: string }[]) => issues.map((i) => i.message);

  /** Il certificato che completa il medico, dai dati proposti: il corpo della richiesta. */
  const complete = (c: DisabilityCertificateInput, documents: string[], over: object = {}) => ({
    certificato: {
      ...c,
      patient: {
        ...c.patient,
        healthCardNumber: '80380000000000000001',
        document: {
          kind: 'Carta d’identità',
          number: 'CA00000XX',
          issuedBy: 'Comune di prova',
          issuedOn: '2022-03-01',
          expiresOn: '2032-03-01',
        },
      },
      representative: c.representative
        ? {
            ...c.representative,
            role: c.representative.role ?? 'genitore_dichiarante',
            birthDate: '1960-02-02',
            birthPlace: 'Comune Due (XX)',
          }
        : null,
      informed: true,
      assessments: ['collocamento_mirato'],
      history: 'Anamnesi e catamnesi di prova.',
      course: 'Decorso cronico.',
      diagnosis: 'Diagnosi di prova.',
      icd9: [{ code: '250.00', description: 'Scritta dalla pagina' }],
      proactiveServices: true,
      documents: documents.map((attachmentId) => ({ attachmentId })),
      doctor: { orderNumber: '12345', place: c.doctor.place, date: c.doctor.date },
      ...over,
    },
  });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    today = romeDay(s.clock.now());
    const year = Number(today.slice(0, 4));
    const [minor, elderly] = [s.patients.titolare[1]!, s.patients.titolare[2]!];
    // Età fisse: un adulto, un minore con la madre, un paziente di 76 anni (legge 50/2026).
    const born: [string, string][] = [
      [s.richPatient, '1980-05-12'],
      [minor, `${year - 10}-01-15`],
      [elderly, `${year - 76}-03-01`],
    ];
    for (const [id, birthDate] of born) {
      const [p] = await t.db
        .select({ lastName: patient.lastName, firstName: patient.firstName, sex: patient.sex })
        .from(patient)
        .where(eq(patient.id, id));
      await t.db
        .update(patient)
        .set({
          birthDate,
          fiscalCode: buildFiscalCode({
            surname: p!.lastName,
            name: p!.firstName,
            birthDate,
            sex: p!.sex,
            placeCode: 'X001',
          }),
          birthPlaceName: 'Comune Uno (XX)',
          phone: '+39 333 0000001',
          email: 'paziente@example.invalid',
          residenceStreet: 'Via delle Prove',
          residenceNumber: '3',
          residencePostalCode: '10100',
          residenceTown: 'Comune di prova',
          residenceProvince: 'xx',
          asl: 'ASL di prova',
        })
        .where(eq(patient.id, id));
    }
    const author = s.users.titolare.id;
    await t.db
      .update(doctorProfile)
      .set({ printPlace: 'Comune di prova' })
      .where(eq(doctorProfile.userId, author));
    await withActor(t.db, author, (tx) =>
      tx.insert(patientRelative).values([
        {
          patientId: s.richPatient,
          role: 'support_administrator',
          lastName: 'Ferri',
          firstName: 'Paolo',
          phone: '+39 333 0000002',
          email: 'ferri@example.invalid',
          healthRepresentation: true,
          createdBy: author,
        },
        {
          patientId: minor,
          role: 'mother',
          lastName: 'Neri',
          firstName: 'Sara',
          phone: '+39 333 0000003',
          email: 'neri@example.invalid',
          createdBy: author,
        },
      ]),
    );
    const file = (patientId: string, filename: string, mediaType: string, sizeBytes: number) => ({
      patientId,
      itemKind: 'prestazione',
      itemKey: 'descrizione:Visita specialistica',
      itemLabel: 'Visita specialistica',
      filename,
      mediaType,
      sizeBytes,
      sha256: '0'.repeat(64),
      storageKey: 'database',
      createdBy: author,
    });
    const rows = await withActor(t.db, author, (tx) =>
      tx
        .insert(attachment)
        .values([
          file(s.richPatient, 'relazione-diabetologica.pdf', 'application/pdf', 300_000),
          file(s.richPatient, 'esami-del-sangue.pdf', 'application/pdf', 120_000),
          file(s.richPatient, 'foto-del-piede.jpg', 'image/jpeg', 90_000),
          file(elderly, 'visita-neurologica.pdf', 'application/pdf', 200_000),
        ])
        .returning({ id: attachment.id }),
    );
    [files.relazione, files.esami, files.foto, files.anziano] = rows.map((r) => r.id) as [
      string,
      string,
      string,
      string,
    ];
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
    work = mkdtempSync(join(tmpdir(), 'mmg-certificato-introduttivo-'));
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('la bozza proposta dalla cartella: paziente, rappresentante legale, medico, luogo e data', async () => {
    const v = await create(s.richPatient);
    expect(v).toMatchObject({
      stato: 'draft',
      minorenne: false,
      settantenne: false,
      modificabile: true,
      invio: null,
    });
    expect(v.certificato.patient).toMatchObject({
      birthDate: '1980-05-12',
      birthPlace: 'Comune Uno (XX)',
      mobile: '+39 333 0000001',
      email: 'paziente@example.invalid',
      healthCardNumber: null,
      residence: {
        street: 'Via delle Prove',
        number: '3',
        town: 'Comune di prova',
        province: 'XX',
        postalCode: '10100',
      },
      domicile: null,
    });
    // L'amministratore di sostegno con la rappresentanza in ambito sanitario.
    expect(v.certificato.representative).toEqual({
      role: 'amministratore_di_sostegno',
      lastName: 'Ferri',
      firstName: 'Paolo',
      fiscalCode: null,
      birthDate: null,
      birthPlace: null,
    });
    // Il medico dal suo profilo; il numero di iscrizione all'ordine non l'ha ancora scritto.
    expect(v.certificato.doctor).toEqual({
      lastName: 'Marchi',
      firstName: 'Elena',
      orderNumber: null,
      place: 'Comune di prova',
      date: today,
    });
    const list = (
      await req(titolare, 'GET', `/api/pazienti/${s.richPatient}/certificati-introduttivi`)
    ).json();
    expect(list.certificati.map((c: { id: string }) => c.id)).toContain(v.id);
    expect(list.allegati.map((a: { nome: string }) => a.nome).sort()).toEqual([
      'esami-del-sangue.pdf',
      'foto-del-piede.jpg',
      'relazione-diabetologica.pdf',
    ]);
    draftId = v.id;
    proposed = v.certificato;
  });

  it('senza le banche dati: i codici non si controllano con il catalogo e la documentazione non si dice', async () => {
    const put = await req(titolare, 'PUT', base(draftId), complete(proposed, [files.relazione]));
    expect(put.statusCode, put.body).toBe(200);
    const v = put.json();
    expect(v.certificato.icd9).toEqual([{ code: '250.00', description: 'Scritta dalla pagina' }]);
    expect(v.certificato.documents).toEqual([
      {
        attachmentId: files.relazione,
        name: 'relazione-diabetologica.pdf',
        size: 300_000,
        mimeType: 'application/pdf',
      },
    ]);
    expect(v.documentazione).toEqual({
      disponibile: false,
      atto: null,
      controllataDa: null,
      patologie: [],
    });
    const check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(check).toEqual({
      problemi: [],
      avvisi: [
        {
          field: 'icd9',
          message:
            'Il catalogo ICD-9-CM non è nelle banche dati: i codici non sono controllati con il catalogo',
        },
      ],
    });
  });

  it('con il catalogo ICD-9-CM e il DM 94/2025: descrizioni dal catalogo e documentazione da allegare', async () => {
    const outcomes = await importCheckedTranscriptions(t.db, work, [
      'icd9cm',
      'documentazione-disabilita',
    ]);
    // L'elenco, il suo indice alfabetico (D455), le aggiunte COVID-19, le sigle (D459) e il DM 94/2025.
    expect(outcomes).toEqual(['importato', 'importato', 'importato', 'importato', 'importato']);
    const v = (
      await req(titolare, 'PUT', base(draftId), complete(proposed, [files.relazione]))
    ).json();
    expect(v.certificato.icd9).toEqual([
      {
        code: '250.00',
        description:
          'Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni',
      },
    ]);
    expect(v.documentazione).toMatchObject({
      disponibile: true,
      controllataDa: 'Persona di prova',
    });
    expect(v.documentazione.atto).toMatch(
      /^Decreto del Ministro della salute 10 aprile 2025, n\. 94/,
    );
    expect(
      v.documentazione.patologie.map((p: { pathology: string; codes: string[] }) => [
        p.pathology,
        p.codes,
      ]),
    ).toEqual([['Diabete mellito di tipo 2', ['250.00']]]);
    // Il diabete di tipo I non è del decreto.
    const type1 = (
      await req(
        titolare,
        'PUT',
        base(draftId),
        complete(proposed, [files.relazione], { icd9: [{ code: '250.01', description: null }] }),
      )
    ).json();
    expect(type1.documentazione.patologie).toEqual([]);
    // Un codice che non è nel catalogo resta come scritto, e il controllo lo dice.
    const unknown = await req(
      titolare,
      'PUT',
      base(draftId),
      complete(proposed, [files.relazione], {
        icd9: [
          { code: '000.0', description: 'Inventato' },
          { code: '340', description: null },
        ],
      }),
    );
    expect(unknown.json().certificato.icd9[0]).toEqual({ code: '000.0', description: 'Inventato' });
    const check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(check).toEqual({
      problemi: [
        { field: 'icd9', message: 'Codice ICD-9-CM che non è nel catalogo in uso: 000.0' },
      ],
      avvisi: [],
    });
  });

  it('i documenti: fra gli allegati del paziente, solo PDF; se uno si toglie, il controllo lo dice', async () => {
    const stranger = await req(
      titolare,
      'PUT',
      base(draftId),
      complete(proposed, ['00000000-0000-4000-8000-000000000000']),
    );
    expect(stranger.statusCode).toBe(400);
    expect(stranger.json().errore).toBe('Documento non trovato fra gli allegati del paziente');
    // L'allegato di un altro paziente non si sceglie.
    expect(
      (await req(titolare, 'PUT', base(draftId), complete(proposed, [files.anziano]))).statusCode,
    ).toBe(400);
    const put = await req(
      titolare,
      'PUT',
      base(draftId),
      complete(proposed, [files.relazione, files.esami, files.foto]),
    );
    expect(put.statusCode, put.body).toBe(200);
    let check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(messages(check.problemi)).toEqual([
      'foto-del-piede.jpg: il servizio dell’INPS accetta solo PDF',
    ]);
    // Gli esami tolti dagli allegati: il certificato li ricorda, il controllo dice che mancano.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(attachment)
        .set({
          removedAt: new Date(),
          removedBy: s.users.titolare.id,
          removeReason: 'Allegato per errore',
        })
        .where(eq(attachment.id, files.esami)),
    );
    check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(messages(check.problemi)).toEqual([
      'foto-del-piede.jpg: il servizio dell’INPS accetta solo PDF',
      'esami-del-sangue.pdf: non è più fra gli allegati del paziente',
    ]);
    const list = (
      await req(titolare, 'GET', `/api/pazienti/${s.richPatient}/certificati-introduttivi`)
    ).json();
    expect(list.allegati.map((a: { nome: string }) => a.nome)).not.toContain(
      'esami-del-sangue.pdf',
    );
    // La scheda di una bozza dice in testa che cosa completare prima dell'invio.
    const pdf = await req(titolare, 'GET', `${base(draftId)}/scheda`);
    expect(pdf.statusCode).toBe(200);
    const text = (await pdfText(pdf.rawPayload)).replace(/\s+/g, ' ');
    expect(text).toContain('Da completare prima dell’invio');
    expect(text).toContain('esami-del-sangue.pdf: non è più fra gli allegati del paziente');
  });

  it('l’invio registrato: senza problemi, non dopo adesso né prima del certificato; poi non si cambia', async () => {
    const v = await create(s.richPatient);
    // Il numero di iscrizione all'ordine dall'ultimo certificato del medico.
    expect(v.certificato.doctor.orderNumber).toBe('12345');
    const sending = (numero: string, inviatoIl: string) =>
      req(titolare, 'POST', `${base(v.id)}/invio`, { numero, inviatoIl });
    const incomplete = await sending('INPS-0001', at(0));
    expect(incomplete.statusCode).toBe(409);
    expect(incomplete.json().errore).toBe(
      'Il certificato ha dati da correggere: «Salva e controlla» dice quali',
    );
    expect(incomplete.json().dettagli.problemi.length).toBeGreaterThan(0);
    await req(titolare, 'PUT', base(v.id), complete(v.certificato, [files.relazione]));
    expect((await sending('INPS-0001', at(5 * 60_000))).json().errore).toBe(
      'L’invio non può essere dopo adesso',
    );
    expect((await sending('INPS-0001', at(-2 * 86_400_000))).json().errore).toBe(
      'L’invio non può essere prima della data del certificato',
    );
    const sent = await sending(' INPS-0001 ', at(0));
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toMatchObject({
      stato: 'sent',
      invio: { numero: 'INPS-0001' },
      modificabile: false,
      scartabile: false,
      procedura: { previgente: false, domandaEntro: null },
    });
    sentId = v.id;
    const edit = await req(titolare, 'PUT', base(v.id), complete(v.certificato, [files.relazione]));
    expect(edit.statusCode).toBe(409);
    expect(edit.json().errore).toBe(
      'Certificato già inviato all’INPS: non si modifica né si scarta; per correggerlo si manda un certificato integrativo',
    );
    expect(
      (await req(titolare, 'POST', `${base(v.id)}/scarta`, { motivo: 'Per prova' })).statusCode,
    ).toBe(409);
    // La scheda del certificato inviato: il numero dell'INPS e i dati nell'ordine dei passaggi.
    const pdf = await req(titolare, 'GET', `${base(v.id)}/scheda`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      `inline; filename="certificato-introduttivo-${today}.pdf"`,
    );
    const text = (await pdfText(pdf.rawPayload)).replace(/\s+/g, ' ');
    for (const part of ['INPS-0001', 'Passaggio 1', 'Passaggio 5', 'Diabete mellito di tipo 2'])
      expect(text, part).toContain(part);
    expect(text).not.toContain('Da completare prima dell’invio');
  });

  it('solo il medico: la segreteria no; il sostituto legge, non cambia il certificato di un altro', async () => {
    const list = `/api/pazienti/${s.richPatient}/certificati-introduttivi`;
    expect((await req(segreteria, 'GET', list)).statusCode).toBe(403);
    expect((await req(segreteria, 'POST', list)).statusCode).toBe(403);
    expect((await req(segreteria, 'GET', base(draftId))).statusCode).toBe(403);
    expect((await req(sostituto, 'GET', base(draftId))).statusCode).toBe(200);
    const edit = await req(sostituto, 'PUT', base(draftId), complete(proposed, [files.relazione]));
    expect(edit.statusCode).toBe(403);
    expect(edit.json().errore).toBe('Il certificato è del medico che l’ha scritto');
    const denied = await t.db
      .select({ outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.sostituto.id),
          eq(accessLog.action, 'modifica_certificato_introduttivo'),
        ),
      );
    expect(denied.map((d) => d.outcome)).toEqual(['negato']);
  });

  it('in Oggi le bozze del medico, senza la diagnosi; alla segreteria niente', async () => {
    const oggi = (await req(titolare, 'GET', '/api/oggi')).json().code.certificatiIntroduttivi;
    const ids = oggi.bozze.map((b: { id: string }) => b.id);
    expect(ids).toContain(draftId);
    expect(ids).not.toContain(sentId);
    expect(oggi.bozze.find((b: { id: string }) => b.id === draftId)).toMatchObject({
      pazienteId: s.richPatient,
    });
    // I codici come parole a sé: un identificativo casuale può contenere «340» (la prova cadeva
    // una volta ogni tanto), mai come parola a sé; nemmeno l'ora, che finisce con «Z».
    expect(JSON.stringify(oggi)).not.toMatch(/\b250\.0|\b340\b|Diabete|Sclerosi/);
    // Le bozze di un altro medico dello studio no.
    const altro = (await req(sostituto, 'GET', '/api/oggi')).json().code.certificatiIntroduttivi;
    expect(altro.bozze.map((b: { id: string }) => b.id)).not.toContain(draftId);
    expect(
      (await req(segreteria, 'GET', '/api/oggi')).json().code.certificatiIntroduttivi,
    ).toBeNull();
  });

  it('paziente minorenne: un genitore come rappresentante, con i suoi recapiti; la qualità la sceglie il medico', async () => {
    const v = await create(s.patients.titolare[1]!);
    expect(v.minorenne).toBe(true);
    expect(v.certificato.representative).toEqual({
      role: null,
      lastName: 'Neri',
      firstName: 'Sara',
      fiscalCode: null,
      birthDate: null,
      birthPlace: null,
    });
    expect(v.certificato.patient).toMatchObject({
      mobile: '+39 333 0000003',
      email: 'neri@example.invalid',
    });
    let check = (await req(titolare, 'POST', `${base(v.id)}/controlla`)).json();
    expect(messages(check.problemi)).toContain(
      'Rappresentante legale: manca in qualità di che cosa',
    );
    await req(titolare, 'PUT', base(v.id), complete(v.certificato, [], { representative: null }));
    check = (await req(titolare, 'POST', `${base(v.id)}/controlla`)).json();
    expect(messages(check.problemi)).toContain(
      'Paziente minorenne: servono i dati del rappresentante legale',
    );
  });

  it('dai 70 anni con le due condizioni: il certificato di prima (D436), con la domanda entro 90 giorni dall’invio', async () => {
    const v = await create(s.patients.titolare[2]!);
    expect(v).toMatchObject({ settantenne: true, procedura: { previgente: false } });
    // Per il certificato di prima la bozza propone anche il sesso e l'ASL di appartenenza.
    expect(v.certificato.procedure).toBe('reform');
    expect(v.certificato.preReform).toMatchObject({
      sex: expect.stringMatching(/^[MF]$/),
      asl: 'ASL di prova',
    });
    const unanswered = (await req(titolare, 'POST', `${base(v.id)}/controlla`)).json();
    expect(messages(unanswered.problemi)).toContain(
      'Paziente di almeno 70 anni: dire se ha almeno una patologia cronica',
    );
    // Con tutte e due le condizioni il certificato della riforma non si manda.
    const both = { elderly: { chronicDisease: true, functionalDecline: true } };
    const reform = (
      await req(
        titolare,
        'PUT',
        base(v.id),
        complete(v.certificato, [files.anziano], {
          ...both,
          icd9: [{ code: '340', description: null }],
        }),
      )
    ).json();
    expect(reform.procedura).toEqual({ previgente: false, domandaEntro: null });
    expect(reform.documentazione.patologie.map((p: { pathology: string }) => p.pathology)).toEqual([
      'Sclerosi multipla',
    ]);
    const refused = (await req(titolare, 'POST', `${base(v.id)}/controlla`)).json();
    expect(refused.problemi).toEqual([
      {
        field: 'procedura',
        message:
          'Paziente di almeno 70 anni con le due condizioni: fino al 31/12/2027 vale il certificato di prima della riforma (messaggio INPS n. 1377/2026)',
      },
    ]);
    // Il certificato di prima: i campi suoi, senza documenti né documentazione del DM 94/2025.
    const put = await req(
      titolare,
      'PUT',
      base(v.id),
      complete(v.certificato, [], {
        ...both,
        procedure: 'pre_reform',
        icd9: [{ code: '340', description: null }],
        declarations: ['neoplasia', 'fatto_di_terzi'],
        preReform: {
          ...v.certificato.preReform,
          objectivity: 'Obiettività di prova.',
          therapy: 'Terapia di prova.',
          purposes: ['handicap', 'invalidita'],
          walking: 'no',
          dailyLife: 'non_mi_esprimo',
          anffas: false,
          intellectualDisability: { code: ' 317 ', description: 'Scritta dalla pagina' },
          commissionSpecialist: '',
        },
      }),
    );
    expect(put.statusCode, put.body).toBe(200);
    const old = put.json();
    expect(old.procedura).toEqual({ previgente: true, domandaEntro: null });
    expect(old.documentazione.patologie).toEqual([]);
    expect(old.certificato.preReform).toMatchObject({
      purposes: ['invalidita', 'handicap'],
      commissionSpecialist: null,
      intellectualDisability: { code: '317' },
    });
    expect(old.certificato.preReform.intellectualDisability.description).not.toBe(
      'Scritta dalla pagina',
    );
    expect((await req(titolare, 'POST', `${base(v.id)}/controlla`)).json()).toEqual({
      problemi: [],
      avvisi: [],
    });
    // Un campo senza la scelta: il problema.
    const missing = (
      await req(
        titolare,
        'PUT',
        base(v.id),
        complete(old.certificato, [], {
          preReform: { ...old.certificato.preReform, anffas: null },
        }),
      )
    ).json();
    expect(missing.certificato.procedure).toBe('pre_reform');
    expect(
      messages((await req(titolare, 'POST', `${base(v.id)}/controlla`)).json().problemi),
    ).toEqual(['Dire se la persona è affetta da patologia di competenza ANFFAS']);
    await req(titolare, 'PUT', base(v.id), complete(old.certificato, []));
    // La scheda nell'ordine del modulo del servizio, con le parole del fac-simile dell'INPS.
    const draft = (
      await pdfText((await req(titolare, 'GET', `${base(v.id)}/scheda`)).rawPayload)
    ).replace(/\s+/g, ' ');
    for (const piece of [
      'Certificato medico introduttivo di prima della riforma',
      'Condizione di non autosufficienza',
      'Sezione 1 – Dati del soggetto',
      'ASL di appartenenza: ASL di prova',
      'Obiettività: Obiettività di prova.',
      'Fine della domanda: Invalidità civile; Handicap',
      'Non in grado di compiere gli atti quotidiani della vita senza assistenza continua: Non mi esprimo',
      'Affetta da malattia neoplastica in atto: sì',
      'Affetta da patologia di competenza ANFFAS: no',
      'messaggio INPS n. 1377/2026',
    ])
      expect(draft).toContain(piece);
    expect(draft).not.toContain('Passaggio 5');
    const sent = (
      await req(titolare, 'POST', `${base(v.id)}/invio`, {
        numero: 'INPS-0002',
        inviatoIl: at(0),
      })
    ).json();
    expect(sent.procedura).toEqual({
      previgente: true,
      domandaEntro: oldProcedureDeadline(today),
    });
    const done = (
      await pdfText((await req(titolare, 'GET', `${base(v.id)}/scheda`)).rawPayload)
    ).replace(/\s+/g, ' ');
    expect(done).toContain(
      `Domanda amministrativa (90 giorni dall’invio) entro: ${italianDate(oldProcedureDeadline(today))}`,
    );
    expect(done).toContain('si consegna al paziente, con il numero del certificato');
  });

  it('lo scarto con il motivo; il registro degli accessi e niente cancellazioni', async () => {
    const short = await req(titolare, 'POST', `${base(draftId)}/scarta`, { motivo: 'no' });
    expect(short.statusCode).toBe(400);
    const discarded = await req(titolare, 'POST', `${base(draftId)}/scarta`, {
      motivo: 'Scritto per errore',
    });
    expect(discarded.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Scritto per errore' },
      modificabile: false,
    });
    expect((await req(titolare, 'GET', `${base(draftId)}/scheda`)).statusCode).toBe(409);
    const seen = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, s.richPatient))
    ).map((a) => a.action);
    for (const a of [
      'lettura_certificati_introduttivi',
      'bozza_certificato_introduttivo',
      'modifica_certificato_introduttivo',
      'controllo_certificato_introduttivo',
      'scheda_certificato_introduttivo',
      'invio_certificato_introduttivo',
      'scarto_certificato_introduttivo',
    ])
      expect(seen, a).toContain(a);
    await expect(t.db.execute(sql`delete from disability_certificate`)).rejects.toThrow();
    await expect(
      t.db.execute(sql`update ref_disability_documentation set item = item || ' '`),
    ).rejects.toThrow();
  });
});

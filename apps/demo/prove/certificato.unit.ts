import { X509Certificate as NodeCertificate } from 'node:crypto';
import { createTestCertificate } from '@mmg/integrations';
import { describe, expect, it } from 'vitest';
import { X509Certificate } from '../src/worker/shims/rsa';

/**
 * Il certificato di `node:crypto` nel browser (D221): il soggetto serve per il campo iss dei token
 * del Gateway, «auth:» o «integrity:» seguito dal nome comune del certificato di firma (16.1, D305).
 * Deve essere uguale a quello di Node, che il programma usa fuori dalla dimostrazione.
 */
describe('certificati nella dimostrazione: il soggetto come in Node', () => {
  it('nome comune e organizzazione, anche con caratteri fuori dall’ASCII', () => {
    for (const opts of [
      { commonName: 'Programma di prova – firma dei token', organization: 'Simulatore Gateway' },
      { commonName: 'Solo il nome' },
    ]) {
      const { der } = createTestCertificate(opts);
      expect(new X509Certificate(der).subject).toBe(new NodeCertificate(der).subject);
    }
  });
});

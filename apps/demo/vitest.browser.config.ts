import { defineConfig } from 'vitest/config';

/**
 * Prove della dimostrazione nel browser (D223). Restano fuori da `pnpm test` perché vogliono la
 * dimostrazione costruita (`pnpm --filter @mmg/demo build`); nella CI hanno un lavoro loro, con
 * Chromium, WebKit e Firefox. Con loro le prove veloci del codice della dimostrazione
 * (`*.unit.ts`), che non vogliono né la costruzione né il browser (D241).
 */
export default defineConfig({
  // La scorta di chiavi della costruzione (vite.config.ts) non serve alle prove veloci: vuota.
  plugins: [
    {
      name: 'dimostrazione-chiavi-vuote',
      resolveId: (id) => (id === 'virtual:demo-rsa-keys' ? '\0demo-rsa-keys' : undefined),
      load: (id) => (id === '\0demo-rsa-keys' ? 'export default [];' : undefined),
    },
  ],
  test: {
    name: 'dimostrazione',
    environment: 'node',
    include: ['prove/**/*.e2e.ts', 'prove/**/*.unit.ts'],
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
});

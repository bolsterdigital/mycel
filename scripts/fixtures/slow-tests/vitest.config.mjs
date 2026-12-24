import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['over.test.mjs'],
    includeTaskLocation: true,
    testTimeout: 4000,
    reporters: ['default', '../../slow-tests.mjs'],
  },
});

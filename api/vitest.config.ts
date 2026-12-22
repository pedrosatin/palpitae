import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/*.d.ts', '**/*.test.ts', '**/*.bench.ts', 'src/testing/**'],
      reporter: ['text-summary', 'lcovonly'],
    },
    setupFiles: ['src/testing/vitest.setup.ts'],
  },
})

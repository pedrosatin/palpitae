export default {
  testRunner: 'vitest',
  tsconfigFile: '',
  mutate: [
    'src/matches/scoring.ts',
    'src/groups/roundStandings.ts',
    'src/predictions/scores.ts',
  ],
  testFiles: [
    'src/matches/scoring*.test.ts',
    'src/groups/roundStandings.test.ts',
    'src/predictions/writeSchemas.test.ts',
  ],
  concurrency: 2,
  reporters: ['clear-text', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
}

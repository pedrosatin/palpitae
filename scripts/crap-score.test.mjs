import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLcov, renderReport, scoreFunctions, toFunction } from './crap-score.mjs';

await test('joins workspace coverage without colliding on identical relative paths', () => {
  const lcov = (source, hits) => `SF:${source}\nDA:2,${hits},checksum\nend_of_record\n`;
  const api = parseLcov(lcov('src\\score.ts', 0), 'api', '/repo');
  const web = parseLcov(lcov('/repo/web/src/score.ts', 1), 'web', '/repo');
  const coverage = new Map([...api, ...web]);
  assert.deepEqual([...coverage.keys()], ['api/src/score.ts', 'web/src/score.ts']);
  assert.match(renderReport([], coverage), /50\.00% \(api: 0\.00%, web: 100\.00%\)/);
});

await test('uses UTF-8 byte spans, including anonymous callbacks and functions with accented names', () => {
  const prefix = '// função\nconst score = ';
  const body = '() => {\n  return 1;\n}';
  const span = { offset: Buffer.byteLength(prefix), length: Buffer.byteLength(body), line: 2 };
  const diagnostic = {
    filename: 'api/src/score.ts',
    message: 'arrow function has a complexity of 1. Maximum allowed is 0.',
    labels: [{ span }],
  };
  const source = Buffer.from(prefix + body);
  const fn = toFunction(diagnostic, source);
  assert.equal(fn.name, 'score');
  assert.equal(fn.endLine, 4);
  assert.equal(toFunction({ ...diagnostic, message: 'function `pontuação` has a complexity of 2.' }, source).name, 'pontuação');
});

await test('scores functions by their own lines and treats uncalled nested functions as uncovered', () => {
  const coverage = parseLcov([
    'SF:src/score.ts', 'FN:1,score', 'FN:3,callback', 'FNDA:1,score', 'FNDA:0,callback',
    'DA:1,1', 'DA:2,0', 'DA:3,1', 'DA:4,0', 'DA:5,1', 'end_of_record',
  ].join('\n'), 'api', '/repo');
  const file = 'api/src/score.ts';
  const functions = [
    { file, name: 'score', start: 0, end: 100, line: 1, endLine: 5, complexity: 4 },
    { file, name: 'callback', start: 20, end: 60, line: 3, endLine: 5, complexity: 3 },
  ];
  assert.deepEqual(
    scoreFunctions(functions, coverage).map(({ name, coverage, crap }) => ({ name, coverage, crap })),
    [{ name: 'callback', coverage: 0, crap: 12 }, { name: 'score', coverage: 0.75, crap: 4.25 }],
  );
});

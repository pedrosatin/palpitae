import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WORKSPACES = ['api', 'web'];
const HOTSPOT_THRESHOLD = 30;
const REPORT_LIMIT = 20;

function parseLcovRecord(section) {
  const lines = new Map(
    [...section.matchAll(/^DA:(\d+),(\d+)/gm)].map(([, line, hits]) => [Number(line), Number(hits)]),
  );
  const calls = new Map(
    [...section.matchAll(/^FNDA:(\d+),(.+)$/gm)].map(([, hits, name]) => [name, Number(hits)]),
  );
  const declarations = Map.groupBy(section.matchAll(/^FN:(\d+),(.+)$/gm), ([, line]) => Number(line));
  const callsByLine = new Map(
    [...declarations].map(([line, entries]) => [line, entries.map(([, , name]) => calls.get(name) ?? 0)]),
  );
  return { lines, callsByLine };
}

export function parseLcov(text, workspace, root) {
  const files = new Map();
  for (const section of text.split(/^end_of_record\r?$/m)) {
    const source = /^SF:(.+)$/m.exec(section)?.[1];
    if (!source) continue;
    const filename = relative(root, resolve(root, workspace, source.replaceAll('\\', '/')));
    files.set(filename, parseLcovRecord(section));
  }
  return files;
}

export function toFunction({ filename, message, labels }, source) {
  const { offset, length, line } = labels[0].span;
  const end = offset + length;
  const prefix = source.subarray(source.lastIndexOf('\n', offset - 1) + 1, offset).toString();
  return {
    file: filename,
    name: /`([^`]+)`/.exec(message)?.[1] ?? /([\w$]+)\s*=\s*(?:async\s*)?$/.exec(prefix)?.[1] ?? '(anônima)',
    complexity: Number(/complexity of (\d+)/.exec(message)[1]),
    start: offset,
    end,
    line,
    endLine: line + source.subarray(offset, end).toString().split('\n').length - 1,
  };
}

function functionCoverage(fn, siblings, { lines, callsByLine }) {
  const calls = callsByLine.get(fn.line);
  if (calls?.every((count) => count === 0)) return 0;
  const nested = siblings.filter((other) => other !== fn && other.start >= fn.start && other.end <= fn.end);
  const ownLines = [...lines].filter(([line]) =>
    line >= fn.line && line <= fn.endLine &&
    !nested.some((child) => line > child.line && line < child.endLine),
  );
  if (!ownLines.length) return calls?.some((count) => count > 0) ? 1 : 0;
  return ownLines.filter(([, count]) => count > 0).length / ownLines.length;
}

export function scoreFunctions(functions, coverage) {
  const byFile = Map.groupBy(functions, ({ file }) => file);
  return functions.map((fn) => {
    const covered = functionCoverage(fn, byFile.get(fn.file), coverage.get(fn.file));
    const complexity = fn.complexity;
    return { ...fn, coverage: covered, crap: complexity ** 2 * (1 - covered) ** 3 + complexity };
  }).sort((a, b) => b.crap - a.crap || a.file.localeCompare(b.file) || a.start - b.start);
}

function lineCoverage(files) {
  const counts = files.flatMap(({ lines }) => [...lines.values()]);
  if (!counts.length) throw new Error('Nenhuma linha encontrada no relatório LCOV.');
  return counts.filter((count) => count > 0).length / counts.length;
}

function percent(ratio) {
  return `${(100 * ratio).toFixed(2)}%`;
}

export function renderReport(scored, coverage) {
  const counts = WORKSPACES.map((workspace) => {
    const files = [...coverage].filter(([file]) => file.startsWith(`${workspace}/`));
    return `${workspace}: ${percent(lineCoverage(files.map(([, record]) => record)))}`;
  });
  const hotspots = scored.filter(({ crap }) => crap > HOTSPOT_THRESHOLD).length;
  return [
    '## Cobertura e CRAP score',
    '',
    `Cobertura de linhas: ${percent(lineCoverage([...coverage.values()]))} (${counts.join(', ')}).`,
    `Funções: ${scored.length}. CRAP > ${HOTSPOT_THRESHOLD}: ${hotspots}.`,
    '',
    '| CRAP | Complexidade | Cobertura de linhas | Função | Local |',
    '| ---: | ---: | ---: | --- | --- |',
    ...scored.slice(0, REPORT_LIMIT).map(({ file, line, name, complexity, coverage, crap }) =>
      `| ${crap.toFixed(2)} | ${complexity} | ${percent(coverage)} | \`${name.replaceAll('|', '\\|')}\` | ${file}:${line} |`,
    ),
  ].join('\n');
}

function complexityDiagnostics(root) {
  const temp = mkdtempSync(join(tmpdir(), 'palpitae-crap-'));
  try {
    const config = join(temp, 'oxlintrc.json');
    writeFileSync(config, JSON.stringify({
      plugins: [],
      categories: { correctness: 'off' },
      rules: { 'eslint/complexity': ['error', { max: 0 }] },
    }));
    const result = spawnSync(join(root, 'node_modules/.bin/oxlint'), [
      '-c', config, '--disable-nested-config', '-f', 'json', ...WORKSPACES.map((ws) => `${ws}/src`),
    ], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0 && result.status !== 1) {
      throw new Error(`Oxlint encerrou com ${result.status ?? result.signal}: ${result.stderr}`);
    }
    const { diagnostics } = JSON.parse(result.stdout);
    return diagnostics.filter(({ code }) => code === 'eslint(complexity)');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const coverage = new Map(WORKSPACES.flatMap((workspace) => [
    ...parseLcov(readFileSync(join(root, workspace, 'coverage/lcov.info'), 'utf8'), workspace, root),
  ]));
  const sources = new Map();
  const functions = complexityDiagnostics(root)
    .filter(({ filename }) => coverage.has(filename))
    .map((diagnostic) => {
      const { filename } = diagnostic;
      if (!sources.has(filename)) sources.set(filename, readFileSync(join(root, filename)));
      return toFunction(diagnostic, sources.get(filename));
    });

  if (!functions.length) throw new Error('Nenhuma função do Oxlint correspondeu aos arquivos do LCOV.');
  console.log(renderReport(scoreFunctions(functions, coverage), coverage));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();

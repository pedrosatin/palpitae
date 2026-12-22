import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const METRIC_OXLINT_RULES = new Set([
  "eslint(complexity)",
  "eslint(max-lines-per-function)",
  "eslint(max-depth)",
  "eslint(max-nested-callbacks)",
  "eslint(max-params)",
]);

const METRIC_QLTY_RULES = new Set([
  "qlty:function-complexity",
  "qlty:file-complexity",
  "qlty:nested-control-flow",
  "qlty:return-statements",
  "qlty:function-parameters",
  "qlty:similar-code",
  "qlty:identical-code",
]);

function run(command, args, cwd, accepted = [0]) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (!accepted.includes(result.status)) {
    throw new Error([command, ...args, "exited", result.status ?? result.signal, result.stderr, result.stdout].join(" "));
  }
  return result.stdout;
}

function sourceLine(cwd, filename, line) {
  return readFileSync(resolve(cwd, filename), "utf8").split("\n")[line - 1]?.trim();
}

export function normalizeMetricMessage(rule, message) {
  if (METRIC_OXLINT_RULES.has(rule) || METRIC_QLTY_RULES.has(rule)) {
    return message.replace(/\d+/g, "N");
  }
  return message;
}

export function extractMetricValue(rule, message, properties) {
  if (typeof properties?.actual === "number") return properties.actual;
  if (METRIC_OXLINT_RULES.has(rule)) {
    const match = message.match(/(?:complexity of |\()(\d+)\)?\. Maximum/) ?? message.match(/\d+/);
    return match ? Number(match[1] ?? match[0]) : null;
  }
  return null;
}

export function buildOxlintFinding({ filename, code, message, severity, labels }, cwd, renames = new Map(), readLine = sourceLine) {
  const line = labels?.[0]?.span?.line;
  const canonical = renames.get(filename) ?? filename;
  const normalizedMessage = normalizeMetricMessage(code, message);
  const metric = extractMetricValue(code, message);
  return {
    key: JSON.stringify([canonical, code, normalizedMessage, line && readLine(cwd, filename, line)]),
    location: [filename, line ?? 1].join(":"),
    rule: code,
    message,
    severity,
    metric,
  };
}

export function buildQltyFinding(result, cwd, renames = new Map(), readLine = sourceLine) {
  const locations = [...result.locations, ...(result.relatedLocations ?? [])];
  const primary = locations[0].physicalLocation;
  const primaryFile = decodeURIComponent(primary.artifactLocation.uri);
  const canonicalPrimary = renames.get(primaryFile) ?? primaryFile;

  let anchors;
  if (result.ruleId === "qlty:file-complexity") {
    anchors = [canonicalPrimary];
  } else if (result.ruleId === "qlty:function-complexity" && result.partialFingerprints?.["function.name"]) {
    anchors = [canonicalPrimary, result.partialFingerprints["function.name"]];
  } else {
    anchors = locations
      .map(({ physicalLocation }) => {
        const filename = decodeURIComponent(physicalLocation.artifactLocation.uri);
        const line = physicalLocation.region.startLine;
        return JSON.stringify([renames.get(filename) ?? filename, readLine(cwd, filename, line)]);
      })
      .sort();
  }

  const normalizedMessage = normalizeMetricMessage(result.ruleId, result.message.text);
  const metric = extractMetricValue(result.ruleId, result.message.text, result.properties);
  return {
    key: JSON.stringify([result.ruleId, normalizedMessage, result.properties?.structural_hash, anchors]),
    location: [primaryFile, primary.region.startLine].join(":"),
    rule: result.ruleId,
    message: result.message.text,
    metric,
  };
}

export function newFindings(baseline, current) {
  const buckets = new Map();
  for (const item of baseline) {
    const list = buckets.get(item.key) ?? [];
    list.push(item.metric ?? null);
    buckets.set(item.key, list);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => (a ?? -Infinity) - (b ?? -Infinity));
  }

  return current.filter((finding) => {
    if (finding.severity === "error") return true;
    const list = buckets.get(finding.key);
    if (!list || list.length === 0) return true;
    if (finding.metric == null) {
      list.shift();
      return false;
    }
    const idx = list.findIndex((baseMetric) => baseMetric == null || finding.metric <= baseMetric);
    if (idx !== -1) {
      list.splice(idx, 1);
      return false;
    }
    return true;
  });
}

function oxlintFindings(root, cwd, renames = new Map()) {
  const output = run(join(root, "node_modules/.bin/oxlint"), ["api", "web", "scripts", "-f", "json"], cwd, [0, 1]);
  return JSON.parse(output).diagnostics.map((diag) => buildOxlintFinding(diag, cwd, renames));
}

function qltyFindings(cwd, renames = new Map()) {
  const output = run(process.env.QLTY_BIN ?? "qlty", ["smells", "--all", "--quiet", "--sarif", "--no-upgrade-check"], cwd);
  return JSON.parse(output).runs.flatMap(({ results }) =>
    results.map((result) => buildQltyFinding(result, cwd, renames)),
  );
}

function prepareBaseline(root, baseline) {
  copyFileSync(join(root, ".oxlintrc.json"), join(baseline, ".oxlintrc.json"));
  mkdirSync(join(baseline, ".qlty"), { recursive: true });
  copyFileSync(join(root, ".qlty/qlty.toml"), join(baseline, ".qlty/qlty.toml"));
  symlinkSync(join(root, "node_modules"), join(baseline, "node_modules"), "dir");

  for (const workspace of ["api", "web"]) {
    const lockfile = join(workspace, "package-lock.json");
    if (readFileSync(join(root, lockfile)).equals(readFileSync(join(baseline, lockfile)))) {
      symlinkSync(join(root, workspace, "node_modules"), join(baseline, workspace, "node_modules"), "dir");
    } else {
      run("npm", ["ci", "--no-audit", "--no-fund"], join(baseline, workspace));
    }
  }
}

export function analysisUpstream(baseRef) {
  return baseRef === "dev" ? "origin/dev" : "origin/main";
}

function main() {
  const qltyBin = process.env.QLTY_BIN ?? "qlty";
  run(qltyBin, ["--version"], process.cwd());

  const root = run("git", ["rev-parse", "--show-toplevel"], process.cwd()).trim();
  const upstream = analysisUpstream(process.env.GITHUB_BASE_REF);
  const base = run("git", ["merge-base", "HEAD", upstream], root).trim();
  const renameFields = run("git", ["diff", "--find-renames", "--diff-filter=R", "--name-status", "-z", base], root).split("\0");
  const renames = new Map();
  for (let index = 0; index + 2 < renameFields.length; index += 3) {
    renames.set(renameFields[index + 2], renameFields[index + 1]);
  }
  const temporaryRoot = process.env.RUNNER_TEMP ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "worktrees");
  mkdirSync(temporaryRoot, { recursive: true });
  const temporary = mkdtempSync(join(temporaryRoot, "palpitae-static-analysis-"));
  const baseline = join(temporary, "base");

  let worktreeAdded = false;
  const cleanup = () => {
    if (worktreeAdded && existsSync(baseline)) {
      spawnSync("git", ["worktree", "remove", "--force", baseline], { cwd: root });
      worktreeAdded = false;
    }
    rmSync(temporary, { recursive: true, force: true });
  };
  const onSignal = (signal) => {
    cleanup();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    run("git", ["worktree", "add", "--detach", baseline, base], root);
    worktreeAdded = true;
    prepareBaseline(root, baseline);
    const oxlint = newFindings(oxlintFindings(root, baseline), oxlintFindings(root, root, renames));
    const qlty = newFindings(qltyFindings(baseline), qltyFindings(root, renames));
    for (const finding of [...oxlint, ...qlty]) {
      console.error(finding.location, finding.rule, finding.message);
    }
    console.log("Compared with", base, "-", oxlint.length, "blocking Oxlint findings and", qlty.length, "new Qlty findings.");
    if (oxlint.length + qlty.length > 0) process.exitCode = 1;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    cleanup();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

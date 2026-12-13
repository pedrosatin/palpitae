import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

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

function oxlintFindings(root, cwd, renames = new Map()) {
  const output = run(join(root, "node_modules/.bin/oxlint"), ["api", "web", "scripts", "-f", "json"], cwd, [0, 1]);
  return JSON.parse(output).diagnostics.map(({ filename, code, message, severity, labels }) => {
    const line = labels[0]?.span.line;
    return {
      key: JSON.stringify([renames.get(filename) ?? filename, code, message, line && sourceLine(cwd, filename, line)]),
      location: [filename, line ?? 1].join(":"),
      rule: code,
      message,
      severity,
    };
  });
}

function qltyFindings(cwd, targets, renames = new Map()) {
  const output = run(process.env.QLTY_BIN ?? "qlty", ["smells", ...targets, "--quiet", "--sarif", "--no-upgrade-check"], cwd);
  return JSON.parse(output).runs.flatMap(({ results }) => results.map((result) => {
    const locations = [...result.locations, ...(result.relatedLocations ?? [])];
    const anchors = locations.map(({ physicalLocation }) => {
      const filename = decodeURIComponent(physicalLocation.artifactLocation.uri);
      const line = physicalLocation.region.startLine;
      return JSON.stringify([renames.get(filename) ?? filename, sourceLine(cwd, filename, line)]);
    }).sort();
    const { artifactLocation, region } = locations[0].physicalLocation;
    return {
      key: JSON.stringify([result.ruleId, result.message.text, result.properties?.structural_hash, anchors]),
      location: [artifactLocation.uri, region.startLine].join(":"),
      rule: result.ruleId,
      message: result.message.text,
    };
  }));
}

function newFindings(baseline, current) {
  const counts = new Map();
  for (const { key } of baseline) counts.set(key, (counts.get(key) ?? 0) + 1);
  return current.filter(({ key, severity }) => {
    const remaining = counts.get(key) ?? 0;
    if (remaining > 0) counts.set(key, remaining - 1);
    return remaining === 0 || severity === "error";
  });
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

const root = run("git", ["rev-parse", "--show-toplevel"], process.cwd()).trim();
const upstream = "origin/main";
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

run("git", ["worktree", "add", "--detach", baseline, base], root);
try {
  prepareBaseline(root, baseline);
  const oxlint = newFindings(oxlintFindings(root, baseline), oxlintFindings(root, root, renames));
  const qlty = newFindings(qltyFindings(baseline, ["--all"]), qltyFindings(root, ["--upstream", upstream], renames));
  for (const finding of [...oxlint, ...qlty]) {
    console.error(finding.location, finding.rule, finding.message);
  }
  console.log("Compared with", base, "-", oxlint.length, "blocking Oxlint findings and", qlty.length, "new Qlty findings.");
  if (oxlint.length + qlty.length > 0) process.exitCode = 1;
} finally {
  run("git", ["worktree", "remove", "--force", baseline], root);
  rmdirSync(temporary);
}

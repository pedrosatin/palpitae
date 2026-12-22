import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analysisUpstream, buildOxlintFinding, buildQltyFinding, newFindings } from "../.github/scripts/static-analysis-pr.mjs";

const stubReadLine = () => "function extract() {";

void describe("static-analysis-pr gate", () => {
  void it("allows improving Oxlint complexity and blocks worsening it", () => {
    const base = [
      buildOxlintFinding(
        {
          filename: "scripts/comments-check.mjs",
          code: "eslint(complexity)",
          message: "Function 'extract' has a complexity of 72. Maximum allowed is 20.",
          severity: "warning",
          labels: [{ span: { line: 10 } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    ];
    const improved = [
      buildOxlintFinding(
        {
          filename: "scripts/comments-check.mjs",
          code: "eslint(complexity)",
          message: "Function 'extract' has a complexity of 71. Maximum allowed is 20.",
          severity: "warning",
          labels: [{ span: { line: 10 } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    ];
    const worse = [
      buildOxlintFinding(
        {
          filename: "scripts/comments-check.mjs",
          code: "eslint(complexity)",
          message: "Function 'extract' has a complexity of 73. Maximum allowed is 20.",
          severity: "warning",
          labels: [{ span: { line: 10 } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    ];

    assert.equal(newFindings(base, improved).length, 0);
    assert.equal(newFindings(base, worse).length, 1);
  });

  void it("anchors qlty:file-complexity by file only (ignoring line 1 edits)", () => {
    const base = [
      buildQltyFinding(
        {
          ruleId: "qlty:file-complexity",
          message: { text: "File with high complexity (count = 50)" },
          properties: { actual: 50 },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 1 } } }],
        },
        ".",
        new Map(),
        () => "import foo from 'bar';",
      ),
    ];
    const headWithHeaderComment = [
      buildQltyFinding(
        {
          ruleId: "qlty:file-complexity",
          message: { text: "File with high complexity (count = 50)" },
          properties: { actual: 50 },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 1 } } }],
        },
        ".",
        new Map(),
        () => "// comment",
      ),
    ];
    assert.equal(newFindings(base, headWithHeaderComment).length, 0);
  });

  void it("anchors qlty:function-complexity by function.name fingerprint", () => {
    const base = [
      buildQltyFinding(
        {
          ruleId: "qlty:function-complexity",
          message: { text: "Function with high complexity (count = 25): run" },
          properties: { actual: 25 },
          partialFingerprints: { "function.name": "run" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 10 } } }],
        },
        ".",
        new Map(),
        () => "export function run(a: string) {",
      ),
    ];
    const headChangedSig = [
      buildQltyFinding(
        {
          ruleId: "qlty:function-complexity",
          message: { text: "Function with high complexity (count = 24): run" },
          properties: { actual: 24 },
          partialFingerprints: { "function.name": "run" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 10 } } }],
        },
        ".",
        new Map(),
        () => "export function run(a: string, b?: number) {",
      ),
    ];
    assert.equal(newFindings(base, headChangedSig).length, 0);
  });

  void it("allows reducing Qlty nesting that still exceeds the limit", () => {
    const [base, improved, worse] = [5, 4, 6].map((depth) =>
      buildQltyFinding(
        {
          ruleId: "qlty:nested-control-flow",
          message: { text: `Deeply nested control flow (level = ${depth})` },
          properties: { actual: depth, threshold: 4 },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 10 } } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    );

    assert.deepEqual(newFindings([base], [improved]), []);
    assert.deepEqual(newFindings([base], [worse]), [worse]);
  });

  void it("blocks a new duplication clone even when replacing an old clone in the same file", () => {
    const base = [
      buildQltyFinding(
        {
          ruleId: "qlty:similar-code",
          message: { text: "Found 20 lines of similar code in 2 locations" },
          properties: { structural_hash: "hash-old" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 10 } } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    ];
    const head = [
      buildQltyFinding(
        {
          ruleId: "qlty:similar-code",
          message: { text: "Found 20 lines of similar code in 2 locations" },
          properties: { structural_hash: "hash-new" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "api/src/a.ts" }, region: { startLine: 10 } } }],
        },
        ".",
        new Map(),
        stubReadLine,
      ),
    ];
    assert.equal(newFindings(base, head).length, 1);
  });
});

void describe("base da análise estática", () => {
  void it("compara com o destino da PR e usa main na execução local", () => {
    assert.equal(analysisUpstream("dev"), "origin/dev");
    assert.equal(analysisUpstream("main"), "origin/main");
    assert.equal(analysisUpstream(""), "origin/main");
  });
});

// SARIF 2.1.0 reporter: machine-readable output for GitHub code scanning
// (`github/codeql-action/upload-sarif`) and any SARIF viewer.
//
// Mapping: dxlint severity -> SARIF level (error|warning|note), findings ->
// results, rule catalog -> driver.rules (only rules that produced findings
// are listed, so ruleIndex stays a simple 0-based array).
import { ALL_RULES } from '../rules/index.js';

export const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
export const SARIF_VERSION = '2.1.0';
const LEVEL = { error: 'error', warning: 'warning', info: 'note' };

export function renderSarif(report, { rules = ALL_RULES } = {}) {
  const used = new Set(report.findings.map((f) => f.ruleId));
  const ruleIndex = new Map();
  const sarifRules = [];
  for (const rule of rules) {
    if (!used.has(rule.id)) continue;
    ruleIndex.set(rule.id, sarifRules.length);
    sarifRules.push({
      id: rule.id,
      shortDescription: { text: rule.title },
      defaultConfiguration: { level: LEVEL[rule.severity] ?? 'warning' },
    });
  }

  const results = report.findings.map((f) => {
    const entry = {
      ruleId: f.ruleId,
      level: LEVEL[f.severity] ?? 'warning',
      message: { text: f.message },
    };
    if (ruleIndex.has(f.ruleId)) entry.ruleIndex = ruleIndex.get(f.ruleId);
    if (f.location?.path) {
      const physicalLocation = { artifactLocation: { uri: f.location.path } };
      if (Number.isFinite(f.location.line)) physicalLocation.region = { startLine: f.location.line };
      entry.locations = [{ physicalLocation }];
    }
    return entry;
  });

  return `${JSON.stringify({
    version: SARIF_VERSION,
    $schema: SARIF_SCHEMA,
    runs: [
      {
        tool: {
          driver: {
            name: 'dxlint',
            informationUri: 'https://github.com/shivang-jindal/dxlint',
            version: report.tool?.version ?? '0.0.0',
            rules: sarifRules,
          },
        },
        results,
      },
    ],
  }, null, 2)}\n`;
}

// SARIF 2.1.0 reporter: valid structure, severity mapping, locations.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderSarif, SARIF_SCHEMA, SARIF_VERSION } from '../src/reporters/sarif.js';

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(BASE, 'src', 'cli.js');
const MIXED = path.join(BASE, 'test', 'fixtures', 'golden', 'mixed');

const REPORT = {
  tool: { name: 'dxlint', version: '9.9.9' },
  findings: [
    { ruleId: 'community/license', severity: 'error', message: 'no LICENSE', location: { path: 'LICENSE' } },
    { ruleId: 'docs/changelog', severity: 'info', message: 'no CHANGELOG', location: { path: 'CHANGELOG.md', line: 3 } },
    { ruleId: 'custom/unknown', severity: 'warning', message: 'not in catalog' },
  ],
};

const RULES = [
  { id: 'community/license', title: 'License', severity: 'error' },
  { id: 'docs/changelog', title: 'Changelog', severity: 'info' },
];

describe('sarif reporter', () => {
  const doc = JSON.parse(renderSarif(REPORT, { rules: RULES }));
  const run = doc.runs[0];

  test('document header is SARIF 2.1.0 with the canonical schema', () => {
    assert.equal(doc.version, SARIF_VERSION);
    assert.equal(doc.$schema, SARIF_SCHEMA);
    assert.equal(run.tool.driver.name, 'dxlint');
    assert.equal(run.tool.driver.version, '9.9.9');
  });

  test('rules with findings are indexed consistently', () => {
    assert.deepEqual(run.tool.driver.rules.map((r) => r.id), ['community/license', 'docs/changelog']);
    assert.equal(run.results[0].ruleIndex, 0);
    assert.equal(run.results[1].ruleIndex, 1);
    assert.equal(run.results[2].ruleIndex, undefined, 'unknown rule has no index');
  });

  test('severity maps to SARIF levels and locations carry the line', () => {
    assert.deepEqual(run.results.map((r) => r.level), ['error', 'note', 'warning']);
    assert.equal(run.results[0].locations[0].physicalLocation.artifactLocation.uri, 'LICENSE');
    assert.deepEqual(run.results[1].locations[0].physicalLocation.region, { startLine: 3 });
    assert.equal(run.results[2].locations, undefined);
  });

  test('CLI --format sarif emits a parseable SARIF document', () => {
    const res = spawnSync(process.execPath, [CLI, MIXED, '--format', 'sarif'], { encoding: 'utf8', cwd: BASE });
    assert.equal(res.status, 1, 'findings still set exit 1');
    const out = JSON.parse(res.stdout);
    assert.equal(out.version, '2.1.0');
    assert.equal(out.runs[0].results.length, 2);
    assert.equal(out.runs[0].tool.driver.name, 'dxlint');
  });
});

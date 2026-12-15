// Baseline support: freeze existing findings, then ratchet down.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fingerprint,
  indexBaseline,
  loadBaseline,
  serializeBaseline,
  filterScan,
  BASELINE_VERSION,
} from '../src/baseline.js';

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(BASE, 'src', 'cli.js');
const MIXED = path.join(BASE, 'test', 'fixtures', 'golden', 'mixed');

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: BASE });
}

const FINDING = {
  ruleId: 'community/license',
  severity: 'error',
  message: 'missing LICENSE',
  location: { path: 'LICENSE' },
};

describe('baseline unit', () => {
  test('fingerprint is ruleId|path and normalizes backslashes', () => {
    assert.equal(fingerprint(FINDING), 'community/license|LICENSE');
    assert.equal(
      fingerprint({ ...FINDING, location: { path: 'docs\\guide.md' } }),
      'community/license|docs/guide.md',
    );
    assert.equal(fingerprint({ ruleId: 'x/y' }), 'x/y|');
  });

  test('serialize -> load roundtrip suppresses the same findings', () => {
    const text = serializeBaseline([FINDING, { ...FINDING }], { toolVersion: '0.1.0', now: 'T' });
    const doc = JSON.parse(text);
    assert.equal(doc.version, BASELINE_VERSION);
    assert.equal(doc.entries.length, 1, 'duplicate fingerprints are stored once');
    const set = loadBaseline(text, 'baseline.json');
    assert.ok(set.has('community/license|LICENSE'));
  });

  test('loadBaseline rejects non-baseline and broken JSON with the file name', () => {
    assert.throws(() => loadBaseline('{', 'b.json'), /b\.json: invalid JSON/);
    assert.throws(() => loadBaseline('{"version":2,"entries":[]}', 'b.json'), /not a dxlint baseline/);
    assert.throws(() => loadBaseline('{"version":1}', 'b.json'), /not a dxlint baseline/);
  });

  test('filterScan recomputes status and counts suppressed findings', () => {
    const scan = {
      results: [
        { id: 'a', findings: [FINDING], status: 'fail' },
        { id: 'b', findings: [{ ruleId: 'docs/changelog', severity: 'info', location: { path: 'CHANGELOG.md' } }], status: 'warning' },
        { id: 'c', findings: [], status: 'pass' },
      ],
      findings: [],
      ruleErrors: [],
    };
    const set = indexBaseline(['community/license|LICENSE']);
    const out = filterScan(scan, set);
    assert.equal(out.suppressed, 1);
    assert.equal(out.results[0].status, 'pass');
    assert.equal(out.results[0].findings.length, 0);
    assert.equal(out.results[1].status, 'warning');
    assert.equal(out.findings.length, 1);
  });
});

describe('baseline cli', () => {
  test('write then apply: exit 1 without baseline, exit 0 with it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxlint-baseline-'));
    const file = path.join(dir, 'baseline.json');
    try {
      const before = run([MIXED]);
      assert.equal(before.status, 1);
      const write = run([MIXED, '--write-baseline', file]);
      assert.equal(write.status, 0, write.stderr);
      assert.match(write.stderr, /baseline written/);
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(doc.entries.length, 2);

      const after = run([MIXED, '--baseline', file]);
      assert.equal(after.status, 0);
      assert.match(after.stderr, /2 finding\(s\) suppressed by baseline/);

      // The report is built from the filtered scan: no findings remain.
      const json = run([MIXED, '--baseline', file, '--format', 'json']);
      assert.equal(JSON.parse(json.stdout).findings.length, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a malformed baseline is a usage error (exit 2)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxlint-baseline-'));
    const file = path.join(dir, 'bad.json');
    try {
      fs.writeFileSync(file, '{"version": 99}', 'utf8');
      const res = run([MIXED, '--baseline', file]);
      assert.equal(res.status, 2);
      assert.match(res.stderr, /not a dxlint baseline/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

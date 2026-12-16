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
    const text = serializeBaseline([FINDING, { ...FINDING }], { toolVersion: '0.1.0', target: 'repo-a', targetId: 'npm:repo-a' });
    const doc = JSON.parse(text);
    assert.equal(doc.version, BASELINE_VERSION);
    assert.equal(doc.entries.length, 1, 'duplicate fingerprints are stored once');
    assert.equal(doc.target, 'repo-a');
    assert.equal(doc.targetId, 'npm:repo-a');
    const loaded = loadBaseline(text, 'baseline.json');
    assert.equal(loaded.target, 'repo-a');
    assert.equal(loaded.targetId, 'npm:repo-a');
    assert.ok(loaded.entries.has('community/license|LICENSE'));
    // deterministic: the same findings serialize to the same bytes
    assert.equal(text, serializeBaseline([FINDING], { toolVersion: '0.1.0', target: 'repo-a', targetId: 'npm:repo-a' }));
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

  test('a baseline from another target is refused (never silently applied)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxlint-baseline-'));
    const file = path.join(dir, 'other.json');
    try {
      const partial = path.join(BASE, 'test', 'fixtures', 'golden', 'partial');
      const write = run([MIXED, '--write-baseline', file]);
      assert.equal(write.status, 0, write.stderr);
      const res = run([partial, '--baseline', file]);
      assert.equal(res.status, 2);
      assert.match(res.stderr, /was generated for/);
      // Same repo, different spelling of the target: accepted via package identity.
      const same = run([path.resolve(MIXED), '--baseline', file]);
      assert.equal(same.status, 0, same.stderr);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('--baseline and --write-baseline together are rejected; write errors are clean', () => {
    const together = run([MIXED, '--baseline', 'x.json', '--write-baseline', 'y.json']);
    assert.equal(together.status, 2);
    assert.match(together.stderr, /mutually exclusive/);

    const missingDir = path.join(os.tmpdir(), `dxlint-missing-${Date.now()}`, 'b.json');
    const res = run([MIXED, '--write-baseline', missingDir]);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /cannot write baseline/);
    assert.doesNotMatch(res.stderr, /internal error/);
  });

  test('regenerating a baseline is byte-identical', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxlint-baseline-'));
    const a = path.join(dir, 'a.json');
    const b = path.join(dir, 'b.json');
    try {
      assert.equal(run([MIXED, '--write-baseline', a]).status, 0);
      assert.equal(run([MIXED, '--write-baseline', b]).status, 0);
      assert.equal(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

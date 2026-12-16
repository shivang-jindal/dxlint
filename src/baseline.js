// Baseline support: freeze today's findings so an existing repository can
// adopt dxlint without fixing everything first, then ratchet down over time.
//
// A baseline entry is identified by `ruleId|path` (line numbers and messages
// move too often to be stable). That is deliberately coarse: suppressing a
// rule for a file hides every instance in that file until the entry is
// removed. `dxlint --write-baseline` regenerates the file from the current
// scan, so shrinking it is a one-command operation.

export const BASELINE_VERSION = 1;

/** Stable identity of a finding across line shifts and message edits. */
export function fingerprint(finding) {
  const ruleId = finding?.ruleId ?? '';
  const path = (finding?.location?.path ?? '').replace(/\\/g, '/');
  return `${ruleId}|${path}`;
}

/** Turn parsed baseline entries into a lookup set. */
export function indexBaseline(entries) {
  const set = new Set();
  for (const entry of entries ?? []) {
    const fp = typeof entry === 'string' ? entry : entry?.fingerprint;
    if (typeof fp === 'string' && fp !== '') set.add(fp);
  }
  return set;
}

/** Parse a baseline file. Throws a descriptive Error on malformed input. */
export function loadBaseline(text, file = 'baseline') {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: invalid JSON (${err.message})`);
  }
  if (!data || data.version !== BASELINE_VERSION || !Array.isArray(data.entries)) {
    throw new Error(`${file}: not a dxlint baseline (expected version ${BASELINE_VERSION} with an entries array)`);
  }
  return {
    entries: indexBaseline(data.entries),
    target: typeof data.target === 'string' ? data.target : null,
    targetId: typeof data.targetId === 'string' ? data.targetId : null,
  };
}

/** Serialize the current findings as a baseline document (deduped, sorted). */
export function serializeBaseline(findings, { toolVersion = null, target = null, targetId = null } = {}) {
  const byFingerprint = new Map();
  for (const f of findings ?? []) {
    const fp = fingerprint(f);
    if (byFingerprint.has(fp)) continue;
    byFingerprint.set(fp, {
      fingerprint: fp,
      ruleId: f.ruleId,
      path: f.location?.path ?? null,
      severity: f.severity,
      message: f.message,
    });
  }
  // Plain code-unit sort: localeCompare would make the file depend on the
  // machine's locale, and the baseline is meant to be committed and diffed.
  const entries = [...byFingerprint.values()].sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : 0));
  const doc = {
    version: BASELINE_VERSION,
    tool: 'dxlint',
    toolVersion,
    target,
    targetId,
    entries,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/**
 * Remove baselined findings from a scan. Rule statuses are recomputed so the
 * report and grade describe what is still actionable, not what was suppressed.
 * Returns a new scan object plus the number of suppressed findings.
 */
export function filterScan(scan, baselineSet) {
  let suppressed = 0;
  const results = scan.results.map((result) => {
    if (!result.findings || result.findings.length === 0) return result;
    const kept = result.findings.filter((f) => !baselineSet.has(fingerprint(f)));
    suppressed += result.findings.length - kept.length;
    if (kept.length === result.findings.length) return result;
    const status = kept.length === 0
      ? 'pass'
      : kept.some((f) => f.severity === 'error') ? 'fail' : 'warning';
    return { ...result, findings: kept, status };
  });
  return {
    results,
    findings: results.flatMap((r) => r.findings),
    ruleErrors: scan.ruleErrors,
    suppressed,
  };
}

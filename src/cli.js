#!/usr/bin/env node
// dxlint CLI — subcommands: lint (default), fix, explain, rules, badge.
// Exit codes: 0 pass · 1 findings at/above --fail-on · 2 usage/config.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { systemClock } from './clock.js';
import { createContext } from './context.js';
import { runScan, parseRuleFilter } from './engine.js';
import { computeGrade, meetsMinGrade, GRADE_ORDER } from './grade.js';
import { ALL_RULES, getRule, groupOfRule } from './rules/index.js';
import { buildReport, renderJson } from './reporters/json.js';
import { renderTerminal } from './reporters/terminal.js';
import { renderMarkdown } from './reporters/md.js';
import { renderGithub } from './reporters/github.js';
import { renderSarif } from './reporters/sarif.js';
import { renderBadge } from './reporters/badge.js';
import { planFixes, applyFixes } from './fix.js';
import { loadBaseline, serializeBaseline, filterScan } from './baseline.js';

const COMMANDS = ['lint', 'fix', 'explain', 'rules', 'badge'];
const KNOWN_NOT_IMPLEMENTED = ['init', 'scan'];
const FORMATS = ['terminal', 'json', 'md', 'github', 'sarif'];
const TIERS = ['cheap', 'api', 'container'];
const FAIL_ON = ['error', 'warning', 'info', 'none'];
const SEVERITY_RANK = { info: 1, warning: 2, error: 3 };

class UsageError extends Error {}

export const TOOL_VERSION = readVersion();
function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const SHORT_USAGE = `Try 'dxlint --help' for usage.`;

const HELP = `dxlint — the contributor experience linter

Usage:
  dxlint [path] [options]         lint a repository (default command)
  dxlint fix [path] [options]     create missing community files (dry-run by default)
  dxlint explain <rule-id>        show a rule's docs, rationale, and examples
  dxlint rules [--format json]    list the rule catalog
  dxlint badge [path] [--out f]   write a Shields.io badge JSON file

Options:
  --format terminal|json|md|github|sarif
                              report format (default: terminal; github emits
                              Actions workflow-command annotations; sarif is
                              SARIF 2.1.0 for code scanning upload)
  --output <file>             write the report to a file instead of stdout
  --fail-on <severity>        error|warning|info|none (default: error)
  --strict                    shorthand for --fail-on warning
  --min-grade <letter>        exit 1 when the overall grade is below this
                              letter (A+, A, A-, B+, B, B-, C+, C, C-, D, F)
  --rules <list>              comma-separated rule ids/globs; prefix ! to exclude
                              (e.g. --rules 'community/*,!community/license')
  --tier <tier>               cheap|api|container (default: cheap)
  --baseline <file>           suppress findings recorded in a baseline file
  --write-baseline <file>     record the current findings as a baseline, exit 0
  --apply                     (fix) write the files; without it, fix is a dry run
  --dry-run                   (fix) force a dry run (the default)
  --out <file>                (badge) output path (default: <path>/dxlint-badge.json)
  -h, --help                  show help
  -V, --version               show version

Exit codes:
  0  pass (no findings at/above --fail-on)
  1  findings at/above --fail-on
  2  usage or configuration error

Examples:
  dxlint ./myrepo
  dxlint ./myrepo --format json --output dxlint.report.json
  dxlint fix ./myrepo --apply
  dxlint explain community/license
  dxlint badge ./myrepo --out badge.json
`;

function parseArgs(argv) {
  const out = {
    positionals: [],
    help: false,
    version: false,
    strict: false,
    apply: false,
    dryRun: false,
    format: null,
    output: null,
    failOn: null,
    minGrade: null,
    rules: null,
    tier: null,
    out: null,
    baseline: null,
    writeBaseline: null,
  };
  const valueFlags = {
    '--format': 'format',
    '--output': 'output',
    '--fail-on': 'failOn',
    '--min-grade': 'minGrade',
    '--rules': 'rules',
    '--tier': 'tier',
    '--out': 'out',
    '--baseline': 'baseline',
    '--write-baseline': 'writeBaseline',
  };
  const boolFlags = {
    '--help': 'help',
    '-h': 'help',
    '--version': 'version',
    '-V': 'version',
    '--strict': 'strict',
    '--apply': 'apply',
    '--dry-run': 'dryRun',
  };

  let i = 0;
  while (i < argv.length) {
    let arg = argv[i];
    if (arg === '--') {
      out.positionals.push(...argv.slice(i + 1));
      break;
    }
    let inline;
    if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    if (arg in boolFlags) {
      if (inline !== undefined) throw new UsageError(`${arg} does not take a value`);
      out[boolFlags[arg]] = true;
      i += 1;
      continue;
    }
    if (arg in valueFlags) {
      let value;
      if (inline !== undefined) {
        value = inline;
      } else {
        value = argv[i + 1];
        if (value === undefined) throw new UsageError(`${arg} requires a value`);
        i += 1;
      }
      out[valueFlags[arg]] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') {
      throw new UsageError(`unknown option: ${arg}`);
    }
    out.positionals.push(arg);
    i += 1;
  }
  return out;
}

function resolveTarget(p) {
  const abs = path.resolve(p ?? process.cwd());
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    throw new UsageError(`path does not exist: ${p}`);
  }
  if (!st.isDirectory()) throw new UsageError(`not a directory: ${p}`);
  return abs;
}

function pick(value, allowed, flag) {
  if (value === null || value === undefined) return null;
  if (!allowed.includes(value)) {
    throw new UsageError(`invalid value for ${flag}: ${value} (expected ${allowed.join('|')})`);
  }
  return value;
}

function exitCodeFor(findings, failOn) {
  if (failOn === 'none') return 0;
  const threshold = SEVERITY_RANK[failOn];
  return findings.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0;
}

/**
 * Portable identity of a target: its npm package name when it has one.
 * Absolute paths would bind a committed baseline to one machine.
 */
function targetIdentity(ctx) {
  try {
    const pkg = JSON.parse(ctx.fs.readFile('package.json') ?? 'null');
    return pkg && typeof pkg.name === 'string' && pkg.name !== '' ? `npm:${pkg.name}` : null;
  } catch {
    return null;
  }
}

function warnIfRulesMatchedNothing(ruleFilter, scan, io) {
  // A typo'd --rules include (e.g. "docs/existsnce") matches nothing and the
  // run would exit 0 having linted zero rules — say so on stderr.
  if (ruleFilter.include.length > 0 && scan.results.length === 0) {
    io.stderr.write(
      `dxlint: --rules matched no rules (${ruleFilter.include.join(', ')}) — nothing was linted\n`,
    );
  }
}

/**
 * Canonical absolute form of a target path, used to bind a baseline written
 * without a package identity. Relative spellings are resolved against the cwd
 * at write time, so "." can no longer match every repository.
 */
function canonicalTarget(p) {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync.native(abs);
  } catch {
    return abs;
  }
}

function sameTarget(a, b) {
  const ca = canonicalTarget(a);
  const cb = canonicalTarget(b);
  return process.platform === 'win32' ? ca.toLowerCase() === cb.toLowerCase() : ca === cb;
}

async function runLint(args, io) {
  const format = pick(args.format, FORMATS, '--format') ?? 'terminal';
  const failOn = args.failOn ?? (args.strict ? 'warning' : 'error');
  pick(failOn, FAIL_ON, '--fail-on');
  let minGrade = null;
  if (args.minGrade !== null && args.minGrade !== undefined) {
    minGrade = String(args.minGrade).trim().toUpperCase();
    if (!GRADE_ORDER.includes(minGrade)) {
      throw new UsageError(`invalid value for --min-grade: ${args.minGrade} (expected ${GRADE_ORDER.join('|')})`);
    }
  }
  const tier = pick(args.tier, TIERS, '--tier') ?? 'cheap';
  if (args.baseline && args.writeBaseline) {
    throw new UsageError('--baseline and --write-baseline are mutually exclusive');
  }

  const targetArg = args.positionals[0] ?? null;
  const target = targetArg ?? '.';
  const abs = resolveTarget(targetArg);
  const ctx = io.makeContext(abs);
  const targetId = targetIdentity(ctx);
  const ruleFilter = parseRuleFilter(args.rules);
  let scan = await runScan({
    rules: ALL_RULES,
    ctx,
    tier,
    ruleFilter,
  });
  warnIfRulesMatchedNothing(ruleFilter, scan, io);
  if (args.writeBaseline) {
    try {
      fs.writeFileSync(
        args.writeBaseline,
        serializeBaseline(scan.findings, { toolVersion: TOOL_VERSION, target: canonicalTarget(abs), targetId }),
        'utf8',
      );
    } catch (err) {
      throw new UsageError(`cannot write baseline to ${args.writeBaseline}: ${err.message}`);
    }
    io.stderr.write(
      `dxlint: baseline written to ${args.writeBaseline} (${scan.findings.length} finding(s))\n`,
    );
    return 0;
  }
  if (args.baseline) {
    let loaded;
    try {
      loaded = loadBaseline(fs.readFileSync(args.baseline, 'utf8'), args.baseline);
    } catch (err) {
      throw new UsageError(err.message);
    }
    // A baseline from another repository silently hides real findings
    // (review finding). Identity is the npm package name when available, so
    // the same repo addressed as "." or an absolute path still matches.
    if (loaded.targetId !== null || targetId !== null) {
      if (loaded.targetId !== targetId) {
        throw new UsageError(
          `baseline ${args.baseline} was generated for ${loaded.targetId ?? 'an unidentified target'}, not ${targetId ?? 'this one'} — regenerate it or lint the original target`,
        );
      }
    } else if (loaded.target !== null) {
      if (!path.isAbsolute(loaded.target)) {
        // Pre-canonicalisation baselines stored the raw positional (".").
        // It cannot be verified against this repository, but refusing old
        // files outright would break every existing baseline: warn and apply.
        io.stderr.write(
          `dxlint: baseline ${args.baseline} records the relative target "${loaded.target}" and cannot be verified against this repository — regenerate it with --write-baseline to bind it\n`,
        );
      } else if (!sameTarget(loaded.target, abs)) {
        throw new UsageError(
          `baseline ${args.baseline} was generated for "${loaded.target}", not "${abs}" — regenerate it or lint the original target`,
        );
      }
    } else {
      // Version-1 files may predate any target binding: keep them working,
      // but say that the identity could not be checked.
      io.stderr.write(
        `dxlint: baseline ${args.baseline} records no target and cannot be verified against this repository — regenerate it with --write-baseline to bind it\n`,
      );
    }
    const filtered = filterScan(scan, loaded.entries);
    if (filtered.suppressed > 0) {
      io.stderr.write(`dxlint: ${filtered.suppressed} finding(s) suppressed by baseline\n`);
    }
    scan = filtered;
  }
  const grade = computeGrade(scan.results);
  const report = buildReport({
    target,
    tier,
    toolVersion: TOOL_VERSION,
    scan,
    grade,
  });

  const text =
    format === 'json'
      ? renderJson(report)
      : format === 'md'
        ? renderMarkdown(report)
        : format === 'github'
          ? renderGithub(report)
          : format === 'sarif'
            ? renderSarif(report)
            : renderTerminal(report);

  if (args.output) {
    fs.writeFileSync(args.output, text, 'utf8');
    io.stdout.write(`dxlint: report written to ${args.output}\n`);
  } else {
    io.stdout.write(text);
  }
  if (minGrade && !meetsMinGrade(grade.letter, minGrade)) {
    io.stderr.write(`dxlint: grade ${grade.letter} is below --min-grade ${minGrade}\n`);
    return 1;
  }
  return exitCodeFor(scan.findings, failOn);
}

async function runFix(args, io) {
  if (args.baseline || args.writeBaseline) {
    throw new UsageError('--baseline/--write-baseline are only supported by lint, not fix');
  }
  const dryRun = !args.apply;
  const targetArg = args.positionals[0] ?? null;
  const abs = resolveTarget(targetArg);
  const ctx = io.makeContext(abs);
  // --rules/--tier are global options: fix must plan from the same selection
  // lint would report, not silently fix every rule in the catalog.
  const tier = pick(args.tier, TIERS, '--tier') ?? 'cheap';
  const ruleFilter = parseRuleFilter(args.rules);
  const scan = await runScan({ rules: ALL_RULES, ctx, tier, ruleFilter });
  warnIfRulesMatchedNothing(ruleFilter, scan, io);
  const { plan, errors } = await planFixes({ scan, ctx });

  for (const e of errors) {
    io.stderr.write(`dxlint: fix failed for ${e.ruleId}: ${e.error}\n`);
  }

  if (dryRun) {
    if (plan.length === 0) {
      io.stdout.write('dxlint fix: nothing to do — every mechanical fix is already applied.\n');
      return errors.length ? 2 : 0;
    }
    io.stdout.write(
      `dxlint fix: dry run — would create ${plan.length} file${plan.length === 1 ? '' : 's'}:\n\n`,
    );
    for (const item of plan) {
      io.stdout.write(`  + ${item.path}   (rule: ${item.ruleId})\n`);
      const lines = item.content.split('\n');
      const shown = lines.slice(0, 12);
      for (const line of shown) io.stdout.write(`      | ${line}\n`);
      if (lines.length > 12) io.stdout.write(`      | … (+${lines.length - 12} more lines)\n`);
      io.stdout.write('\n');
    }
    io.stdout.write('No files were written. Re-run with --apply to create them.\n');
    return errors.length ? 2 : 0;
  }

  const created = applyFixes(abs, plan);
  if (created.length === 0) {
    io.stdout.write('dxlint fix: nothing to do — every mechanical fix is already applied.\n');
  } else {
    io.stdout.write(`dxlint fix: created ${created.length} file${created.length === 1 ? '' : 's'}:\n`);
    for (const p of created) io.stdout.write(`  + ${p}\n`);
  }
  return errors.length ? 2 : 0;
}

async function runExplain(args, io) {
  const id = args.positionals[0];
  if (!id) throw new UsageError('explain requires a rule id (e.g. dxlint explain community/license)');
  const rule = getRule(id);
  if (!rule) {
    const hint = ALL_RULES.filter((r) => r.id.includes(id)).map((r) => r.id);
    throw new UsageError(
      `unknown rule: ${id}${hint.length ? `\ndid you mean: ${hint.join(', ')}` : ''}`,
    );
  }
  const fixable =
    rule.fixable === 'generate' ? 'generate (dxlint fix creates missing files)' : rule.fixable ? 'yes' : 'no';
  io.stdout.write(
    `${rule.id} — ${rule.title}\n` +
      `severity: ${rule.severity} · tier: ${rule.tier} · group: ${groupOfRule(rule)} · fixable: ${fixable}` +
      `${rule.deferred ? ' · status: deferred to v1' : ''}\n\n` +
      `${rule.docs}\n`,
  );
  return 0;
}

async function runRules(args, io) {
  const format = pick(args.format, ['terminal', 'json'], '--format') ?? 'terminal';
  const catalog = ALL_RULES.map((r) => ({
    id: r.id,
    title: r.title,
    severity: r.severity,
    tier: r.tier,
    group: groupOfRule(r),
    fixable: r.fixable || false,
    deferred: !!r.deferred,
    summary: r.docs.split('\n')[0],
    docs: r.docs,
  }));
  if (format === 'json') {
    io.stdout.write(JSON.stringify(catalog, null, 2) + '\n');
    return 0;
  }  const idw = Math.max(...catalog.map((c) => c.id.length));
  for (const c of catalog) {
    const fix = c.fixable === 'generate' ? 'generate' : c.fixable ? 'fixable' : 'report';
    io.stdout.write(
      `${c.id.padEnd(idw)}  ${c.severity.padEnd(7)} ${c.tier.padEnd(9)} ${fix.padEnd(8)} ${c.title}\n`,
    );
  }
  const cheap = catalog.filter((c) => c.tier === 'cheap').length;
  const deferred = catalog.filter((c) => c.deferred).length;
  io.stdout.write(
    `\n${catalog.length} rules · ${cheap} cheap (v0) · ${deferred} deferred to v1 (api/container tiers)\n`,
  );
  return 0;
}

async function runBadge(args, io) {
  const targetArg = args.positionals[0] ?? null;
  const abs = resolveTarget(targetArg);
  const ctx = io.makeContext(abs);
  const scan = await runScan({ rules: ALL_RULES, ctx, tier: 'cheap' });
  const grade = computeGrade(scan.results);
  const outPath = path.resolve(args.out ?? path.join(abs, 'dxlint-badge.json'));
  fs.writeFileSync(outPath, renderBadge(grade.letter), 'utf8');
  io.stdout.write(`dxlint: wrote ${outPath} (grade ${grade.letter})\n`);
  return 0;
}

export async function main(argv, deps = {}) {
  const io = {
    stdout: deps.stdout ?? process.stdout,
    stderr: deps.stderr ?? process.stderr,
    clock: deps.clock ?? systemClock,
    makeContext:
      deps.makeContext ??
      ((root) => createContext({ root, clock: deps.clock ?? systemClock })),
  };

  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    io.stderr.write(`dxlint: ${err.message}\n${SHORT_USAGE}\n`);
    return 2;
  }

  if (args.version) {
    io.stdout.write(`dxlint ${TOOL_VERSION}\n`);
    return 0;
  }
  if (args.help) {
    io.stdout.write(HELP);
    return 0;
  }

  const first = args.positionals[0];
  let command = 'lint';
  let rest = args.positionals;
  if (COMMANDS.includes(first)) {
    command = first;
    rest = args.positionals.slice(1);
  } else if (KNOWN_NOT_IMPLEMENTED.includes(first)) {
    io.stderr.write(`dxlint: '${first}' is not implemented in v0 (see README "v0 status")\n${SHORT_USAGE}\n`);
    return 2;
  }
  args.positionals = rest;

  try {
    switch (command) {
      case 'lint':
        return await runLint(args, io);
      case 'fix':
        return await runFix(args, io);
      case 'explain':
        return await runExplain(args, io);
      case 'rules':
        return await runRules(args, io);
      case 'badge':
        return await runBadge(args, io);
      default:
        throw new UsageError(`unknown command: ${command}`);
    }
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr.write(`dxlint: ${err.message}\n${SHORT_USAGE}\n`);
      return 2;
    }
    io.stderr.write(`dxlint: internal error: ${err instanceof Error ? err.stack : String(err)}\n`);
    return 2;
  }
}

function samePath(a, b) {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

const isDirectRun =
  process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url));
if (isDirectRun) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

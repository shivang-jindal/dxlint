# dxlint â€” the contributor experience linter

[![ci](https://github.com/shivang-jindal/dxlint/actions/workflows/ci.yml/badge.svg)](https://github.com/shivang-jindal/dxlint/actions/workflows/ci.yml)

> **Lint your repository's onboarding. Get a grade. Get a fix PR.**
> ESLint for the thing that decides whether strangers ever contribute.

**Archetype:** CLI + GitHub Action + badge Â· **Buzz:** ðŸ”¥ðŸ”¥ðŸ”¥ðŸ”¥ Â· **Build speed:** Fast

---

## Install

Requires Node.js >= 20. Zero dependencies â€” nothing to install besides this package.

```bash snipci="skip reason=install"
npm install -g dxlint    # or: npx @nexhigh/dxlint --help (no install)
dxlint --help
```

## 60-second demo

```bash snipci="skip reason=demo"
node src/cli.js lint ./myrepo
```

## The problem

Open source has a leaking-bucket problem and nobody measures it. A well-meaning
newcomer:

1. lands on the README â†’ quickstart is 3 years stale
2. clones â†’ `npm test` fails on a fresh machine
3. reads CONTRIBUTING â†’ it's a wall of text with no "where do I start?"
4. opens a PR â†’ CI takes 47 minutes, then nobody reviews for 3 weeks
5. leaves. Silently. You never get the data point.

Maintainers can't see any of this. Coverage has a percentage, security has
audits, dependencies have bots â€” **contributor experience has nothing.**

## The idea

```bash
$ dxlint ./myrepo
  CONTRIBUTING.md exists                      âœ…
  README quickstart runs (fresh clone)        âœ…  42s
  npm test passes from clean checkout         âŒ  missing devDependency
  CI feedback < 10 min                        âš ï¸  p50 = 34 min
  good first issue exists & is < 90d stale    âŒ  oldest is 411 days
  Issue + PR templates                        âœ…
  Median first response on PRs                âš ï¸  11 days
  SECURITY.md                                 âŒ

  Grade: C+    â†’ dxlint fix  (opens a PR with 4 mechanical fixes)
  â†’ JSON + badge + full report at dxlint.report
```

~30 rules, grouped: **docs**, **build**, **ci**, **triage**, **community**.
Each rule is deterministic, documented, and has an auto-fix where one exists.
`dxlint fix` opens a PR with only mechanical changes (templates, labels, badges,
broken quickstart) â€” never opinionated rewrites.

## Why it wins

- **Grade culture works.** Lighthouse, security scorecards, Core Web Vitals â€”
  people optimize public numbers. A grade *is* the distribution.
- **Every rule is a shareable insight.** "Your good-first-issues are 411 days
  stale" gets retweeted. That's free marketing per scan.
- **Two audiences, one artifact.** Contributors read the grade before choosing
  where to spend an evening; maintainers fix it.
- **Composable:** `snipci` powers the quickstart rule; `issue-radar` powers the
  triage rules; `firstday` consumes the grade to decide if a repo is
  newcomer-ready.

## Who wants it

Maintainers of any repo >500 stars, foundations (CNCF, Apache, Mozilla) that
want portfolio-wide DX metrics, and companies that measure OSS program health.

## Features

**v0 (weekend):** 10 rules, terminal + JSON + markdown report.
**v1:** GitHub Action, badge endpoint, `dxlint fix` PR bot, 30 rules, monorepo
support, baseline file (`dxlint-baseline.json`) so you can ratchet.
**v2:** org dashboard (grade every repo you own), trend lines, rule marketplace
(community-contributed rules â€” *this* is how it becomes a platform), scheduled
scans with rotted-issue alerts.

### Rule starters
| Rule | Fix |
|------|-----|
| `build/fresh-clone` | `npm test`/`make test` in clean container | report only |
| `docs/quickstart-runs` | snippet executes | via `snipci` |
| `ci/feedback-latency` | p50 < 10 min | report + sharding hints |
| `triage/gfi-freshness` | `good first issue` < 90d | label suggestions |
| `triage/pr-response` | median < 7d | report |
| `community/templates` | issue + PR templates | auto-generate |
| `community/security` | SECURITY.md + private reporting | auto-generate |
| `community/codeowners` | CODEOWNERS coverage | suggest |
| `docs/license` | LICENSE at root + SPDX in package manifest | auto-generate |

## Architecture

```
repo checkout (shallow, cached)
   â”œâ”€ filesystem rules      (templates, files, licenses, CODEOWNERS)
   â”œâ”€ git-history rules     (response times, rotted issues, PR latency)
   â”œâ”€ GitHub API rules      (labels, discussions, security policy)
   â””â”€ container probes      (fresh-clone build/test â€” cached by lockfile hash)
        â”‚
        â–¼
  engine: rule registry (WASM or TS plugins) â†’ findings[]
        â”‚
        â–¼
  reporters: terminal Â· JSON Â· markdown Â· badge Â· PR
```

Container probes are the expensive part â€” run them on `main` only and cache by
lockfile hash. Everything else is <2s.

## Growth loop

1. **Badge in README:** `dxlint: A+`. Instant culture, same as coverage.
2. `dxlint scan top-1000` weekly report: "the median popular repo grades B."
   Annual "State of Contributor Experience" report â€” huge link magnet.
3. Rule marketplace: community writes rules for Go/Rust/Ruby specifics; each
   rule author promotes their own rule.
4. Foundations adopt it as a program health metric â†’ institutional distribution.

## Competitors & wedge

| Existing | Gap you exploit |
|----------|-----------------|
| OpenSSF Scorecard | Security/governance focused, not contributor UX |
| All Contributors bot | Recognition, not measurement |
| Lighthouse / Core Web Vitals | Web pages, not repos |
| Community Health Analytics (CHAOSS) | Academic, heavy, no grade, no fixes |

**Wedge:** one grade + auto-fix PRs + rules that actually hurt
(`fresh-clone`, `gfi-freshness`).

## 48-hour MVP

1. Day 1: 10 filesystem + git-history rules, zero GitHub API. Terminal table.
2. Day 2 AM: JSON + markdown reporters + badge file + Action wrapper.
3. Day 2 PM: scan 30 well-known repos, publish the grade table. The table *is*
   the launch.

## Monetization (open core)

- Free: CLI, Action, badge, all rules for public repos.
- **Team:** private repos, trend history, org dashboard, custom rules, rotted-
  issue alerts, SSO.

## Risks

- **Grades feel like public shaming.** Frame as *progress* (baseline + ratchet),
  never rank-and-shame individuals by default.
- **Rule bikeshedding.** Ship opinions, accept RFCs, keep the core list small.
- **Container probes are heavy.** Cache aggressively; make them optional.

---

## Build & test

dxlint v0 is plain Node.js: **Node â‰¥ 20, ESM, zero runtime dependencies** â€”
no `npm install`, no lockfile, node builtins only.

```bash
node --test test/          # the whole suite (this is also `npm test`)
node src/cli.js --help     # CLI help (exits 0)
node src/cli.js lint ./myrepo
node src/cli.js explain community/license
node src/cli.js rules --format json
node src/cli.js fix ./myrepo            # dry run: previews files it would create
node src/cli.js fix ./myrepo --apply    # creates only missing files, idempotent
node src/cli.js badge ./myrepo --out badge.json
```

Notes for contributors:

- **Injectable everything.** Rules never touch globals: the fs accessor, the
  git exec, and the clock are injected through the context
  (`src/context.js`), so tests run against a frozen clock and fake git
  history. Findings never embed absolute paths or timestamps, which makes
  `--format json` byte-identical across runs.
- **Fixture hygiene.** Every test stages `test/fixtures/**` copies into a
  temp directory first and pins mtimes relative to the injected clock;
  nothing under `test/fixtures/` is ever modified (temp-dir writes only).
- **`test/index.js`** discovers the `*.test.js` files so the mandated
  `node --test test/` invocation runs the full suite on every supported Node
  version (modern Node treats a directory argument to `--test` as a literal
  path, so the directory provides its own runnable entry).

## v0 status

Implemented (the README's "v0 (weekend)" scope, SPEC Â§3â€“Â§6 for the cheap
tier):

- **Rule engine** â€” `Rule { id, title, severity, tier, fixable, docs,
  evaluate(ctx), fix?(ctx, finding) }`. Findings carry a newcomer-framed
  message, evidence, remediation, location, and a `fixable` flag. Every rule
  runs inside its own try/catch: a crashing rule is reported as a rule error
  (and excluded from the grade denominator) â€” it never aborts the scan.
- **Exactly 10 cheap-tier rules**, zero network, zero containers:

  | Rule | Check |
  |------|-------|
  | `community/license` | LICENSE at root + SPDX field in package.json/pyproject/Cargo.toml, consistent |
  | `community/contributing` | exists, â‰¤ 12 months stale (git log â†’ file mtime fallback), has a getting-started section |
  | `community/code-of-conduct` | CODE_OF_CONDUCT.md present |
  | `community/security` | SECURITY.md / .github/SECURITY.md with a private contact channel |
  | `community/templates` | â‰¥ 1 issue template + a PR template |
  | `community/codeowners` | CODEOWNERS covers â‰¥ 80% of top-level paths |
  | `docs/readme-quickstart` | README has install + usage snippets in fences |
  | `docs/changelog` | exists + touched in the last 90 days |
  | `build/test-command` | one documented command runs tests (scripts.test / Makefile / README) |
  | `build/lockfile` | lockfile committed for each detected ecosystem |

- **Grading exactly per SPEC Â§5** â€” per-rule pass=1 / warning=.5 / fail=0;
  severity weights error 3 / warning 2 / info 1; group weights docs .20,
  build .25, ci .20, triage .20, community .15; the letter thresholds from
  the spec. Rules that didn't run (skipped, tier not selected, rule error)
  are **excluded from the denominator** and every report shows coverage:
  `Grade: A- (91.42) â€” 10/12 rules evaluated (83.3%)`. Because v0 has no
  ci/triage rules, present-group weights renormalize over the groups that
  actually ran â€” a grade never silently improves because checks vanished.
- **Reporters** â€” terminal (findings grouped by severity + newcomer
  narrative + grade + `dxlint fix` hint), `--format json` (stable schema,
  deterministic), `--format md`, and `dxlint badge` writing Shields JSON.
- **`--format github`** â€” GitHub Actions workflow commands: one
  `::<level> file=<path>,line=<line>,col=<col>,title=<ruleId>::<message>`
  annotation per finding, with the level matching the finding severity
  (`error` / `warning` / `notice`) and GH `%%/%0D/%0A` escaping, plus a final
  `::notice::dxlint: <grade> grade, <N> findings` summary line
- **`dxlint fix`** â€” dry-run by default (lists the files it *would* create
  with content previews); `--apply` creates only missing files (LICENSE stub
  with an SPDX note, SECURITY.md, CODE_OF_CONDUCT.md, issue/PR templates),
  never edits existing prose, never deletes, and is idempotent â€” a second
  run is a no-op. Honors `--rules`/`--tier` so it fixes exactly the selection
  `dxlint lint` would report (a `--rules` filter that matches nothing warns).
- **`dxlint explain <rule-id>`** and **`dxlint rules [--format json]`** over
  the full catalog.
- Exit codes: `0` pass Â· `1` findings at/above `--fail-on` (or a grade below
  `--min-grade`) Â· `2` usage. `--min-grade <letter>` gates CI on the overall
  grade independently of `--fail-on`.

**Deferred to v1 (documented, not silently dropped):** the api-tier
`triage/gfi-freshness` (needs the cached GitHub API) and the container-tier
`build/fresh-clone` (needs container probes) are declared in the catalog but
evaluate to *skipped* with a reason, are reported under "NOT EVALUATED", and
stay out of the grade denominator â€” so the default run honestly reports
`10/12 rules evaluated` at every `--tier`. Also not in v0: `fix --pr`, `init`,
the Action wrapper, and `dxlint-rule-*` plugin discovery.

Tests: **113 passing** (`node --test test/`) â€” per-rule pass/fail fixture
pairs asserting exact findings, golden grade tests (A+ / A- / coverage
denominator cases), fix idempotence + dry-run-writes-nothing, rule-crash
isolation, and the determinism gate (two runs â†’ identical JSON).

## Adopting dxlint in an existing repo

Freeze today's findings, then fail only on new ones:

```bash
dxlint ./myrepo --write-baseline .dxlint-baseline.json   # record, exit 0
dxlint ./myrepo --baseline .dxlint-baseline.json         # now exits 0
# fix things, then shrink the baseline:
dxlint ./myrepo --write-baseline .dxlint-baseline.json
```

Entries are keyed by `ruleId|path`, so line shifts and message edits do not
invalidate the baseline. A baseline records the target it was generated for
(its npm package name when it has one, otherwise the canonical absolute path)
and is refused when applied to a different repository. Baselines written by
older versions with a bare relative target cannot be verified: they still
apply, with a warning on stderr telling you to regenerate them. Regenerating a
baseline is byte-identical when nothing changed, so it diffs cleanly.
Suppressed findings are reported on stderr, never silently dropped.

## SARIF output

For GitHub code scanning (or any SARIF viewer):

```bash
dxlint ./myrepo --format sarif --output dxlint.sarif
```

Severities map to SARIF levels (`error` ? error, `warning` ? warning,
`info` ? note) and findings carry file/line locations.

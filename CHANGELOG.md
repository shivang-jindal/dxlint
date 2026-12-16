# Changelog

All notable changes to `dxlint` are documented here. Format: Keep a Changelog; versioning: SemVer.

## [Unreleased]

### Fixed

- `community/license` no longer rejects valid compound SPDX expressions: `MIT OR Apache-2.0`, parenthesized groups, and `… WITH <exception>` all validate, and `-only` / `-or-later` / `+` suffixes match the detected license family instead of reporting a false disagreement. 106 tests.

### Changed

- `dxlint fix` honors the global `--rules` and `--tier` options, so it plans fixes from the same selection `dxlint lint` reports; a `--rules` filter that matches nothing now warns on stderr instead of silently doing nothing.

## [0.1.0] - 2026-12-04

### Added

- Initial public release: dxlint — the contributor experience linter. Lint your repository's onboarding. Get a grade. Get a fix PR.
- 87 tests covering the CLI, core logic, invalid input and cross-platform paths.
- CI matrix (Node 20/22/24), CONTRIBUTING.md, SECURITY.md with a direct security contact.
- Zero runtime dependencies; Node >= 20; Apache-2.0 licensed.

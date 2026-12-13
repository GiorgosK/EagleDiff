# Changelog

Notable changes to Eaglediff. Versions follow [semantic versioning](https://semver.org/).
"Default settings" is the revision of `config-default.json`, shown by
`eaglediff --version`; `eaglediff config-update` brings a project's config up to it.

## Unreleased

## 0.1.5 - 2026-12-13

### Changed

- The agent skill no longer installs the Eaglediff CLI: if it is missing, the agent
  stops and points to the plugin README. The skill and that README now state what
  the CLI opens, sends and stores.

## 0.1.4 - 2026-12-13

### Changed

- The agent skill asks before installing the Eaglediff CLI, no longer suggests
  `npx`, and reads the documentation from the installed package instead of GitHub.

## 0.1.3 - 2026-12-02

### Added

- Claude Code and Codex plugin manifests, so the agent skill installs with
  `/plugin marketplace add GiorgosK/EagleDiff` or
  `codex plugin marketplace add GiorgosK/EagleDiff`. The plugin lives in
  `plugins/eaglediff/` and holds only the skill, not the CLI; the npm package
  ships the skill at `plugins/eaglediff/skills/eaglediff/`.
- A privacy notice ([PRIVACY.md](PRIVACY.md)), a security policy
  ([SECURITY.md](SECURITY.md)), and a local demo site
  ([examples/demo-site](examples/demo-site/)) with an agent walkthrough in the
  [plugin README](plugins/eaglediff/README.md).
- `calibrate --runs N` repeats calibration and lists the captures that changed
  or failed in any run, how often, and the area that changed, to find unstable
  parts of a site.

## 0.1.2 - 2026-12-01

### Added

- `--profile` prints how long each step and hook took during `reference`,
  `test` or `calibrate`, to find which waits slow a site down.
- An agent skill, [SKILL.md](plugins/eaglediff/skills/eaglediff/SKILL.md), that
  teaches AI coding agents the workflow and its rules.

### Fixed

- A stylesheet that failed to load (for example Google Fonts after a network
  change) let the page be captured in fallback fonts, so calibration failed for
  no visible reason. Stylesheet network errors and temporary statuses now fail
  the capture, which is retried; a stale stylesheet link answering 404 only warns.

### Changed

- The `thresholdMaxPixels` recount checks up to four screenshots at once, which
  shortens the step after the comparison (3.2 s to 1.3 s for six tall
  screenshots).

### Documentation

- How to use Chrome's lighter `chrome-headless-shell` build through `CHROME_BIN`.
- How to run a checkout next to the published package (`eaglediff-local`).

## 0.1.1 - 2026-11-27

Default settings: 2026.11.23.01 (unchanged)

### Fixed

- Comparisons failed with "Cannot find module … reg-suit/lib/cli.js" when
  Eaglediff ran through `npx` or was installed into a project
  (`npm install --save-dev eaglediff`). Global installs were not affected.

### Added

- CI installs the packed package with npm, globally and into a project, and
  runs a real `reference`, `calibrate` and `test` before every release.

## 0.1.0 - 2026-11-27

Default settings: 2026.11.23.01

First public release. In this version comparisons fail through `npx` or a
project install; upgrade to 0.1.1.

- **Setup:** `eaglediff config --ref=<site>` finds up to 25 pages; then
  `reference`, `calibrate`, `test`, `report` and `approve`.
- **Consistent results on modern sites:** waits for lazy images, web fonts,
  late content and network activity, and steadies carousels, CSS and
  JavaScript animations, timer-driven rotators, videos, GIFs and cookie
  banners before each screenshot. Full-page captures no longer make responsive
  scripts restart their animations.
- **CI-ready:** exit code `1` when something changed; runs with failed captures
  still compare the other pages but cannot be approved.
- **Extensible:** every default is a hook you can switch off or replace, plus
  team defaults shared across projects.
- **Coming from BackstopJS:** `eaglediff import --backstop=backstop.json`.
- **Benchmarks** anyone can rerun with any tool: Drupal Umami, WordPress with
  Elementor and Svelte with GSAP.
- `eaglediff --version` shows the release and the default-settings revision.

## Before 0.1.0

Eaglediff grew from a private reg-suit helper used on agency projects. Some
milestones from that period:

- **2026-11:** keep comparing other pages when a capture fails; GitHub Actions
  CI; `thresholdMaxPixels`; Google My Maps embeds hidden by default; native
  videos and YouTube/Vimeo embeds replaced by stable placeholders;
  `report --reference` to browse references without a comparison.
- **2026-10:** retries for temporary capture failures with clearer navigation
  diagnostics; selector clips computed after the final layout.
- **2026-08:** first commit as a standalone tool.

# Eaglediff

![Eaglediff logo: an eagle framed by overlapping screenshots and highlighted pixels](docs/images/eaglediff-logo.svg)

**Eaglediff** is a visual regression testing tool for websites. It captures
pages in a real browser, compares them with saved reference screenshots, and
shows what changed in an HTML report. It aims to be a BackstopJS alternative
that works on real sites with little configuration: it waits for lazy images,
web fonts and page scripts, and steadies carousels, animations, videos and
cookie banners before each screenshot. Comparison uses
[reg-suit](https://github.com/reg-viz/reg-suit).

![A one-letter typo found by Eaglediff: reference, test and difference](https://raw.githubusercontent.com/GiorgosK/EagleDiff/main/docs/images/typo-comparison.png)

*A one-letter typo ("supermaket") in a heading, found on a phone-sized
screenshot of a long page.*

## Install

Eaglediff needs Node.js 22.12 or newer and Chrome or Chromium.

```bash
npm install -g eaglediff
```

See [Installation](docs/installation.md) for prerequisites, installing from
source, and macOS and Windows (untested).

## Quick start

From your project's root folder, create a test folder and compare the site with
itself first:

```bash
mkdir -p tests/eaglediff
cd tests/eaglediff

# Find up to 25 pages and create config.json
eaglediff config --ref=https://example.com

# Save the reference screenshots
eaglediff reference

# Capture the same site again and compare: this should pass
eaglediff calibrate

# Open the report
eaglediff report
```

If calibration fails, the site changes between visits (rotating content, ads,
animations). `eaglediff calibrate --runs 3` repeats it and lists which captures
changed and where. See [Hooks and site adjustments](docs/configuration.md#hooks-and-site-adjustments) for
settings that steady it, and recalibrate.

Then set `testBaseURL` in `config.json` to your staging or local site and
compare it with the references:

```bash
eaglediff test
eaglediff report

# After reviewing the report, accept the changes as the new references
eaglediff approve
```

`test` exits with `0` when every page passes and `1` when something changed,
so it works in CI.

## How well does it find bugs?

The [benchmarks](docs/benchmarks.md) add known visual bugs to demo sites and
count how many are found, and how many unchanged pages are wrongly flagged.
Anyone can set them up and run them with any tool.

| Site | Bugs found | False alarms |
| --- | --- | --- |
| Drupal 11 Umami demo | 26 of 27 | 0 |
| WordPress with Elementor (carousels, counters, animations) | 15 of 18 | 0 |
| Svelte with GSAP (scroll-driven animations, marquee, smooth scrolling) | 11 of 12 | 0 |

All used Eaglediff's default settings, with no site-specific configuration.

## Documentation

- [Installation](docs/installation.md): prerequisites, source installs, supported systems
- [Configuration](docs/configuration.md): commands, settings, comparison thresholds, team defaults, hooks and site adjustments, troubleshooting
- [Coming from BackstopJS](docs/backstop.md): differences and importing a `backstop.json`
- [Benchmarks](docs/benchmarks.md): results and how to reproduce them
- [Changelog](CHANGELOG.md): what changed in each release
- [Contributing](docs/contributing.md) and [Architecture](docs/architecture.md)
- [Privacy](PRIVACY.md): Eaglediff runs locally, has no telemetry, and stores its data in the project folder
- [Security](SECURITY.md): how to report a vulnerability privately

## AI coding agents

[The Eaglediff skill](plugins/eaglediff/skills/eaglediff/SKILL.md) teaches AI coding agents
the workflow and its rules, such as never approving changes to silence a failure.
It uses the Agent Skills format. Install Eaglediff itself first, then add the
skill as a plugin:

```bash
# Claude Code
/plugin marketplace add GiorgosK/EagleDiff
/plugin install eaglediff@eaglediff

# Codex
codex plugin marketplace add GiorgosK/EagleDiff
```

Without the plugin, copy the skill folder from a global install, for example
for Claude Code:

```bash
mkdir -p ~/.claude/skills
cp -r "$(npm root -g)/eaglediff/plugins/eaglediff/skills/eaglediff" ~/.claude/skills/
```

Other agents that support skills read the same file from their own skills folder.
The [plugin README](plugins/eaglediff/README.md) has example prompts and a
walkthrough on a local [demo site](examples/demo-site/).

## License

[MIT](LICENSE)

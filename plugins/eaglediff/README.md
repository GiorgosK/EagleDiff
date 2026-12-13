# Eaglediff plugin

Visual regression testing for websites, for Claude Code and Codex. This plugin
contains the Eaglediff skill: it teaches the agent to set up and run the
[Eaglediff](https://github.com/GiorgosK/EagleDiff) command-line tool, read its
results, and steady pages that change between visits. It never approves changes
just to make a failing comparison pass.

Eaglediff captures full pages in Chrome at several screen sizes, compares them
with saved reference screenshots and reports what changed in an HTML report.
Before each screenshot it waits for lazy images, fonts and late content, and
steadies animations, carousels, videos and cookie banners, so an unchanged site
compares clean.

## Requirements

- Claude Code or Codex, with a terminal the agent can use
- Node.js 22.12 or newer
- Chrome or Chromium
- The Eaglediff CLI: `npm install -g eaglediff`

The plugin contains no code. You install the CLI yourself; if it is missing, the
agent tells you and installs nothing unless you agree.

## Install

```bash
# Claude Code
/plugin marketplace add GiorgosK/EagleDiff
/plugin install eaglediff@eaglediff

# Codex
codex plugin marketplace add GiorgosK/EagleDiff
```

## Example prompts

- "Set up Eaglediff visual regression tests for https://staging.example.com."
- "Calibrate the Eaglediff tests and fix whatever makes them flaky."
- "Compare staging with the references and tell me what changed."

## Try it on a local demo site

The repository has a small static demo site that loads nothing from other
sites, with three prompts to try and what each should do:
[demo site walkthrough](https://github.com/GiorgosK/EagleDiff/tree/main/examples/demo-site#readme).

## Data and privacy

Eaglediff runs locally and has no telemetry. It visits only the sites in your
`config.json` (and whatever those pages load), sends cookies only from cookie
files you configure, and stores screenshots, reports, logs and run history in
the project folder. `eaglediff clean` deletes the screenshots and reports. See
the [privacy notice](https://github.com/GiorgosK/EagleDiff/blob/main/PRIVACY.md).

## Support

- Questions and bugs: [GitHub Issues](https://github.com/GiorgosK/EagleDiff/issues)
- Security problems: [report privately](https://github.com/GiorgosK/EagleDiff/security/advisories/new)
- Documentation: [README](https://github.com/GiorgosK/EagleDiff#readme)

## License

[MIT](LICENSE)

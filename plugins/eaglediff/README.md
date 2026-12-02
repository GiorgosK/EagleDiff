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
- The Eaglediff CLI: `npm install -g eaglediff` (or `npx eaglediff`)

The plugin contains no code; the agent runs the CLI from npm.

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
sites. Clone the repository and serve the site:

```bash
git clone https://github.com/GiorgosK/EagleDiff.git
cd EagleDiff
cp -r examples/demo-site /tmp/eaglediff-demo
node examples/demo-site/serve.js /tmp/eaglediff-demo
# Demo site: http://127.0.0.1:4321
```

Then, in another terminal, start Claude Code or Codex in an empty folder and use
these prompts in order:

1. **"Set up Eaglediff visual regression tests for http://127.0.0.1:4321 in this
   folder and take the reference screenshots."**
   Expected: the agent runs `eaglediff config --ref=http://127.0.0.1:4321`,
   which finds two pages (`/` and `/pricing.html`) at three screen sizes, then
   `eaglediff reference`, which saves 6 screenshots.
2. **"Calibrate the tests to check they are stable."**
   Expected: `eaglediff calibrate` passes with 6 of 6 screenshots unchanged.
3. **"I changed the site. Edit /tmp/eaglediff-demo/style.css so the
   `.button` background is #c0392b, then compare the site with the references
   and tell me what changed. Do not approve anything."**
   Expected: `eaglediff test` exits with code 1; the 3 home page screenshots
   changed (the "See plans" button) and the 3 pricing page screenshots passed.
   The agent points to the report (`eaglediff report`) and does not run
   `eaglediff approve`.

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

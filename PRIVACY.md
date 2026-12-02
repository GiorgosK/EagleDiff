# Privacy

Eaglediff is a command-line tool that runs on your own computer. It has no
account, no server of its own and no telemetry: it sends nothing to its author
or to Anthropic. This applies to the npm package and to the Claude Code and Codex
plugin, which contains only instructions for the AI agent (a skill), not code.

## What it fetches

- **The sites you configure.** `config`, `reference`, `calibrate` and `test`
  open the pages listed in your `config.json` (`referenceBaseURL`,
  `testBaseURL` and the scenarios) in a local headless Chrome. The pages then
  load their own assets and third-party content (fonts, images, scripts,
  analytics, embeds) as they would for any visitor. Eaglediff ignores TLS
  certificate errors so that local development sites work; point it only at
  sites you trust.
- **Cookies you provide.** If a scenario names a cookie file (`cookiePath`),
  those cookies are set in the browser for the domains the file names, and are
  sent to those sites.
- **Installation.** `npm install` downloads the package and its dependencies from
  the npm registry. Installing the plugin downloads this GitHub repository.

Chrome starts with a temporary profile that is deleted when the run ends, and with
Puppeteer's default switches that turn off Chrome's background networking.

## What it stores

Everything stays in the project folder (usually `tests/eaglediff/`):

| What | Where |
| --- | --- |
| Settings and pages to test | `config.json` |
| Reference and test screenshots, comparison reports, logs | `.reg/` |
| Run history (pass counts and timings) | `results.json` |

Screenshots show whatever the pages showed, including any personal data on
pages behind a login. `eaglediff config` adds `.reg/` to `.gitignore`; keep
cookie files and screenshots of private pages out of version control.

## Removing data

`eaglediff clean` deletes `.reg/` (screenshots, reports and logs). Delete
`results.json` and `config.json` yourself, or delete the project folder.
Uninstall with `npm uninstall -g eaglediff`, and remove the plugin with
`/plugin uninstall eaglediff@eaglediff` (Claude Code) or
`codex plugin remove eaglediff@eaglediff` (Codex).

## Contact

Questions: [GitHub Issues](https://github.com/GiorgosK/EagleDiff/issues).
Security problems: see [SECURITY.md](SECURITY.md).

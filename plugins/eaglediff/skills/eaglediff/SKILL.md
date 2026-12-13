---
name: eaglediff
description: Visual regression testing of websites with the Eaglediff CLI. Captures full pages at several viewports, compares them with saved references and reports what changed. Use when asked to set up or run visual regression or screenshot comparison tests for a site, check that a deploy, upgrade or CSS change did not change how pages look, or fix false alarms and capture errors in an existing Eaglediff project (a folder with config.json and .reg/).
---

# Eaglediff

Eaglediff screenshots pages in Chrome, compares them with reference screenshots
and exits `1` when something changed. Before each capture it waits for lazy
images, web fonts and late content, and steadies animations, carousels, timers,
videos and cookie banners, so an unchanged site compares clean.

This skill works with the Eaglediff CLI, which the user installs separately (a
package by the same author as this skill). Check for it with
`eaglediff --version`. If it is missing, stop: tell the user that the skill needs
it and that the plugin's README explains how to install it. Do not install it
yourself.

The CLI runs on the user's computer, without an account or telemetry. It opens
the sites set in `config.json` in a local Chrome, which loads whatever those pages
load, and keeps screenshots, reports and logs in the project folder. It sends
cookies only from a cookie file the user names in the config.

Run every command inside the project folder that holds `config.json`, or add
`--dir <folder>`. The convention is `tests/eaglediff/` in the site's repository.

## Workflow

1. **Create the config.** Discovers up to 25 pages from the reference site:
   ```bash
   eaglediff config --ref=https://www.example.com
   ```
   Review the `scenarios` list in `config.json`; remove pages that are not
   useful and add important ones (`{"label": "Contact", "url": "/contact"}`).
2. **Take references** of the site as it is now (the known good state):
   ```bash
   eaglediff reference
   ```
3. **Calibrate.** Captures the same reference site again and compares it with
   itself. It must pass before any test result means anything:
   ```bash
   eaglediff calibrate
   ```
4. **Test.** Set `testBaseURL` in `config.json` to the changed site (staging,
   local, or the same site after an update), then:
   ```bash
   eaglediff test
   ```
5. **Review.** `eaglediff report` opens the HTML report. For a text summary,
   read `.reg/run/out.json` (`failedItems`, `newItems`, `deletedItems`,
   `passedItems`) and run `eaglediff results` for recent pass counts.
6. **Approve** only changes the user has confirmed are intended:
   ```bash
   eaglediff approve
   ```

Useful options: `--filter=<text>` selects pages by label, ID or URL path;
`--last-failed` repeats the pages that failed the last comparison;
`--workers=<n>` limits parallel captures.

## Exit codes

- `0`: every screenshot passed.
- `1`: something changed, or a capture failed. Capture errors are printed with
  the page, viewport and cause; other pages are still compared. A run with
  failed captures cannot be approved.

## Rules

- Never run `approve`, `reference` or `clean` to make a failing test pass. They
  replace or delete the baseline. Show the user what changed and ask first.
- Never raise `core.thresholdRate`, `core.thresholdRateColor` or
  `core.thresholdMaxPixels`, or lower worker counts, just to make a comparison
  pass. Find what moves instead.
- Do not set the thresholds to 0: normal rendering noise then fails calibration.
- `eaglediff test` is the visual comparison. In a project where `pnpm test` or
  `npm test` runs it, do not confuse it with unit tests.
- Do not commit `.reg/` (screenshots and reports); `eaglediff config` adds it to
  `.gitignore`.

## When calibration fails

The site changed between two visits with no code change. Open the report, find
what differs, and steady it in `config.json` (in `defaults` for every page, or
in one scenario), then rerun `eaglediff calibrate`:

| What differs | Setting |
| --- | --- |
| Live chat, ads, a clock, a random banner | `"hideSelectors": [".chat-widget"]` keeps the space; `removeSelectors` removes it |
| Content appears late | `"readySelector": ".product-list"`, or a longer `"delay"` on that scenario |
| A loader or overlay must disappear | `"waitUntilGone": [".spinner"]` |
| An unknown carousel keeps moving | `"carouselSelectors": [".my-slider"]` |
| A random image or text | `randomImage` / `randomContent` |
| Changing text such as dates | `replaceContent` |
| Anything else | `cssOverrides` with CSS that freezes it |

To find unstable pages, run `eaglediff calibrate --runs 3`: it lists each
capture that changed in any run, how often, and the area (x/y in screenshot
pixels). Changed in every run usually means outdated references; in some runs,
an unstable part of the page.

Investigate one page with
`eaglediff reference --filter=<page> --workers=1` (this replaces that page's
references only). Each run writes a detailed log under `.reg/logs/`.

## More

- The reference for all settings is `docs/configuration.md`, a file in the
  installed CLI's own folder.
- Coming from BackstopJS: `eaglediff import --backstop=path/to/backstop.json`.
- Update an older config with new default settings, keeping custom values:
  `eaglediff config-update`.

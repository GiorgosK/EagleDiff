# Configuration

Everything needed to set up and tune Eaglediff, in one page:

- [Commands and settings](#commands-and-settings)
- [Hooks and site adjustments](#hooks-and-site-adjustments)
- [Troubleshooting](#troubleshooting)

## Commands and settings

### Commands

Run commands in the folder containing `config.json`, or use `--dir <folder>`.
Screenshots and reports are saved in `.reg/`; run history is in `results.json`.

| Command | Purpose |
| --- | --- |
| `config --ref=https://example.com` | Discover up to 25 pages and create or extend the config. For a new config, `--test` defaults to `--ref`. |
| `import --backstop=/path/to/backstop.json` | Import a Backstop configuration. |
| `config-update` | Add missing defaults and hooks while preserving saved settings. |
| `reference` | Replace the reference screenshots. With `--filter`, replace only matching references. |
| `calibrate` | Compare fresh reference-site captures against existing references; leave references and saved URLs unchanged. |
| `test` | Compare test-site captures against references. |
| `report` | Open the latest comparison, or the capture gallery after a reference run. |
| `report --reference` | View reference captures without a comparison. |
| `report --all` | View each screenshot's latest saved result, including results from before filtered reruns. |
| `approve` | Accept the latest completed comparison as the new references. Review the report first. |
| `results` | Show pass counts, timings, workers, and recent history. |
| `clean` | Delete captures, references, reports, and caches. |
| `help` | Show commands and CLI options. |
| `--version` | Show the Eaglediff release and the default-settings revision, for example `eaglediff 0.1.0 (default settings 2026.11.23.01)`. The revision is the `version` that `config-update` compares with a project's config. |

```bash
# Test matching pages with up to 15 workers
eaglediff test --filter=homepage --workers=15

# Retest pages that failed the latest completed comparison
eaglediff test --last-failed

# Replace those references only, after reviewing the problem
eaglediff reference --last-failed

# Review the latest saved result for every screenshot
eaglediff report --all
```

`--filter` matches labels, IDs, and URL paths, queries or fragments, ignoring
the URL's domain. Matching is case-insensitive; commas separate alternatives.
`--last-failed` selects failed pages at
all configured viewports and cannot be combined with `--filter`. It does nothing
when no pages failed; removed or renamed identities may no longer match.
Both options work with `reference`, `test`, and `calibrate`.

`--workers` overrides `core.workers`, whose default is `10`. Each page/viewport
pair is a separate capture. `--no-clean` keeps cached captures; it does not make
a full reference run a filtered update.

`calibrate --runs N` repeats calibration N times and then lists every capture
that changed or failed in any run: in how many runs, the area that changed (a
bounding box in screenshot pixels, all runs combined) and any change in page
size. A capture that changed in every run usually means outdated references; one
that changed in only some runs marks an unstable part of the page to steady or
hide. Each run adds an entry to `results` and replaces the report, so `report`
shows the last run. It exits `1` when any run found a difference or failed, and
cannot be combined with `--last-failed`.

```bash
eaglediff calibrate --runs 3
# [eaglediff] 3 calibration run(s): 1 capture(s) changed or failed, 47 matched the references every time.
#   Map @ pc: changed in 2 of 3 run(s) (run 1, 3); area x 0–1439, y 812–1290
```

Note that the comparison treats a page that only grew taller with plain white
below its old end as unchanged.

`--profile` prints how long each step took, for `reference`, `test` and
`calibrate`: navigation, each hook, the screenshot, the comparison and the
report. Capture steps add up across workers, so their totals can exceed the
run's wall time. Use it to find which waits slow a site down.

Filtered comparisons preserve unrelated references when approved.
`approve --filter=...` narrows approval further. A run with failed captures
cannot be approved, though its report still shows the other pages. Completed comparisons exit `0` when passing and `1` for changed, new,
or deleted screenshots; reports and history remain available.

`report --all` uses saved results without retesting. Run a full `test` or
`calibrate` to populate it; overwritten older images cannot be recovered.

#### Page discovery

`config` preserves saved URLs, settings, and scenarios while merging discovered
pages. Set `--limit` to change the discovery limit; the homepage counts toward it.
Edit saved base URLs directly to change environments. The command adds `.reg/`
to the project's `.gitignore`.
If the page redirects while links are being read, discovery retries the inspection
up to twice, within a 30-second readiness budget. Links use the final page URL.

`excludeExtensions` skips file links, including common documents and archives by
default; see [config-default.json](../config-default.json) for the list. For example:

```json
"excludeExtensions": [".pdf", ".zip", ".docx"]
```

Use `[]` to allow all extensions. Matching ignores case, queries, and fragments;
the leading dot is optional. Running `config` also removes matching existing
scenarios. Excluded links do not count toward the discovery limit.

### Capture environment

Use a consistent OS, browser version, and fonts when sharing reference images.
Hosting the website in DDEV or Docker does not control the browser that captures it.

Eaglediff uses the first browser it finds: `PUPPETEER_EXECUTABLE_PATH`, then
`CHROME_BIN`, then an installed Chrome or Chromium. To use Chrome's lighter
headless build, `chrome-headless-shell`, download the version matching your
Chrome and point `CHROME_BIN` at it:

```bash
google-chrome --version          # for example 158.0.8127.88
npx @puppeteer/browsers install chrome-headless-shell@158.0.8127.88 --path ~/.cache/eaglediff
export CHROME_BIN=~/.cache/eaglediff/chrome-headless-shell/linux-158.0.8127.88/chrome-headless-shell-linux64/chrome-headless-shell
```

It renders the same screenshots as Chrome of the same version and uses about a
third less CPU, which helps on CI machines or with more workers. Runs take
about as long, since most of a capture is spent waiting for the page. Keep
references and comparisons on the same browser build.

### Update An Existing Config

After updating Eaglediff:

```bash
eaglediff config-update
```

Adds missing defaults and hooks while preserving saved values, scenarios,
viewports, and existing hook order. This restores removed default hooks but
keeps explicit disabling values such as `false` or `[]`. Recalibrate afterward.

New configs leave `readySelector` empty. Existing configs retain saved selectors;
set `defaults.readySelector` to `""` and clear any root `readySelector` to stop
waiting for one. Existing retry counts, including `0`, are also preserved.

`version` uses `YYYY.MM.DD.NN`; runner/config revisions increment `NN` on the
same day. Commands offer to update older configs. Non-interactive runs continue
with a warning. Newer configs require confirmation or `--allow-newer-config`;
`config-update` refuses to downgrade them.

### Team or agency defaults

A team can keep its own defaults, such as the cookie banner and chat widget
selectors used on all its sites, in one JSON file. `config`, `import` and
`config-update` merge it over Eaglediff's defaults. Each project config is still
complete on its own, so commit it as usual.

```json
{
  "defaults": {
    "hideDynamicSelectors": [".agency-cookie-banner", "#agency-chat"],
    "delay": 800
  },
  "core": { "thresholdRate": 0.002 }
}
```

Eaglediff uses the first file it finds:

```bash
# 1. A file given on the command line
eaglediff config --ref=https://example.com --defaults ~/agency/eaglediff-defaults.json

# 2. A file named by an environment variable
export EAGLEDIFF_DEFAULTS=~/agency/eaglediff-defaults.json

# 3. The user file, if it exists
#    ~/.config/eaglediff/defaults.json ($XDG_CONFIG_HOME/eaglediff/defaults.json)
```

`EAGLEDIFF_DEFAULTS=none` ignores all of them. Settings merge key by key. Lists of
text, such as selectors and hooks, keep Eaglediff's entries and add the team's.
Other values and lists, such as `viewports`, replace Eaglediff's. The file cannot
set `version`, URLs or `scenarios`, which belong to each project.

`config-update` only fills settings a project does not have yet. A project that
already has its own `hideDynamicSelectors` list keeps it unchanged; add the
team's selectors there by hand.

### Settings

Edit your project's `config.json`. Default values are in
[config-default.json](../config-default.json); examples below cover project-specific values.
All durations are milliseconds. Hook names below omit `hooks/`; use the
[default lists](#default-hooks) for placement. `-` means built-in handling.

#### Familiar to Backstop users

These share names or concepts with [Backstop settings](https://github.com/garris/BackstopJS#scenario-properties); behavior can differ.

| Setting | Where | Purpose | Hook |
| --- | --- | --- | --- |
| `viewports` | Root | Screen sizes: each entry has `label`, `width`, `height`, and optional `deviceScaleFactor` (1 by default). | - |
| `scenarios` | Root | Pages to capture; each entry has a `url` and optional `label`. | - |
| `url` / `label` | Scenario | Page path or absolute URL, and display name. Paths use the selected environment's base URL. | - |
| `id` | Scenario | Optional extra name to distinguish scenarios with the same URL and label. Import adds it only when needed. | - |
| `defaults` | Root | Shared capture settings, like Backstop's `scenarioDefaults`. | - |
| `onBeforeScript` / `onReadyScript` | Root or scenario | Script lists run before navigation or after navigation and `delay`. Scenario scripts run after the root list. | Listed scripts |
| `delay` | Defaults or scenario | Pause before ready hooks, default `500`. Existing configs keep their saved value; a page whose content starts late (for example a JavaScript widget) may need a longer scenario `delay`. | - |
| `readySelector` | Defaults or scenario | Optional element to wait for; empty by default. A missing required element fails capture. | `wait-for-element` |
| `readyTimeout` | Defaults or scenario | Maximum selector wait, default `10000`. | `wait-for-element` |
| `hideSelectors` | Defaults or scenario | Hide matching elements, keeping their space. | - |
| `removeSelectors` | Defaults or scenario | Remove matching elements and their space from the DOM. | - |
| `fullPage` | Defaults or scenario | Capture the whole page; `false` captures the viewport. | - |
| `waitUntil` | Defaults or scenario | Navigation readiness: `domcontentloaded` (default), `load` (also waits for initial iframe loads), `networkidle0`, or `networkidle2`. | - |
| `navigationTimeout` | Defaults or scenario | Navigation timeout, default `30000`. Separate from `core.protocolTimeout`; `0` disables the timeout. | - |
| `cookiePath` / `cookies` | Defaults or scenario | JSON cookie file relative to `config.json`, plus optional inline cookie array. Applied before navigation in an isolated browser context for each capture. Set `cookiePath: null` and `cookies: []` on a scenario to disable shared cookies. | - |
| `keepSelectors` | Defaults or scenario | Similar to Backstop's `selectors`, but produces one crop enclosing all matches. Missing selectors fail capture. | `keep-selectors` |
| `core.thresholdRate` | Root | Allowed fraction of changed pixels. `0.001` means 0.1%; Backstop's `misMatchThreshold` uses percentages instead. | - |

#### Eaglediff-specific settings

Unless marked **Root** or **Scenario only**, put these in `defaults` or a scenario.
Nested names such as `browserVerification.timeout` belong inside that object's JSON.

| Setting | Purpose | Hook |
| --- | --- | --- |
| `referenceBaseURL` / `testBaseURL` | **Root:** base URLs for reference and test captures. | - |
| `core.thresholdRateColor` | **Root:** colour tolerance when counting changed pixels, from 0–1. `0` is strictest; higher values ignore larger colour differences. This is not a percentage of pixels. | - |
| `core.thresholdMaxPixels` | **Root:** most changed pixels allowed in one screenshot, default `500`; `null` turns it off. See [Comparison thresholds](#comparison-thresholds). | - |
| `core.temporaryErrorRetries` | **Root:** retries temporary capture failures in a fresh browser context. Default `2`; `0` disables retries. It does not override image or HTTP error policies. | - |
| `core.temporaryErrorRetryMode` | **Root:** `"immediate"` (default) retries as failures occur; `"deferred"` retries failed captures one at a time after the initial captures finish. | - |
| `core.temporaryErrorRetryTimeoutMultiplier` | **Root:** scale readiness timeouts on retry. Default `1`; `2` gives budgets of 1×, 2×, then 4×. | - |
| `fontTimeout` | Maximum wait for web fonts, default `30000` milliseconds. Font timeouts and failed font downloads fail capture and use temporary retries. | `wait-for-fonts` |
| `retryImageDownloads` | Retry stalled HTTP image downloads on the existing page through Node, then require successful browser decoding. Default `false`. Cookies are scoped to each destination, including redirects. | `load-lazy-images` |
| `imageDownloadTimeout` | Maximum time for each recovery download and its subsequent browser decoding, default `15000` milliseconds. | `load-lazy-images` |
| `requiredFonts` | CSS font specifications that must resolve to declared web fonts, for example `["400 16px Inter", "700 16px Quicksand"]`. Default `[]` still checks fonts the page requested. Scenario values replace defaults. | `wait-for-fonts` |
| `core.workers` | **Root:** maximum concurrent captures; `--workers` overrides it. Configs without this setting use `core.workers` from `config-default.json` (currently `10`). | - |
| `core.protocolTimeout` | **Root:** browser-command timeout, default `60000`; separate from navigation/readiness timeouts. | - |
| `cookieDomain` | `null` preserves cookie domains (missing domains use the capture hostname). `"current"` explicitly scopes cookies to the current reference/test hostname; a domain string sets a fixed domain. | - |
| `cookieExpiry` | `null` preserves expiry and warns when expired cookies are skipped. `"session"` removes expiry for reusable test fixtures. | - |
| `captureBeyondViewport` | Default `"auto"`: expand the viewport for full-page captures with visible iframes. `true` keeps the layout viewport unchanged; `false` always expands it. Expanding can affect height-dependent layouts. | `prepare-iframes` for `"auto"` |
| `waitForIframes` | Wait for visible iframe documents to finish loading, including nested frames. Default `true`; `false` disables the wait. Content added after loading may need a project hook. | `prepare-iframes` |
| `iframeTimeout` | Maximum total wait for visible iframes, default `30000` milliseconds. A timeout stops capture and uses configured temporary retries. | `prepare-iframes` |
| `readyVisible` | Require the ready element to be visible as well as present. | `wait-for-element` |
| `http404Policy` | Main-page 404 handling: `"warn"` (default) logs a warning and continues; `"error"` stops capture. Scenario values override defaults. | `fail-on-response-status` |
| `failOnResponseStatusCodes` | Other main-page HTTP status codes that fail capture; 404 uses `http404Policy`. | `fail-on-response-status` |
| `browserVerification.challengeSelectors` | Identify verification; wait for its markers to disappear or its screen to be replaced. | `wait-for-browser-verification` |
| `browserVerification.settleDelayMs` | After verification is detected, its structure must stay absent in a ready document for this long; default `500` milliseconds. | `wait-for-browser-verification` |
| `browserVerification.errorSelectors` | Visible error markers that fail capture during verification. | `wait-for-browser-verification` |
| `browserVerification.timeout` | Total wait budget, including redirects and settling, default `30000` milliseconds. | `wait-for-browser-verification` |
| `waitForStableContent.triggerSelectors` | Only wait when at least one trigger exists. With no triggers, a target must already exist. | `wait-for-stable-content` |
| `waitForStableContent.selectors` | Elements to watch for stable dimensions, child count, and text length. | `wait-for-stable-content` |
| `waitForStableContent.timeout` | Maximum wait per stage for targets to appear and settle. Timeouts report matched elements and can retry. | `wait-for-stable-content` |
| `waitForStableContent.settleDelayMs` | How long the watched measurements must remain unchanged. | `wait-for-stable-content` |
| `waitUntilGone` | Wait for all matches to disappear or become hidden. | `wait-until-gone` |
| `waitUntilGoneTimeout` | Maximum wait per selector. | `wait-until-gone` |
| `scrollStepDelayMs` / `scrollSettleDelayMs` | Pause between scroll steps and after returning to the top; defaults are 100 and 300. | `scroll-to-bottom` |
| `stabilizeSVGAnimations` | Stop recognized SVGator players and native SVG animations at the start. Default `true`; `false` disables it. | `stabilize-svg-animations` |
| `svgAnimationTimeout` | Maximum wait for embedded SVGs and supported players, default `15000` milliseconds. Timeouts can retry. | `stabilize-svg-animations` |
| `freezeWebAnimations` | Freeze time-based browser animations at their first frame. Default `true`; `false` disables it. | `freeze-web-animations` |
| `freezeScriptAnimations` | Wait for JavaScript animations to finish and stop endless ones (marquees, floating shapes). Default `true`; `false` disables it. See [Moving content](#moving-content). | `freeze-script-animations` |
| `scriptAnimationTimeout` | Longest wait for JavaScript animations, default `5000`. Animations still starting after it give a warning. | `freeze-script-animations` |
| `pauseIntervals` | Repeating timers (`setInterval`) with this period in milliseconds or longer do not run, so rotating quotes, tickers and auto-refresh stay on their first state. Default `2000`; `false` disables it. | `pause-intervals` |
| `carouselSelectors` | Pause supported carousels and return them to the first slide. `null` detects known libraries; `[]` disables it. | `stabilize-carousels` |
| `carouselSettleDelayMs` | Pause after resetting carousels. | `stabilize-carousels` |
| `counterSelectors` | Wait until count-up numbers stop changing. `null` detects known widgets; `[]` disables it. See [Count-up counters](#count-up-counters). | `wait-for-counters` |
| `counterTimeout` | Longest wait for counters, default `10000`. A counter still changing after it gives a warning, not an error. | `wait-for-counters` |
| `hideDynamicSelectors` | Apply `display: none`, including to elements added later. | `hide-dynamic-elements` |
| `cookieConsent` | `"hide"` (default), `"accept"` all cookies, or `"leave"` recognized banners alone. Scenario values override defaults. | `handle-cookie-consent` |
| `cookieConsentTimeout` | Wait up to `3000` milliseconds for a banner and its acceptance. A recognized banner that stays open fails capture and can retry. | `handle-cookie-consent` |
| `waitForJQueryReady` | Wait for DOM readiness and jQuery startup callbacks when jQuery is present. Default `true`; `false` disables the hook. | `wait-for-jquery-ready` |
| `jqueryReadyTimeout` | Maximum wait for jQuery initialization, default `30000` milliseconds. Timeouts fail capture and can retry. | `wait-for-jquery-ready` |
| `waitForDrupalReady` | Check that Drupal has attached its registered startup behaviors. Default `true`; `false` disables the check. Non-Drupal pages are skipped. | `wait-for-drupal-ready` |
| `drupalReadyTimeout` | Maximum wait for Drupal startup, default `30000` milliseconds. Timeouts fail capture and can retry. | `wait-for-drupal-ready` |
| `imageFailurePolicy` | `"error"` (default) stops for broken images; `"warn"` captures them with a warning. Stalled downloads still fail. | `load-lazy-images`, `normalize-responsive-images`, `wait-for-background-images` |
| `scrollTimeout` | Maximum lazy-content scroll time, default `30000`. Timeouts can retry. | `scroll-to-bottom` |
| `lazyImageTimeout` | Maximum wait in milliseconds for each image to decode after lazy loading. | `load-lazy-images` |
| `normalizeResponsiveImageSelectors` | Freeze image/source choices and remove responsive sizing attributes. | `normalize-responsive-images` |
| `normalizeImageDecodingSelectors` | Convert selected JPEGs and GIFs to PNGs for capture; GIFs use their first frame. If fetching is blocked but the original image loads, keep it and warn. Broken images still fail. | `normalize-image-decoding` |
| `randomImage` | Replace selected images with fixed placeholders; use a background placeholder when the target contains no images. | `replace-random-content` |
| `randomContent` | Replace selected elements' children with placeholder text. | `replace-random-content` |
| `replaceContent` | Map selectors to specific replacement text. | `replace-random-content` |
| `videoCaptureMode` | `"placeholder"` (default) replaces native videos and YouTube/Vimeo embeds; `"first-frame"` pauses native videos at the start and leaves embeds unchanged. | `pause-media` |
| `cssOverrides` | Apply custom CSS to both reference and test captures. | `apply-css-overrides` |
| `networkIdleTime` | Continuous network quiet period required by this hook, default `500` milliseconds. | `wait-for-network-idle` |
| `networkIdleTimeout` | Maximum time spent looking for that quiet period, default `5000` milliseconds. It is not an added delay; expiration continues capture. | `wait-for-network-idle` |
| `addParagraph` | **Scenario only:** enable a deliberate visual change during `test --addpara`. | `add-paragraph` (called automatically) |
| `addParagraphTarget` | **Scenario only:** element to append the test paragraph to; defaults to `main`, falling back to `body`. | `add-paragraph` |
| `addParagraphText` / `addParagraphSelector` | **Scenario only:** injected text and wrapper ID; defaults are `Eaglediff injected paragraph` and `#eaglediff-paragraph`. | `add-paragraph` |

Scenario values generally replace defaults. `hideSelectors` and `removeSelectors`
are added to the default lists; `browserVerification` and `waitForStableContent`
merge their fields. Parallel captures raise the default `readyTimeout` and
`waitUntilGoneTimeout` to at least 30000; explicit scenario timeouts still apply.

Scenario `referenceUrl` overrides the reference capture path; `url` selects the
test capture path and provides the comparison identity. Relative paths use their
respective base URLs. Absolute URLs are also supported.

A 404 page is still captured and compared in warning mode, so visual changes can
still fail the test. To stop on 404, set `"http404Policy": "error"` in `defaults`
or an individual scenario.

Root `readySelector`, `readyTimeout`, and `failOnResponseStatusCodes` are also
accepted as fallbacks. A scenario's `readySelector: ""` disables the selector
wait for that page. Otherwise, a blank default still allows a root selector.
Older `waitForTriggerSelectors`, `waitForSelectors`,
`waitForTimeout`, and `waitForSettleDelayMs` map to the corresponding
`waitForStableContent` fields when those nested fields are absent.

### Comparison thresholds

A screenshot passes when its changed pixels stay within all three limits in
`core`:

| Setting | Default | Meaning |
| --- | --- | --- |
| `thresholdRateColor` | `0.05` | How different a pixel's colour must be before it counts as changed (0–1). Smooths tiny rendering differences; it is not a share of pixels. |
| `thresholdRate` | `0.001` | Share of the screenshot's pixels that may change: `0.001` is 0.1%. |
| `thresholdMaxPixels` | `500` | Most pixels that may change in one screenshot, whatever its size. `null` turns this limit off. |

`thresholdRate` grows with the screenshot. A phone capture of a long page can be
360×6000 pixels, where 0.1% is 2,160 pixels: enough to hide a typo in a heading
(about 1,000 pixels), a missing menu item (about 600) or a button moved by 2px
(about 1,500). `thresholdMaxPixels` caps that allowance, so the lower of the two
limits applies:

| Screenshot | 0.1% of its pixels | Allowed with `thresholdMaxPixels: 500` |
| --- | --- | --- |
| 360×640 (one phone screen) | 230 | 230 |
| 1920×1080 (one desktop screen) | 2,074 | 500 |
| 360×6000 (long page on a phone) | 2,160 | 500 |

If `calibrate` shows small, harmless differences between runs on a site, raise
`thresholdMaxPixels`, or set it to `null` to rely on `thresholdRate` alone.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `EAGLEDIFF_DIR`, `EAGLEDIFF_PROJECT_DIR`, `EAGLEDIFF_ROOT` | Project directory for scripts. Prefer the CLI's `--dir` option. |
| `EAGLEDIFF_CONFIG`, `GLOBAL_EAGLEDIFF_CONFIG` | Override the config file path. |
| `EAGLEDIFF_SCRIPT_DIR`, `EAGLEDIFF_HELPER_DIR` | Runner checkout containing scripts and defaults. Prefer `--script-dir`. |
| `EAGLEDIFF_INVOCATION_DIR` | Original working directory passed by the CLI to resolve import paths. |

## Hooks and site adjustments

Eaglediff prepares each page with hooks before taking the screenshot. Most sites
need no changes; the sections below explain the defaults and the settings for
sites that do.

### Default Hooks

Hooks prepare pages before capture. `onBeforeScript` runs before navigation;
`onReadyScript` runs afterward. The default lists are shown together below.
When removing a hook, remove each occurrence. `config-update` adds missing
default hooks back; use a documented disabling setting to keep a feature off.

```json
{
  "onBeforeScript": [
    "hooks/wait-for-drupal-ready",
    "hooks/handle-cookie-consent",
    "hooks/hide-dynamic-elements",
    "hooks/disable-animations",
    "hooks/pause-intervals",
    "hooks/apply-css-overrides"
  ],
  "onReadyScript": [
    "hooks/wait-for-browser-verification",
    "hooks/fail-on-response-status",
    "hooks/handle-cookie-consent",
    "hooks/wait-for-element",
    "hooks/wait-until-gone",
    "hooks/scroll-to-bottom",
    "hooks/hide-dynamic-elements",
    "hooks/disable-animations",
    "hooks/wait-for-fonts",
    "hooks/pause-media",
    "hooks/load-lazy-images",
    "hooks/wait-for-jquery-ready",
    "hooks/wait-for-drupal-ready",
    "hooks/normalize-responsive-images",
    "hooks/replace-random-content",
    "hooks/apply-css-overrides",
    "hooks/normalize-image-decoding",
    "hooks/wait-for-stable-content",
    "hooks/wait-for-counters",
    "hooks/keep-selectors",
    "hooks/wait-for-background-images",
    "hooks/wait-for-network-idle",
    "hooks/stabilize-carousels",
    "hooks/freeze-web-animations",
    "hooks/freeze-script-animations",
    "hooks/stabilize-svg-animations",
    "hooks/prepare-iframes"
  ]
}
```

Hooks generally follow list order. Eaglediff defers iframe and SVG preparation
and selector clipping until after page edits, with a final font check before clipping.
The CSS hooks apply styles before navigation and again before capture.

### Automatic carousel detection

`carouselSelectors: null` detects Swiper, Slick, Owl Carousel, Bootstrap Carousel,
Fotorama, Flickity, FlexSlider, and Unite Gallery. It pauses supported carousels,
and selects their first slide; the final image checks cover the images this
reveals. Custom galleries or
unsupported versions may need a project hook.

Use a selector list to restrict detection, or `[]` to disable it. Config updates
preserve existing `[]`; change it to `null` to enable automatic detection.
`carouselSettleDelayMs` defaults to `500`.

The image-decoding hook also freezes GIF `<img>` elements at their first frame.
CSS background GIFs and iframe images are excluded. If cross-origin conversion
is blocked, a working original is kept with a warning and may still animate.
Use `normalizeImageDecodingSelectors: []` to disable conversion.

### Count-up counters

Statistics widgets often count from 0 up to their number (for example 0 → 1,200)
for a second or two after they scroll into view. `wait-for-counters` waits until
the visible counters' text has stopped changing for half a second, so the
screenshot always shows the final number.

With `counterSelectors: null` (the default) it looks for known widgets:
Elementor's counter (tested), Odometer, Kadence Blocks, Divi and Avada. List
your own selectors to use only those, or set `[]` to turn the wait off. A
counter that never stops, such as a live clock, produces a warning after
`counterTimeout` (default `10000`) and the capture continues; hide it with
`hideSelectors` instead.

```json
"counterSelectors": [".stats-number"]
```

### `waitUntilGone`, `carouselSelectors`, and `keepSelectors`

Example scenario: wait for a loader, reset a carousel, then capture the main area.

```json
{
  "url": "/gallery",
  "waitUntilGone": [".loading-overlay"],
  "carouselSelectors": [".gallery.swiper"],
  "keepSelectors": ["main"]
}
```

Use your site's selectors. Empty lists disable these settings; carousel detection
is automatic by default.

### `randomImage` and `randomContent`

Example scenario:

```json
{
  "url": "/news",
  "randomImage": [".news-card img"],
  "randomContent": [".news-card .summary"]
}
```

For varying image sizes, an image entry can be
`{ "selector": ".banner img", "width": 1200, "height": 675 }`.
Both dimensions are required together; they set the placeholder's intrinsic size.
A text entry can use `{ "selector": ".summary", "text": "Fixed summary" }`.

### Google Maps and other third-party embeds

Example: exclude a changing Google Maps embed during calibration. Add to your
existing `hideSelectors` in `defaults` or a scenario:

```json
"hideSelectors": [
  "iframe[src^=\"https://www.google.com/maps/embed\"]"
]
```

The map becomes blank, keeping its layout space. This uses built-in capture
handling; no extra hook is needed. Adjust the selector for your embed URL.
Use this when testing the surrounding page, since map content is no longer compared.
Avoid `removeSelectors` here: removing the iframe shifts the content below it.

The default config already hides the Google Maps selector above and Google My
Maps embeds (`https://www.google.com/maps/d/embed`). Existing configs keep their
saved `hideSelectors`; add the My Maps selector there if needed. For a changing
reCAPTCHA badge, add `.grecaptcha-badge`. Review the resulting captures before
replacing references; excluded embed content is no longer compared.

#### Known noisy embeds

These embeds often render differently between runs. None is hidden by default
except the ad slots and Google Maps iframes above; copy the selectors you need
into `hideSelectors` (keeps layout space) and adjust them to your markup.

| Embed | Selectors |
| --- | --- |
| Google Maps JavaScript API maps | `.gm-style` |
| reCAPTCHA badge | `.grecaptcha-badge` |
| Instagram posts | `.instagram-media`, `iframe[src*="instagram.com"]` |
| Facebook page/post plugins | `.fb-page`, `.fb-post`, `iframe[src*="facebook.com/plugins"]` |
| X (Twitter) posts and timelines | `.twitter-tweet`, `.twitter-timeline`, `iframe[src*="platform.twitter.com"]` |
| TikTok videos | `.tiktok-embed` |

YouTube and Vimeo players are already replaced by `pause-media` (see
[Changing videos and social feeds](#changing-videos-and-social-feeds)); cookie
banners are handled by `cookieConsent` (see [Cookie banners](#cookie-banners)).
Chat widgets and other fixed overlays vary by provider: hide their container.

### `replaceContent`

Add to `defaults` or a scenario:

```json
"replaceContent": {
  ".open-hours": "This content"
}
```

Replaces children with plain text, keeping the matched element and its attributes.
Missing matches are ignored; `""` clears content. A scenario's `{}` disables
inherited replacements. When both match, `replaceContent` runs after `randomContent`.

### `cssOverrides`

Add CSS to `defaults` or a scenario. For example:

```json
"cssOverrides": ".banner { background-image: url('/images/fixed-background.jpg') !important; }"
```

Use an image available on the site. Scenario CSS replaces the default CSS;
`""` disables it for that scenario. Hiding a CAPTCHA or other changing element
excludes it from comparison; review its replacement before updating references.

### Moving content

The `freeze-web-animations` hook pauses time-based browser animations at their
first frame, including scrolling strips. It handles JavaScript Web Animations
and CSS animations that override the `disable-animations` rules, including
animations started or replayed later.

Set `"freezeWebAnimations": false` in `defaults` or a scenario, or remove
`hooks/freeze-web-animations`, to disable it. Pausing can hide entrance content
or hold animation-finished callbacks; disable this hook when that is unsuitable.

JavaScript animation libraries (GSAP, anime.js, Motion, hand-written
`requestAnimationFrame` loops) move elements by rewriting their inline style on
every frame. The `freeze-script-animations` hook waits until animations that
started recently have finished, up to `scriptAnimationTimeout`. Elements that
keep moving after that, such as logo marquees, are shown at their untransformed
position. Script-animated elements also lose `will-change`, so their final state
renders the same way every time. Set `"freezeScriptAnimations": false` to
disable it.

The `pause-intervals` hook keeps repeating timers of `pauseIntervals`
milliseconds (default `2000`) or longer from running. Testimonial rotators,
news tickers and auto-refreshing widgets then stay on their first state instead
of changing during the capture. Shorter intervals and one-off `setTimeout`
calls run normally, so content that appears after a delay is still captured.
Set `"pauseIntervals": false` to disable it.

During full-page screenshots Chrome briefly resizes the window. Eaglediff keeps
those resize and media query change events from page scripts, so responsive
scripts (GSAP `matchMedia`, ScrollTrigger, sliders) do not restart their
animations just before the capture. Animations driven by recursive
`setTimeout`, scrolling, or iframe players may still need a custom hook.

The `stabilize-svg-animations` hook also stops recognized SVGator players and
native SVG (SMIL) animations, including SVG documents loaded through `<object>` or
`<embed>`. Set `"stabilizeSVGAnimations": false` or remove the hook to disable it.
Unknown scripted SVG players may need a project hook.

### Cookie banners

Cookie banners are hidden by default, without accepting cookies. Recognized
banners include OneTrust, Cookiebot, European Commission Webtools (Europa),
CookieScript, Didomi, Automattic/A8C,
and the `cookie-consent` component used by Opera
(not every custom version is supported).

Set this in `defaults` or an individual scenario:

```json
"cookieConsent": "hide"
```

- `"hide"`: hide recognized banners and overlays without granting consent.
- `"accept"`: click a recognized accept-all button and wait for the banner to close.
- `"leave"`: leave recognized banners unchanged and do not click them.

Acceptance may load extra tracking, images, or embeds. It runs before the other
page-readiness checks. `cookieConsentTimeout` bounds the wait (default `3000`
milliseconds). No recognized banner means no action; a recognized banner that
cannot be accepted stops capture. Custom, iframe, or shadow-root banners may need
a project hook. Explicit custom hide rules still apply in every mode.
`cookieConsent` controls all supported providers. Empty `hideDynamicSelectors`
opt-outs are preserved; set `cookieConsent` explicitly to override them.
Survey invitations are separate from cookie banners. Hide their specific
containers with `cssOverrides` when they should be excluded from comparisons.

### Changing videos and social feeds

The default `pause-media` hook replaces native HTML videos and recognized
YouTube/Vimeo iframe players with neutral gray placeholders. This includes
YouTube's privacy-enhanced embeds and lazy iframe URLs in `data-src` or
`data-lazy-src`. It also pauses audio and blocks later playback.

Explicit CSS and HTML sizes are preserved. Auto-sized native placeholders use
the browser's empty video sizing, so metadata or poster loading cannot change
the captured layout. Use a CSS aspect ratio when a particular video shape matters.
Existing references with auto-sized videos may need review.

Set `"videoCaptureMode": "first-frame"` in `defaults` or an individual scenario
to capture native videos paused at their first frame instead (up to 15 seconds
to load). Remove `hooks/pause-media` from `onReadyScript` to disable both modes.
Existing references containing video frames need review before replacement.

`"first-frame"` works only with native HTML videos (`<video>`). YouTube and
Vimeo embeds have their own playback controls and loading behavior, so this mode
leaves them unchanged; use `"placeholder"` for consistent captures of those players.
Other video providers, custom player wrappers, and changing social feeds may need
a selector or custom hook.
Placeholders are applied after initial navigation; navigation timeouts still apply.

To replace changing video tiles with plain placeholders, target the wrapper
around each video and its controls. For example, if it has class `.video-tile`:

```json
{
  "url": "/gallery",
  "hideSelectors": [".video-tile *"],
  "cssOverrides": ".video-tile { background: #e2e5e8 !important; }"
}
```

Replace `.video-tile` with your site's selector. The contents become invisible,
keeping their layout space, while the wrapper shows a grey background. This
checks the tile layout and surrounding page, excluding the video content.
Review the placeholders before updating references.

### Web fonts

`wait-for-fonts` checks requested web fonts and repeats before capture.
Use `requiredFonts` to also require specific declared fonts, such as
`["400 16px Inter"]`. Failed downloads stop capture; `fontTimeout` controls the wait.
Unavailable aliases that only reference local system fonts are allowed, since
the browser can fall back to another font. Explicit `requiredFonts` checks remain
strict, including for local aliases. If the browser cannot inspect a failed
font's source, it remains an error.
Waiting for fonts does not rerun a site's cached layout calculations. A project
hook may be needed if the page calculates dimensions before its fonts load.

Stylesheets are checked before every screenshot. A missing font stylesheet
(for example from Google Fonts) declares no web fonts, so the page would
otherwise be captured in fallback fonts. A stylesheet that fails with a network
error or a temporary status (408, 429, 500, 502, 503 or 504) fails the capture,
which is retried like other temporary errors. Other HTTP errors, such as a
stale link answering 404, only print a warning, since every visit looks the same.

### Network idle

`networkIdleTime` is the continuous quiet period to look for; `networkIdleTimeout`
is the maximum time to spend looking. With the defaults, the hook looks for
500 ms without active requests and gives up after 5 seconds. It continues when
that limit expires; it does not wait another 5 seconds after the network settles.

The wait starts when `wait-for-network-idle` is reached in `onReadyScript`, after
most image/font preparation. Carousel, animation, iframe and final resource checks
can still run afterward. It does not extend earlier waits, such as browser
verification, or prove that application content has finished updating. Use a
ready selector or stable-content check for specific page content.

### Automatic browser verification

For an automatic verification page, `browserVerification.challengeSelectors`
should identify its HTML container. The default matches a BotBuster script;
configure other verification pages using their own HTML structure.
Once detected, the hook remembers the visible elements on that screen in memory.
It continues when the matching structure disappears, or those original elements
are removed and replaced with page content while only non-visible markers, such
as script tags, remain. Text changes and spinner animations do not count as
completion. No HTML snapshot is saved to disk.

The cleared screen must settle for `settleDelayMs` (default 500 ms), with the
document no longer loading. Redirects or a reappearing challenge restart that
settling period. If a site keeps and reuses the same screen container, configure
its verification container selector for a more precise check.

For example, using the verification page's actual container selector:

```json
"browserVerification": {
  "challengeSelectors": [".verification-screen"],
  "timeout": 60000,
  "settleDelayMs": 500
}
```

The timeout is one total budget, not a separate allowance for each redirect.
Pages without detected verification skip the settling wait. A visible configured
error or an unfinished verification stops capture; timeout messages show whether
the structure was detected or the document was still loading. These failures are
not automatically retried. Known CDN challenge detection still stops capture,
as described under [CDN or security verification pages](#cdn-or-security-verification-pages).

Repeated requests may trigger protection, but a timeout alone does not prove
that. Use filtered runs or fewer workers to reduce traffic while investigating,
or ask the site's administrator about approved test access. Eaglediff does not
solve CAPTCHAs or bypass verification.

### jQuery and Drupal startup

`wait-for-jquery-ready` waits for jQuery startup callbacks, including startup
holds. `wait-for-drupal-ready` separately checks that registered Drupal startup
behaviors were attached to the document. Both skip when their library is absent.

Use `waitForJQueryReady: false` or `waitForDrupalReady: false` to disable a check.
`jqueryReadyTimeout` and `drupalReadyTimeout` bound their waits. Timeouts fail
capture and can retry; the hooks do not force initialization or hide menus.
Drupal sites that intentionally defer behaviors or initialize only selected
components may need to disable its check. It watches the main page, not iframes.

A Drupal timeout means Eaglediff could not confirm attachment, not necessarily
that the page is broken. The error reports whether it observed whole-page
startup before finding pending behaviors, or never observed startup. Temporary
failures already get one fresh-page retry by default. A longer timeout helps
slow startup, but cannot fix scripts that never initialize. Eaglediff does not
rerun Drupal initialization because that can duplicate page actions.

### Waiting for page content

Library readiness cannot predict later application updates. For a form that
loads asynchronously, use a specific signal:

```json
{
  "url": "/newsletter",
  "readySelector": ".newsletter-form button[type=submit]",
  "readyVisible": true,
  "readyTimeout": 15000
}
```

If it loads only after scrolling, put `wait-for-element` after `scroll-to-bottom`.
Similarly, put image loading before a selector wait that depends on image loading
or the page's load event. `scrollTimeout` bounds scrolling, including pages whose
height keeps growing.

### Lazy images

`load-lazy-images` loads common `data-src`, `data-srcset`, and `data-sizes`
attributes, including `data-lazy-*`, then waits for image decoding.
Lazy attributes are kept during the initial scroll so the site's own loader can
finish layout initialization, then cleaned up. Native source choices are preserved.
When `scroll-to-bottom` has already run for the capture, the hook does not scroll
the page again; without it (or if it is listed later), the hook scrolls itself.
If a source changes during decoding, the hook makes up to two additional decode
attempts within the same timeout. Broken images still follow `imageFailurePolicy`.
CSS background images are checked separately. CSS-hidden backgrounds are skipped; visible
backgrounds below the fold are still checked. Newly introduced image sources
are rechecked.

`imageFailurePolicy` defaults to `"error"`. `"warn"` allows broken images with
warnings, so their placeholders can still cause visual differences. Stalled
downloads fail in either mode and can use temporary retries.

Images inside `display: none` subtrees are skipped, including unused lazy sources.
They are checked again if a later hook reveals them. Offscreen images, transparent
images, and images hidden with `visibility` still load because they can affect
layout. Hidden empty `data:,` placeholders are also ignored. Visible broken images
still fail capture.

If an unimportant image repeatedly fails, hide it before image checks with a
scenario's `cssOverrides`. Use the image's actual CSS selector; image failure
messages name the owning element (for example `Element: img#logo.brand`, or
`Element: section#hero.banner (background-image)`) to help find it:

```json
"cssOverrides": "img.optional-image { display: none !important; }"
```

This removes the image and its space from the comparison. Add the rule to any
existing `cssOverrides` rather than replacing those rules.

`removeSelectors` runs after the initial image checks, so it is too late to prevent
image-loading errors. `hideSelectors` also keeps checking images. Use
`cssOverrides` with `display: none` to skip these checks for an unwanted image.

`retryImageDownloads: true` attempts to recover stalled HTTP downloads using the
browser context's cookies. The recovered image must still decode successfully.
`imageDownloadTimeout` limits recovery; it defaults to `15000` milliseconds.

### Scroll reveals, fading icons, and moving decorations

`disable-animations` removes CSS animation delays, but JavaScript can still hide
an element or fade it in. Use `cssOverrides` to show selected content and stop
selected decorations. Replace `.reveal` with your site's selector:

```json
"cssOverrides": ".reveal { visibility: visible !important; opacity: 1 !important; animation: none !important; }",
"waitForStableContent": {
  "triggerSelectors": [],
  "selectors": [".reveal"],
  "timeout": 15000,
  "settleDelayMs": 1000
}
```

### `addParagraph`

Example scenario for checking that a deliberate change is detected:

```json
{
  "url": "/about",
  "addParagraph": true,
  "addParagraphTarget": ".page-content"
}
```

Run `eaglediff test --filter=about --addpara`.

Review captures after changing preparation settings, then update references only
when the new appearance is intended. Existing configs need the corresponding
[default hooks](#default-hooks).

## Troubleshooting

### Capture Errors

Terminals show `ERROR:` in red and `Warning:` in orange; logs use plain text.
Capture failures identify the page, viewport, hook, and available resource/network details.
In `test` and `calibrate`, a failed capture does not stop the run: the other
pages are still captured and compared, and the report shows them (the failed
page appears as deleted). The command then fails, lists every capture error,
and the run cannot be approved. Once captures have failed on 10 pages the run
stops, since the site is probably down. In `reference`, the first failure stops the run and
the references stay unchanged. Progress lines mean a capture started, not that
its screenshot was saved.

To investigate one page:

```bash
eaglediff reference --filter=problem-page --workers=1
```

This replaces matching references if successful. Navigation errors include
redirects and pending requests. Adjust `navigationTimeout` for slow navigation;
`core.protocolTimeout` is a separate browser-command timeout.

#### Blank or incomplete iframe screenshots

The default `prepare-iframes` hook waits for visible iframe documents and uses
`captureBeyondViewport: "auto"` to improve full-page iframe rendering. Nested
frames are included; hidden and one-pixel tracking frames are ignored.

Set `captureBeyondViewport: false` to always expand the viewport for full-page
capture, or `true` to keep its layout size unchanged. Expanding can affect
height-dependent layouts. Try `false` if full-page captures contain partially
painted images. `waitForIframes: false` disables the document wait;
removing the hook also disables automatic viewport adjustment. Selector clipping
keeps its existing capture mode. Content loaded later may need a custom hook.

### Capture messages and logs

Capture warnings, retries and errors show a short summary in the terminal.
Page URLs stay complete at the start of warnings/retries and in final errors.
The `Details:` path points to a separate `.reg/logs/*.log` file for that run,
with full messages, page URLs, hook names and error stacks. Logs also keep
retries that later succeed and are retained across runs. A clean capture creates
no log. If writing the log fails, full details stay in the terminal.

A warning does not necessarily trigger a retry. A line saying `retrying 1/2`
means the first of two allowed retries is starting; `retrying 2/2` is the last
retry. The Drupal startup check is one source of these failures; retries also
handle supported network, browser and other readiness failures.

### Slow or interrupted captures

`core.temporaryErrorRetries` defaults to `2`: retry a temporary failure up to
twice in fresh browser contexts (three attempts total). Existing configs keep
saved values, including `0` and `1`.
An initial redirect can resume the first page check on the new document. If a
navigation interrupts later preparation, the whole capture uses these retries
so its hooks run again before saving a screenshot.
A disconnected worker browser is restarted on retry. Retries do not override
image or HTTP error policies.
An image answered with HTTP 429, 502, 503 or 504, or with an empty body, counts
as temporary and is retried. For example, Drupal answers 503 while it creates a
new image style, and the web server can serve that file while it is still
being written. Other broken images fail immediately.

To finish the initial captures first, then retry temporary failures one at a time,
set this inside the existing `core` object:

```json
"temporaryErrorRetryMode": "deferred"
```

Only the failed page/viewport pairs are retried. `temporaryErrorRetries` still
limits retries per capture; `0` disables them. Deferred retries use fresh browser
contexts and run with one capture at a time, regardless of the initial worker
count. If any remain unsuccessful, the run fails and cannot be approved (see
[Capture Errors](#capture-errors)). Security challenges still stop the run
immediately. This does not retry visual differences.

`core.temporaryErrorRetryTimeoutMultiplier: 2` gives retries longer readiness
budgets: 1×, 2×, then 4×. It does not change workers, delays, or retry count.
Keep `core.protocolTimeout` above the longest resulting readiness budget.

### Known problems and fixes

#### Navigation or resource-loading timeouts

Parallel captures can hit timeouts on machines with limited CPU or memory,
slower internet connections, or busy servers. If you see an error such as
`Navigation timeout of 30000 ms exceeded`, try one worker to check whether
loading fewer pages at once avoids it:

```bash
eaglediff reference --workers=1
```

A successful `reference` run replaces references. The same flag works with
`test` and `calibrate`. If fewer workers help, increase the count gradually or
lower `core.workers` in `config.json`. Persistent timeouts may need further
investigation of the page or its resources.

#### CDN or security verification pages

Built-in checks detect known challenges from **Cloudflare, AWS WAF, DataDome,
and HUMAN/PerimeterX**, even without readiness hooks. Detection stops `config`,
`reference`, `test`, or `calibrate` with exit code `1`, preserving existing configs
and references. Blocked discovery does not write a partial config. Detection is
not exhaustive; ordinary CAPTCHA widgets or CDN scripts alone do not trigger it.

Use a staging/development environment, or ask the site's administrator about
an exception for authorized test traffic. See
[Cloudflare's exception setup instructions](https://developers.cloudflare.com/waf/custom-rules/skip/).
Eaglediff does not solve or bypass challenges.

#### No such file or directory

`env: 'node': No such file or directory`

Node.js is missing or unavailable in this terminal. Check [Prerequisites](installation.md#prerequisites)
to install it and set it up for new terminals. If Node **22.19.0** is already
installed through nvm, activate it temporarily for this terminal:

```bash
nvm use 22.19.0
```

Then retry your Eaglediff command.

const reportError = require('./cli-error');
const fs = require('fs');
const os = require('os');
const fsp = require('fs/promises');
const path = require('path');
const { createRequire } = require('module');
const { createHash } = require('crypto');
const { transliterate } = require('transliteration');
const { execFileSync, fork, spawn } = require('child_process');
const { createInterface } = require('readline');
const { stripVTControlCharacters } = require('util');
const { createCaptureDiagnostics, captureErrorDetails } = require('./capture-diagnostics');

const puppeteer = require('puppeteer-core');
const captureScreenshot = require('./capture-screenshot');
const guardCaptureResizes = require('./capture-resize-guard');
const { resolveHttp404Policy } = require('./hooks/fail-on-response-status');
const { resolveOptions: resolveJQueryReadyOptions } = require('./hooks/wait-for-jquery-ready');
const { resolveOptions: resolveCookieConsentOptions } = require('./cookie-consent');
const { resolveOptions: resolveBrowserVerificationOptions } = require('./hooks/wait-for-browser-verification');
const { resolveOptions: resolveSVGAnimationOptions } = require('./hooks/stabilize-svg-animations');
const { resolveOptions: resolveWebAnimationOptions } = require('./hooks/freeze-web-animations');
const { resolveOptions: resolveMediaOptions } = require('./hooks/pause-media');
const { resolveOptions: resolveDrupalReadyOptions } = require('./hooks/wait-for-drupal-ready');
const { resolveOptions: resolveIframeOptions } = require('./iframe-capture');
const trackImageRequests = require('./image-request-diagnostics');
const trackStylesheetRequests = require('./stylesheet-requests');
const { applyPixelLimit, validateMaxPixels } = require('./pixel-limit');
const { navigate, isNavigationContextError, inspectInitialDocument } = require('./navigation');
const { applyCookies, validateCookieFiles } = require('./cookies');
const { withRetryTimeouts, retryTimeoutFactor } = require('./retry-timeouts');
const { resolveRetryMode, runDeferredCaptures } = require('./deferred-retries');
const { readResults } = require('./results-history');
const { calibrateRuns, validateRuns } = require('./calibrate-runs');
const profile = require('./profile');
const { readLastComparison, retainPreviousComparison, saveComparison } = require('./comparison-reports');
const { referenceReportPath } = require('./reference-report');
const { resolveHookPath } = require('./hook-path');
const { planReadyHooks } = require('./hook-phases');
const { resolveReadySelector } = require('./ready-selector');
const { detectChallengeHeaders, challengeError, assertNoChallenge } = require('./challenge-detector');
const { getConfigPath, helperDir, rootDir } = require('./config-path');

const configPath = getConfigPath();
const generatedRegConfigPath = path.join(rootDir, '.reg', 'regconfig.generated.json');
const resultsPath = path.join(rootDir, 'results.json');
const controlledRootDir = path.join(rootDir, '.reg');
const actualCacheDir = path.join(controlledRootDir, 'actual');
const stagingRootDir = path.join(controlledRootDir, 'staging');
const stagingActualDir = path.join(stagingRootDir, 'screenshots');
const referenceDir = path.join(controlledRootDir, 'reference');
const workingDir = path.join(controlledRootDir, 'run');
const runActualDir = path.join(workingDir, 'actual');

async function main() {
  const { command, filter, lastFailed, addPara, clean, workers: requestedWorkers, profile: profiling, runs, forwardedArgs } = parseArgs(process.argv.slice(2));
  // Capture workers inherit the environment, so they record timings too.
  if (profiling) process.env.EAGLEDIFF_PROFILE = '1';

  if (!command || !['reference', 'test', 'calibrate', 'approve'].includes(command)) {
    throw new Error('Usage: node scripts/run.js <reference|test|calibrate|approve>');
  }
  if (lastFailed && command === 'approve') throw new Error('--last-failed is available for test, calibrate and reference only.');
  if (lastFailed && filter) throw new Error('Use either --last-failed or --filter, not both.');
  if (runs !== 1 && command !== 'calibrate') throw new Error('--runs is available for calibrate only.');
  // Each run would select the previous run's failures, not the same pages.
  if (runs > 1 && lastFailed) throw new Error('Use either --last-failed or --runs, not both.');

  const startedAt = Date.now();
  const savedConfig = await readJson(configPath);
  const config = command === 'calibrate' ? { ...savedConfig, testBaseURL: savedConfig.referenceBaseURL } : savedConfig;
  const workers = requestedWorkers ?? config.core?.workers
    ?? (await readJson(path.join(helperDir, 'config-default.json'))).core.workers;
  if (!Number.isInteger(workers) || workers < 1) {
    throw new Error(`Invalid workers count: ${workers}. Expected a positive integer.`);
  }
  resolveRetryMode(config);
  let selectedScenarios = filterScenarios(config.scenarios || [], filter, config);
  if (lastFailed) {
    const previous = await readLastComparison(rootDir);
    if (!previous) throw new Error('No completed comparison found. Run eaglediff test first.');
    const failures = new Set(['failedItems', 'newItems', 'deletedItems'].flatMap(key => previous[key]));
    if (!failures.size) {
      console.log('[eaglediff] No failed pages in the latest comparison. Nothing to capture.');
      return;
    }
    const matched = new Set();
    selectedScenarios = { ...selectedScenarios, scenarios: selectedScenarios.scenarios.filter(scenario => {
      const names = (selectedScenarios.viewports || []).map(viewport => getScreenshotFileName(scenario, viewport));
      for (const name of names) if (failures.has(name)) matched.add(name);
      return names.some(name => failures.has(name));
    }) };
    if (!selectedScenarios.scenarios.length) throw new Error('No current pages match the last failures. Run a full test to refresh the results.');
    if (matched.size < failures.size) console.warn(`[eaglediff] ${failures.size - matched.size} last failure(s) no longer match the current config and were skipped.`);
  }
  const partial = !!filter || lastFailed;
  validateScreenshotNames(selectedScenarios);
  if (command !== 'approve') {
    for (const scenario of selectedScenarios.scenarios) {
      resolveIframeOptions(config, scenario);
      resolveJQueryReadyOptions(config, scenario);
      resolveDrupalReadyOptions(config, scenario);
      resolveMediaOptions(config, scenario);
      resolveWebAnimationOptions(config, scenario);
      resolveSVGAnimationOptions(config, scenario);
      resolveCookieConsentOptions(config, scenario);
      resolveBrowserVerificationOptions(config, scenario);
      resolveHttp404Policy(config, scenario);
    }
    await validateCookieFiles(selectedScenarios.scenarios, config.defaults, configPath);
    validateMaxPixels(config.core?.thresholdMaxPixels);
  }
  if (command === 'calibrate') {
    for (const scenario of selectedScenarios.scenarios) {
      for (const viewport of selectedScenarios.viewports || []) {
        const fileName = getScreenshotFileName(scenario, viewport);
        try { await fsp.access(path.join(referenceDir, fileName)); }
        catch (error) {
          if (error.code !== 'ENOENT') throw error;
          throw new Error(`Missing reference screenshot for ${getScenarioLabel(scenario)} @ ${viewport.label}. Run eaglediff reference first.`, { cause: error });
        }
      }
    }
    console.log('[eaglediff] Calibration compares saved references with fresh captures of the reference site.');
    if (runs > 1) {
      const names = new Map(selectedScenarios.scenarios.flatMap(scenario => (selectedScenarios.viewports || []).map(viewport =>
        [getScreenshotFileName(scenario, viewport), `${getScenarioLabel(scenario)} @ ${viewport.label}`])));
      process.exitCode = await calibrateRuns({ runs, args: forwardedArgs, workingDir, names, totalCaptures: names.size });
      return;
    }
  }

  const diagnostics = createCaptureDiagnostics(rootDir, command);
  // test/calibrate continue after a failed capture so the report still shows
  // the other pages; the run then fails and cannot be approved.
  const captureFailures = [];
  const onCaptureFailure = command === 'test' || command === 'calibrate' ? failure => {
    captureFailures.push(failure);
    const [summary] = failure.message.split('\n');
    console.error(`[eaglediff] ${summary}; continuing with the other pages.`);
    // Count pages, not captures: a few broken pages at several viewports must
    // not look like a site that is down.
    if (new Set(captureFailures.map(item => item.page)).size >= maxFailedPages) {
      throw new Error(`Captures failed on ${maxFailedPages} pages; stopping the run.\n${failure.message}`, { cause: failure });
    }
  } : undefined;
  const warningReporter = require('./warnings').createWarningReporter((message, code, context) => diagnostics.warning(code, message, context));
  let failed = false;
  try {
    if (command === 'approve') {
      await normalizeReferenceDir(referenceDir);
      const manifest = await readJson(path.join(workingDir, 'capture-manifest.json')).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        throw new Error('No completed comparison to approve. Run eaglediff test again; runs with failed captures cannot be approved.', { cause: error });
      });
      if (manifest.version !== 1 || typeof manifest.fullRun !== 'boolean' || !Array.isArray(manifest.fileNames)
        || !manifest.fileNames.length || manifest.fileNames.some(name => typeof name !== 'string'
          || path.basename(name) !== name || !name.endsWith('.png'))) {
        throw new Error('Invalid capture manifest. Run test again before approving.');
      }
      const fileNames = filter
        ? manifest.fileNames.filter(name => selectedScenarios.scenarios.some(scenario =>
          selectedScenarios.viewports.some(viewport => getScreenshotFileName(scenario, viewport) === name)))
        : manifest.fileNames;
      await promoteActualsToReferences(runActualDir, referenceDir, null, {
        overwriteAll: manifest.fullRun && !filter, fileNames
      });
      return;
    }

    await retainPreviousComparison(rootDir, comparisonMetadata(selectedScenarios));
    if (clean) {
      await fsp.rm(actualCacheDir, { recursive: true, force: true });
    }

    const captureBaseUrl = getCaptureBaseUrl(config, command);
    if (command === 'test' || command === 'calibrate') await fsp.rm(workingDir, { recursive: true, force: true });
    else await fsp.rm(path.join(workingDir, 'capture-manifest.json'), { force: true });
    await fsp.rm(stagingRootDir, { recursive: true, force: true });
    await fsp.mkdir(actualCacheDir, { recursive: true });
    await fsp.mkdir(path.dirname(generatedRegConfigPath), { recursive: true });
    await fsp.writeFile(generatedRegConfigPath, `${JSON.stringify(buildRegSuitConfig(config), null, 2)}\n`);
    await normalizeReferenceDir(referenceDir);

    const capturesStarted = performance.now();
    if (workers > 1) {
      await captureScreenshotsInWorkers({
        command,
        config,
        scenarios: selectedScenarios,
        actualDir: actualCacheDir,
        baseUrl: captureBaseUrl,
        addPara,
        workers,
        diagnostics,
        parallel: true,
        onCaptureFailure
      });
    }
    else {
      let browser = await puppeteer.launch({
        ...buildBrowserLaunchOptions(config)
      });

      try {
        await captureScreenshots(browser, config, selectedScenarios, actualCacheDir, captureBaseUrl, addPara, command, {
          warningReporter,
          retryReporter: diagnostics.retry,
          deferredReporter: diagnostics.deferred,
          onCaptureFailure,
          relaunchBrowser: async () => {
            await browser.close().catch(() => {});
            browser = await puppeteer.launch(buildBrowserLaunchOptions(config));
            return browser;
          }
        });
      } finally {
        await browser.close();
      }
    }
    if (profiling) profile.add('run: capture pages', performance.now() - capturesStarted);

    if (command === 'reference') {
      if (clean && !partial) {
        await fsp.rm(referenceDir, { recursive: true, force: true });
      }

      await promoteActualsToReferences(actualCacheDir, referenceDir, selectedScenarios, { overwriteAll: false });
      await referenceReportPath(rootDir, comparisonMetadata(selectedScenarios, 'reference'));
      return;
    }

    await fsp.rm(stagingActualDir, { recursive: true, force: true });
    await fsp.mkdir(stagingActualDir, { recursive: true });
    const failedFileNames = new Set(captureFailures.map(failure => failure.fileName));
    await stageActuals(actualCacheDir, stagingActualDir, selectedScenarios, failedFileNames);
    await populateExpectedSnapshots(workingDir, referenceDir, selectedScenarios, partial);
    await profile.time('run: compare (reg-suit)', () => runRegSuit(['compare', '--config', generatedRegConfigPath]));
    const compareResult = await profile.time('run: pixel limit', async () => applyPixelLimit(await readCompareResult(), {
      workingDir,
      maxPixels: validateMaxPixels(config.core?.thresholdMaxPixels),
      matchingThreshold: config.core?.thresholdRateColor ?? 0
    }));
    if (captureFailures.length) throw incompleteRunError(captureFailures, compareResult, failedFileNames);
    await fsp.writeFile(path.join(workingDir, 'capture-manifest.json'), JSON.stringify({
      version: 1, fullRun: !partial,
      fileNames: selectedScenarios.scenarios.flatMap(scenario =>
        selectedScenarios.viewports.map(viewport => getScreenshotFileName(scenario, viewport)))
    }) + '\n');
    await profile.time('run: save report', () => saveComparison({ root: rootDir, run: workingDir, result: compareResult,
      fullRun: !partial, metadata: comparisonMetadata(selectedScenarios, command) }));
    try {
      const previousResults = await readResults(resultsPath);
      const entry = buildResultEntry({
        config,
        compareResult,
        selectedScenarios,
        viewports: config.viewports || [],
        workers,
        durationMs: Date.now() - startedAt
      });
      await prependJsonArrayEntry(resultsPath, entry);
      printResultsComparison(entry, Array.isArray(previousResults) ? previousResults[0] : null);
      const differences = ['failedItems', 'newItems', 'deletedItems']
        .reduce((total, key) => total + (compareResult[key]?.length || 0), 0);
      if (differences) {
        failed = true;
        process.exitCode = 1;
        reportError(`${differences} visual difference(s).\nReview the comparison report before approving.`);
      }
    } catch (error) {
      throw new Error(`Comparison completed, but failed to save results history to ${resultsPath}:\n${error.message}`, { cause: error });
    }
  } catch (error) {
    failed = true;
    diagnostics.failure(error);
    throw error;
  } finally {
    if (command === 'reference' || command === 'test' || command === 'calibrate') {
      if (profiling) console.log(profile.format());
      console.log(`[eaglediff] ${command} ${failed ? 'failed' : 'completed'} in ${formatDuration(Date.now() - startedAt)}`);
    }
  }
}

async function captureScreenshots(browser, config, scenarios, actualDir, baseUrl, addPara, command, options = {}) {
  const retryMode = resolveRetryMode(config);
  validateScreenshotNames(scenarios);
  for (const scenario of scenarios.scenarios) {
    resolveIframeOptions(config, scenario);
    resolveJQueryReadyOptions(config, scenario);
    resolveDrupalReadyOptions(config, scenario);
    resolveMediaOptions(config, scenario);
    resolveWebAnimationOptions(config, scenario);
    resolveSVGAnimationOptions(config, scenario);
    resolveCookieConsentOptions(config, scenario);
    resolveBrowserVerificationOptions(config, scenario);
    resolveHttp404Policy(config, scenario);
  }
  const reportWarning = options.warningReporter || require('./warnings').createWarningReporter();
  const defaultDelayMs = Number(config.defaults?.delay || 0);
  const waitUntil = config.defaults?.waitUntil || 'networkidle2';
  const fullPage = config.defaults?.fullPage !== false;
  const temporaryErrorRetries = Math.max(0, Number(config.core?.temporaryErrorRetries ?? 2) || 0);
  const deferRetries = retryMode === 'deferred' && temporaryErrorRetries > 0 && !options.deferredRetry;
  const deferred = [];
  const runtimeConfig = options.parallel
    ? {
        ...config,
        defaults: {
          ...config.defaults,
          readyTimeout: Math.max(Number(config.defaults?.readyTimeout || 10000), 30000),
          waitUntilGoneTimeout: Math.max(Number(config.defaults?.waitUntilGoneTimeout || 10000), 30000)
        }
      }
    : config;
  const globalBeforeScripts = normalizeScriptList(config.onBeforeScript);
  const globalReadyScripts = normalizeScriptList(config.onReadyScript);
  const totalScreenshots = scenarios.viewports.length * scenarios.scenarios.length;
  let currentScreenshot = 0;
  const reportProgress = typeof options.progressReporter === 'function' ? options.progressReporter : null;

  for (const viewport of scenarios.viewports) {
    for (const scenario of scenarios.scenarios) {
      currentScreenshot += 1;
      const fileName = getScreenshotFileName(scenario, viewport);
      const filePath = path.join(actualDir, fileName);
      const url = buildScenarioUrl(baseUrl, command === 'reference' || command === 'calibrate' ? getScenarioReferenceUrl(scenario) : getScenarioUrl(scenario));
      const beforeScripts = [...globalBeforeScripts, ...normalizeScriptList(scenario.onBeforeScript)];
      const readyScripts = [...globalReadyScripts, ...normalizeScriptList(scenario.onReadyScript)];
      const readySelector = resolveReadySelector(runtimeConfig, scenario);
      const readyTimeout = scenario.readyTimeout || runtimeConfig.defaults?.readyTimeout;
      const delayMs = scenario.delay ?? defaultDelayMs;
      const captureContext = { scenario, mode: 'ready', config: runtimeConfig, readySelector, readyTimeout,
        reportWarning: (code, message) => reportWarning(code, message, {
          url, scenarioLabel: getScenarioLabel(scenario), viewportLabel: viewport.label
        }) };

      const progressEvent = {
        current: currentScreenshot,
        total: totalScreenshots,
        scenarioLabel: getScenarioLabel(scenario),
        viewportLabel: viewport.label,
        workerId: options.workerId || null
      };

      if (reportProgress) {
        reportProgress(progressEvent);
      } else {
        const workerTag = options.workerId ? ` [w${options.workerId}]` : '';
        process.stdout.write(`[${currentScreenshot}/${totalScreenshots}]${workerTag} ${progressEvent.scenarioLabel} @ ${progressEvent.viewportLabel}\n`);
      }

      try {
        await captureScenarioScreenshot({
          browser,
          viewport,
          url,
          waitUntil: scenario.waitUntil ?? waitUntil,
          delayMs,
          beforeScripts,
          readyScripts,
          captureContext,
          runtimeConfig,
          scenario,
          addPara,
          command,
          filePath,
          fullPage,
          temporaryErrorRetries: deferRetries ? 0 : temporaryErrorRetries,
          startAttempt: options.deferredRetry ? 1 : 0,
          retryReporter: options.retryReporter,
          isCancelled: options.isCancelled,
          relaunchBrowser: options.relaunchBrowser ? async () => {
            browser = await options.relaunchBrowser();
            return browser;
          } : null
        });
      } catch (error) {
        const worker = options.workerId ? ` [w${options.workerId}]` : '';
        const failure = new Error(`Capture failed${worker}: ${getScenarioLabel(scenario)} @ ${viewport.label} (${viewport.width}x${viewport.height})\nPage URL: ${url}\n${error.message}`, { cause: error });
        if (!deferRetries || options.isCancelled?.() || !isTemporaryCaptureError(error)) {
          if (!options.onCaptureFailure || options.isCancelled?.() || isChallengeError(error)) throw failure;
          failure.fileName = fileName;
          failure.page = `${getScenarioLabel(scenario)} ${url}`;
          options.onCaptureFailure(failure);
          continue;
        }
        const event = { url, scenarioLabel: getScenarioLabel(scenario), viewportLabel: viewport.label,
          attempt: 1, retries: temporaryErrorRetries, factor: retryTimeoutFactor(runtimeConfig, 1),
          message: error.message, details: captureErrorDetails(failure) };
        const entry = { scenario, viewport, event };
        deferred.push(entry);
        if (options.deferredReporter) options.deferredReporter(entry);
        else console.warn(`[eaglediff] Warning: ${url} — ${event.scenarioLabel} @ ${viewport.label}: retry deferred until the end of the run.`);
      }
    }
  }
  if (deferred.length && !options.deferToParent) {
    console.log(`[eaglediff] Retrying ${deferred.length} failed capture(s) one at a time.`);
    await runDeferredCaptures(deferred, async ({ scenario, viewport, event }, index) => {
      options.retryReporter?.(event);
      await captureScreenshots(browser, config, { scenarios: [scenario], viewports: [viewport] },
        actualDir, baseUrl, addPara, command, {
          ...options, deferredRetry: true,
          progressReporter: progress => {
            if (reportProgress) reportProgress({ ...progress, phase: 'retry', current: index + 1, total: deferred.length });
            else console.log(`[retry ${index + 1}/${deferred.length}] ${progress.scenarioLabel} @ ${progress.viewportLabel}`);
          },
          relaunchBrowser: options.relaunchBrowser ? async () => {
            browser = await options.relaunchBrowser();
            return browser;
          } : null
        });
    }, options.isCancelled);
  }
}

async function captureScenarioScreenshot({
  browser,
  viewport,
  url,
  waitUntil,
  delayMs,
  beforeScripts,
  readyScripts,
  captureContext,
  runtimeConfig,
  scenario,
  addPara,
  command,
  filePath,
  fullPage,
  temporaryErrorRetries,
  startAttempt = 0,
  retryReporter,
  isCancelled,
  relaunchBrowser
}) {
  let attempt = startAttempt;
  const hooks = planReadyHooks(readyScripts, resolveScriptPath);

  while (true) {
    const { config: attemptConfig, scenario: attemptScenario } = withRetryTimeouts(runtimeConfig, scenario, attempt);
    let browserContext;
    let activePage;
    let imageDiagnostics;
    let stylesheetRequests;
    const readyContext = {
      ...captureContext,
      config: attemptConfig,
      scenario: attemptScenario,
      readySelector: resolveReadySelector(attemptConfig, attemptScenario),
      readyTimeout: attemptScenario.readyTimeout ?? attemptConfig.defaults?.readyTimeout,
      loadsLazyImages: hooks.loadsLazyImages,
      navigationResponseStatus: null,
      navigationResponseUrl: null,
      navigationResponseOk: null
    };
    let signalChallenge;
    const challengeDetected = new Promise(resolve => { signalChallenge = resolve; });
    const trackNavigationResponse = response => {
      const request = response.request();
      if (!request.isNavigationRequest() || request.frame() !== activePage.mainFrame()) return;
      if (response.status() >= 300 && response.status() < 400) return;
      readyContext.navigationResponseStatus = response.status();
      readyContext.navigationResponseUrl = response.url();
      readyContext.navigationResponseOk = response.ok();
      readyContext.navigationResponseHeaders = response.headers();
      const provider = detectChallengeHeaders(readyContext.navigationResponseHeaders);
      if (provider) signalChallenge({ provider, url: response.url() });
    };
    // Browser-verification pages can reload after goto has already returned.
    try {
      if (!browser.connected && relaunchBrowser) browser = await relaunchBrowser();
      await profile.time('capture: open page', async () => {
        browserContext = await browser.createBrowserContext();
        activePage = await browserContext.newPage();
      });
      imageDiagnostics = trackImageRequests(activePage);
      stylesheetRequests = trackStylesheetRequests(activePage);
      activePage.on('response', trackNavigationResponse);
      await activePage.setViewport({
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.deviceScaleFactor || 1
      });
      await guardCaptureResizes(activePage);
      await applyCookies(browserContext, url, attemptScenario, attemptConfig.defaults, configPath, captureContext.reportWarning);
      await runScripts(activePage, beforeScripts, { scenario: attemptScenario, mode: 'before', config: attemptConfig });
      const navigationTimeout = attemptScenario.navigationTimeout ?? attemptConfig.defaults?.navigationTimeout ?? 30000;
      if (!Number.isFinite(navigationTimeout) || navigationTimeout < 0) {
        throw new Error('navigationTimeout must be a non-negative number of milliseconds.');
      }
      const navigationResponse = await Promise.race([
        profile.time('capture: navigation', () => navigate(activePage, url, { waitUntil, timeout: navigationTimeout })),
        challengeDetected.then(({ provider, url: challengeUrl }) => { throw challengeError(provider, challengeUrl); })
      ]);
      if (readyContext.navigationResponseStatus === null && navigationResponse) {
        trackNavigationResponse(navigationResponse);
      }
      await Promise.race([
        profile.time('capture: initial document', () => inspectInitialDocument(activePage, () => assertNoChallenge(activePage, readyContext), navigationTimeout)),
        challengeDetected.then(({ provider, url: challengeUrl }) => { throw challengeError(provider, challengeUrl); })
      ]);
      if (delayMs) {
        await profile.time('capture: delay', () => sleep(delayMs));
        await assertNoChallenge(activePage, readyContext);
      }

      await runScripts(activePage, hooks.configured, readyContext);
      await assertNoChallenge(activePage, readyContext);
      await applyHideAndRemoveSelectors(activePage, attemptScenario, attemptConfig);
      await runAddParagraph(activePage, attemptScenario, attemptConfig, addPara, command);

      await runScripts(activePage, hooks.iframes, readyContext);
      const iframeOptions = resolveIframeOptions(attemptConfig, attemptScenario);
      await runScripts(activePage, hooks.svg, readyContext);
      // Catch animations started by late page changes, including viewport-dependent players.
      await runScripts(activePage, hooks.animations, readyContext);
      // Later hooks can introduce videos or change their sources.
      await runScripts(activePage, hooks.media, readyContext);
      // Later hooks (carousel resets, late edits) may reveal or add images.
      // Revalidate the configured image preparation without another page-wide scroll.
      await runScripts(activePage, hooks.images, { ...readyContext, imageReadinessFinalCheck: true });
      // Late content and final DOM changes can request additional font faces.
      // Recheck configured font readiness immediately before rendering.
      await runScripts(activePage, hooks.fonts, readyContext);
      await runScripts(activePage, hooks.keep, readyContext);

      const screenshotOptions = {
        path: filePath,
        fullPage: scenario.fullPage !== undefined ? scenario.fullPage : fullPage,
        captureBeyondViewport: iframeOptions.captureBeyondViewport === 'auto'
          ? !readyContext.hasVisibleIframes : iframeOptions.captureBeyondViewport
      };

      if (readyContext.keepSelectorsClip) {
        screenshotOptions.fullPage = false;
        screenshotOptions.clip = normalizeClip(readyContext.keepSelectorsClip);
        screenshotOptions.captureBeyondViewport = true;
      }

      stylesheetRequests.check(captureContext.reportWarning);
      await profile.time('capture: screenshot', () => captureScreenshot(activePage, screenshotOptions, () => assertNoChallenge(activePage, readyContext)));
      return;
    } catch (error) {
      const provider = detectChallengeHeaders(readyContext.navigationResponseHeaders);
      if (provider && error.code !== 'EAGLEDIFF_CHALLENGE_DETECTED') {
        error = challengeError(provider, readyContext.navigationResponseUrl, error);
      }
      const imageDetails = imageDiagnostics?.explain(error);
      if (imageDetails) error = new Error(`${error.message}\n${imageDetails}`, { cause: error });
      const retryable = !isCancelled?.() && attempt < temporaryErrorRetries && isTemporaryCaptureError(error);

      if (!retryable) {
        const finalUrl = activePage?.url();
        if (finalUrl && finalUrl !== 'about:blank' && finalUrl !== url) {
          throw new Error(`Final page URL: ${finalUrl}\n${error.message}`, { cause: error });
        }
        throw error;
      }

      attempt += 1;
      const factor = retryTimeoutFactor(runtimeConfig, attempt);
      if (retryReporter) {
        retryReporter({ scenarioLabel: getScenarioLabel(scenario), viewportLabel: viewport.label,
          url, attempt, retries: temporaryErrorRetries, factor, message: error.message,
          details: captureErrorDetails(error) });
      } else {
        console.warn(`[eaglediff] Temporary capture error on ${getScenarioLabel(scenario)} @ ${viewport.label}; retrying ${attempt}/${temporaryErrorRetries}\nPage URL: ${url}\n${error.message}`);
        if (factor > 1) console.warn(`[eaglediff] Retry readiness timeouts: ${factor}x the configured budgets; worker count unchanged.`);
      }
    } finally {
      imageDiagnostics?.dispose();
      stylesheetRequests?.dispose();
      activePage?.off('response', trackNavigationResponse);
      // Disposing the context also cancels navigation rejected by the challenge guard.
      // Closing its page first can wait indefinitely for a navigation to commit.
      await browserContext?.close().catch(() => {});
      await safeClosePage(activePage);
    }
  }
}

async function safeClosePage(page) {
  if (!page) {
    return;
  }

  try {
    await page.close();
  } catch (error) {
    // Ignore close errors during recovery.
  }
}

const maxFailedPages = 10;

// The report from an incomplete run shows the captured pages, but the run is
// not saved as a completed comparison, so approve and --last-failed ignore it.
function incompleteRunError(failures, compareResult, failedFileNames) {
  const differences = ['failedItems', 'newItems', 'deletedItems']
    .flatMap(key => compareResult[key] || []).filter(name => !failedFileNames.has(name)).length;
  const summary = `${failures.length} capture(s) failed, so this comparison is incomplete and cannot be approved.\n` +
    `The other pages have ${differences} visual difference(s); see eaglediff report.`;
  const error = new Error(`${summary}\n\n${failures.map(failure => failure.message).join('\n\n')}`, { cause: failures[0] });
  error.summary = summary;
  error.captureFailures = failures;
  return error;
}

function isChallengeError(error) {
  for (let cause = error; cause; cause = cause.cause) {
    if (cause.code === 'EAGLEDIFF_CHALLENGE_DETECTED') return true;
  }
  return false;
}

function isTemporaryCaptureError(error) {
  // Hooks wrap errors with a cause; retain the distinction between a slow
  // resource and a broken image/HTTP error when deciding whether to retry.
  for (let cause = error; cause; cause = cause.cause) {
    if (cause.code === 'EAGLEDIFF_CHALLENGE_DETECTED') return false;
  }
  for (let cause = error; cause; cause = cause.cause) {
    if (isNavigationContextError(cause)) return true;
    if (['EAGLEDIFF_NAVIGATION_TIMEOUT', 'EAGLEDIFF_IMAGE_TIMEOUT', 'EAGLEDIFF_IFRAME_TIMEOUT', 'EAGLEDIFF_READY_TIMEOUT', 'EAGLEDIFF_STABLE_CONTENT_TIMEOUT', 'EAGLEDIFF_JQUERY_READY_TIMEOUT', 'EAGLEDIFF_COOKIE_CONSENT_TIMEOUT', 'EAGLEDIFF_SVG_ANIMATION_TIMEOUT', 'EAGLEDIFF_DRUPAL_READY_TIMEOUT', 'EAGLEDIFF_SCROLL_TIMEOUT', 'EAGLEDIFF_FONT_TIMEOUT', 'EAGLEDIFF_FONT_LOAD', 'EAGLEDIFF_STYLESHEET_LOAD'].includes(cause.code)) return true;
  }
  const message = String(error?.message || error || '');
  // Images answered with a temporary server status (Drupal's 503 "Image
  // generation in progress", rate limits, gateway errors) or with an empty file
  // that is still being written can load on retry.
  if (/^Image response: HTTP (?:(?:429|502|503|504) |\d+ \(.*, empty body\)\.$)/m.test(message)) return true;
  return /ERR_NETWORK_CHANGED|net::ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_CONNECTION_TIMED_OUT|ERR_TIMED_OUT|ERR_ADDRESS_UNREACHABLE|ERR_CERT_COMMON_NAME_INVALID|net::ERR_CERT_COMMON_NAME_INVALID|ERR_CERT_AUTHORITY_INVALID|net::ERR_CERT_AUTHORITY_INVALID|Runtime\.callFunctionOn timed out|Protocol error[^\n]*: (?:Target|Session|Connection) closed|Connection closed\.|Navigation failed because browser has disconnected/i.test(message);
}

function buildBrowserLaunchOptions(config = {}) {
  const launchOptions = {
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--ignore-certificate-errors'],
    ignoreHTTPSErrors: true,
    executablePath: resolveChromePath(),
    headless: true
  };

  const protocolTimeout = Number(config.core?.protocolTimeout);
  if (Number.isFinite(protocolTimeout) && protocolTimeout > 0) {
    launchOptions.protocolTimeout = protocolTimeout;
  }

  return launchOptions;
}

// Usual Chrome/Chromium locations. Linux is tested; macOS and Windows paths
// follow the browsers' standard installers but are untested.
function chromeCandidates(platform, env) {
  if (platform === 'darwin') {
    const apps = ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Chromium.app/Contents/MacOS/Chromium'];
    return [
      ...apps.map(app => path.join('/Applications', app)),
      ...(env.HOME ? apps.map(app => path.join(env.HOME, 'Applications', app)) : [])
    ];
  }
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return roots.flatMap(root => [
      path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.win32.join(root, 'Chromium', 'Application', 'chrome.exe')
    ]);
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
}

function resolveChromePath({ platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  const candidates = [env.PUPPETEER_EXECUTABLE_PATH, env.CHROME_BIN, ...chromeCandidates(platform, env)].filter(Boolean);

  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate;
    }
  }

  if (platform !== 'win32') {
    try {
      const resolved = execFileSync('bash', [
        '-lc',
        'command -v google-chrome || command -v google-chrome-stable || command -v chromium || command -v chromium-browser'
      ], { encoding: 'utf8' }).trim();

      if (resolved) {
        return resolved;
      }
    } catch (error) {
      // Fall through to the final error below.
    }
  }

  throw new Error('No Chrome/Chromium executable found. Install Chrome or Chromium, or set CHROME_BIN to the browser\'s full path.');
}

function comparisonMetadata(selection, command = 'test') {
  return Object.fromEntries((selection.scenarios || []).flatMap(scenario => (selection.viewports || []).map(viewport => [
    getScreenshotFileName(scenario, viewport), {
      label: getScenarioLabel(scenario), url: command === 'reference' || command === 'calibrate' ? getScenarioReferenceUrl(scenario) : getScenarioUrl(scenario),
      viewport: `${viewport.label} (${viewport.width}×${viewport.height})`
    }
  ])));
}

function getCaptureBaseUrl(scenarios, mode) {
  const referenceBaseUrl = (scenarios.referenceBaseURL || '').replace(/\/$/, '');
  const testBaseUrl = (scenarios.testBaseURL || '').replace(/\/$/, '');

  if (mode === 'reference' || mode === 'calibrate') {
    return referenceBaseUrl;
  }

  if (mode === 'test' || mode === 'approve') {
    return testBaseUrl;
  }

  throw new Error(`Unsupported mode: ${mode}`);
}

function buildScenarioUrl(baseUrl, scenarioUrl) {
  const trimmedBaseUrl = baseUrl.replace(/\/$/, '');
  if (!scenarioUrl) {
    return trimmedBaseUrl;
  }

  if (/^https?:\/\//i.test(scenarioUrl)) {
    return scenarioUrl;
  }

  return `${trimmedBaseUrl}${scenarioUrl.startsWith('/') ? scenarioUrl : `/${scenarioUrl}`}`;
}

function getScenarioUrl(scenario) {
  return scenario.url || scenario.referenceUrl || '';
}

function getScenarioReferenceUrl(scenario) {
  return scenario.referenceUrl || scenario.url || '';
}

function getScenarioLabel(scenario) {
  if (scenario.label) {
    return scenario.label;
  }

  const source = scenario.url || scenario.referenceUrl || '';
  const label = String(source)
    .replace(/^\/+/, '')
    .replace(/\/+/g, ' ')
    .trim();

  return label || 'scenario';
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getScreenshotFileName(scenario, viewport) {
  const url = getScenarioUrl(scenario) || '/';
  let readableUrl = url;
  try {
    readableUrl = decodeURI(url);
  } catch {
    // Keep malformed percent escapes readable without losing URL identity.
  }
  const name = slugify(transliterate(readableUrl)).slice(0, 120) || 'homepage';
  const viewportName = slugify(transliterate(String(viewport.label || 'viewport'))).slice(0, 32) || 'viewport';
  // Keep the original URL and label so variants remain distinct despite lossy slugs.
  const identityParts = [url, viewport.label, viewport.width, viewport.height, viewport.deviceScaleFactor || 1];
  const id = getScenarioId(scenario);
  if (scenario.label || id !== undefined) identityParts.push(String(scenario.label || ''));
  if (id !== undefined) identityParts.push(id);
  const identity = JSON.stringify(identityParts);
  const hash = createHash('sha256').update(identity).digest('hex').slice(0, 16);
  return `${name}--${hash}__${viewportName}.png`;
}

function getScenarioId(scenario) {
  if (scenario.id !== undefined && (typeof scenario.id !== 'string' || !scenario.id.trim())) {
    throw new Error(`Invalid scenario id for URL ${getScenarioUrl(scenario)}. Expected a non-empty string.`);
  }
  return scenario.id;
}

function validateScreenshotNames(selection) {
  const names = new Set();
  for (const scenario of selection.scenarios) {
    getScenarioId(scenario);
    for (const viewport of selection.viewports || []) {
      const name = getScreenshotFileName(scenario, viewport);
      if (names.has(name)) {
        throw new Error(`Duplicate screenshot identity for URL ${getScenarioUrl(scenario)} with label ${JSON.stringify(scenario.label || '')} at viewport ${viewport.label}. Use distinct labels or IDs for same-URL scenarios, or remove duplicate scenarios/viewports.`);
      }
      names.add(name);
    }
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes === 0) {
    return `${seconds}s`;
  }

  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

async function readCompareResult() {
  const raw = await fsp.readFile(path.join(workingDir, 'out.json'), 'utf8');
  return JSON.parse(raw);
}

function buildResultEntry({ config, compareResult, selectedScenarios, viewports, workers, durationMs }) {
  const run = selectedScenarios.scenarios.length * viewports.length;
  const passed = Array.isArray(compareResult?.passedItems) ? compareResult.passedItems.length : 0;

  return {
    datetime: formatDateTimeStamp(new Date()),
    ref: config.referenceBaseURL || '',
    test: config.testBaseURL || '',
    run,
    passed,
    dur_sec: Math.max(0, Math.round(durationMs / 1000)),
    workers
  };
}

async function prependJsonArrayEntry(filePath, entry) {
  const existing = await readResults(filePath);
  const entries = Array.isArray(existing) ? existing : [];
  entries.unshift(entry);
  await fsp.writeFile(filePath, `${JSON.stringify(entries, null, 2)}\n`);
}

function printResultsComparison(currentEntry, previousEntry) {
  console.log(`[results] current  ${formatResultLine(currentEntry)}`);
  if (previousEntry) {
    console.log(`[results] previous ${formatResultLine(previousEntry)}`);
  }
}

function formatResultLine(entry) {
  return `${formatDateParts(entry.datetime)} | run=${entry.run} | passed=${entry.passed} | dur=${entry.dur_sec}s | workers=${entry.workers}`;
}

function formatDateTimeStamp(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? '+' : '-';
  const offsetHours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0');
  const offsetRemainder = String(Math.abs(offsetMinutes) % 60).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${offsetSign}${offsetHours}:${offsetRemainder}`;
}

function formatDateParts(datetime) {
  const [datePart, timePart] = String(datetime || '').split('T');
  if (!datePart || !timePart) {
    return String(datetime || '');
  }

  return `${datePart.replace(/-/g, '/')} ${timePart.replace(/\+.*$/, '')}`;
}

function formatDateStamp(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}/${month}/${day}`;
}

async function readJson(filePath) {
  const raw = await fsp.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

function parseArgs(argv) {
  const parsed = {
    command: argv[0] || null,
    filter: process.env.npm_config_filter || null,
    lastFailed: false,
    addPara: process.env.npm_config_addpara === 'true' || process.env.npm_config_addpara === '1',
    clean: true,
    workers: process.env.npm_config_workers ? Number(process.env.npm_config_workers) : undefined,
    runs: 1,
    // Arguments other than --runs, for the repeated calibrate runs.
    forwardedArgs: argv.slice(1).filter((value, index, values) =>
      value !== '--runs' && !value.startsWith('--runs=') && values[index - 1] !== '--runs')
  };

  for (let index = 1; index < argv.length; index += 1) {
    const value = argv[index];

    if (value === '--runs') {
      parsed.runs = validateRuns(argv[index + 1] ?? '');
      index += 1;
      continue;
    }
    if (value.startsWith('--runs=')) {
      parsed.runs = validateRuns(value.slice('--runs='.length));
      continue;
    }
    if (value === '--last-failed') {
      parsed.lastFailed = true;
    }
    else if (value.startsWith('--last-failed=')) {
      throw new Error('Use --last-failed without a value.');
    }
    else if (value.startsWith('--filter=')) {
      parsed.filter = value.slice('--filter='.length).trim();
    }
    else if (value === '--filter') {
      parsed.filter = (argv[index + 1] || '').trim();
      index += 1;
    }
    else if (value === '--addpara') {
      parsed.addPara = true;
    }
    else if (value.startsWith('--addpara=')) {
      parsed.addPara = value.slice('--addpara='.length) === 'true';
    }
    else if (value === '--clean') {
      parsed.clean = true;
    }
    else if (value.startsWith('--clean=')) {
      parsed.clean = value.slice('--clean='.length) === 'true';
    }
    else if (value === '--no-clean') {
      parsed.clean = false;
    }
    else if (value === '--profile') {
      parsed.profile = true;
    }
    else if (value === '--workers') {
      parsed.workers = Number(argv[index + 1] || 1);
      index += 1;
    }
    else if (value.startsWith('--workers=')) {
      parsed.workers = Number(value.slice('--workers='.length));
    }
  }

  if (parsed.workers !== undefined && (!Number.isInteger(parsed.workers) || parsed.workers < 1)) {
    throw new Error(`Invalid workers count: ${parsed.workers}`);
  }

  return parsed;
}

function buildRegSuitConfig(config) {
  const core = config.core;
  const thresholdRate = core?.thresholdRate ?? 0.01;
  const matchingThreshold = core?.thresholdRateColor ?? 0;
  if (!Number.isFinite(matchingThreshold) || matchingThreshold < 0 || matchingThreshold > 1) {
    throw new Error('core.thresholdRateColor must be a number between 0 and 1.');
  }

  return {
    core: {
      workingDir,
      actualDir: stagingActualDir,
      thresholdRate,
      matchingThreshold,
      // reg-suit compares 4 images at a time (one at a time below 20 images).
      // Decoding and diffing large PNGs is CPU-bound; use more cores, capped
      // because each process holds several full-page images in memory.
      concurrency: Math.min(8, Math.max(4, os.availableParallelism()))
    }
  };
}

async function normalizeReferenceDir(referenceDir) {
  await fsp.mkdir(referenceDir, { recursive: true });
  const entries = await fsp.readdir(referenceDir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  });

  for (const entry of entries) {
    const entryPath = path.join(referenceDir, entry.name);
    if (entry.isDirectory() && entry.name === 'expected') {
      const nestedImages = await listImageFiles(entryPath);
      for (const fileName of nestedImages) {
        await fsp.copyFile(path.join(entryPath, fileName), path.join(referenceDir, fileName));
      }
      await fsp.rm(entryPath, { recursive: true, force: true });
    }
  }

  const refreshedEntries = await fsp.readdir(referenceDir, { withFileTypes: true }).catch(() => []);
  await Promise.all(
    refreshedEntries
      .filter((entry) => !entry.isFile() || !entry.name.toLowerCase().endsWith('.png'))
      .map((entry) => fsp.rm(path.join(referenceDir, entry.name), { recursive: true, force: true }))
  );
}

function filterScenarios(scenarios, filter, config) {
  if (!filter) {
    return {
      ...config,
      scenarios
    };
  }

  const terms = filter
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean);

  const selected = scenarios.filter((scenario) => {
    // Match page details, never the shared host (including absolute scenario URLs).
    const pagePart = value => String(value ?? '').replace(/^(?:https?:)?\/\/[^/?#]*/i, '');
    const values = [
      scenario.label || getScenarioLabel({ url: pagePart(getScenarioUrl(scenario)) }),
      scenario.id,
      pagePart(scenario.url),
      pagePart(scenario.referenceUrl),
      pagePart(buildScenarioUrl(config.referenceBaseURL || '', getScenarioReferenceUrl(scenario))),
      pagePart(buildScenarioUrl(config.testBaseURL || '', getScenarioUrl(scenario)))
    ]
      .filter(Boolean)
      .map((value) => String(value).toLowerCase());

    return terms.some((term) => values.some((value) => value.includes(term.toLowerCase())));
  });

  if (selected.length === 0) {
    throw new Error(`No scenarios matched filter: ${filter}`);
  }

  return {
    ...config,
    filter,
    scenarios: selected
  };
}

function applyHideAndRemoveSelectors(page, scenario, config) {
  const hideSelectors = [
    ...normalizeScriptList(config.defaults?.hideSelectors),
    ...normalizeScriptList(scenario.hideSelectors)
  ];
  const removeSelectors = [
    ...normalizeScriptList(config.defaults?.removeSelectors),
    ...normalizeScriptList(scenario.removeSelectors)
  ];

  return (async () => {
    for (const selector of hideSelectors) {
      await hideSelector(page, selector);
    }

    for (const selector of removeSelectors) {
      await removeSelector(page, selector);
    }
  })();
}

async function runAddParagraph(page, scenario, config, addPara, command) {
  if (command !== 'test' || !addPara || !scenario.addParagraph) {
    return;
  }

  const hookConfig = {
    scenario,
    config,
    mode: 'ready'
  };

  const hook = require('./hooks/add-paragraph');
  await hook(page, hookConfig);
}

async function hideSelector(page, selector) {
  await page.addStyleTag({
    content: `${selector}{visibility:hidden!important;}`
  });
}

async function removeSelector(page, selector) {
  await page.evaluate((currentSelector) => {
    document.querySelectorAll(currentSelector).forEach((element) => element.remove());
  }, selector);
}

function normalizeScriptList(value) {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

async function populateExpectedSnapshots(workingDir, referenceDir, selection, filter) {
  const expectedDir = path.join(workingDir, 'expected');
  const keepNames = new Set(
    selection.scenarios.flatMap((scenario) => selection.viewports.map((viewport) => getScreenshotFileName(scenario, viewport)))
  );

  await fsp.rm(expectedDir, { recursive: true, force: true });
  await fsp.mkdir(expectedDir, { recursive: true });

  const fileNames = await listImageFiles(referenceDir);
  const namesToCopy = filter
    ? fileNames.filter((fileName) => keepNames.has(fileName))
    : fileNames;

  for (const fileName of namesToCopy) {
    await fsp.copyFile(path.join(referenceDir, fileName), path.join(expectedDir, fileName));
  }
}

async function directoryExists(directoryPath) {
  try {
    const stats = await fsp.stat(directoryPath);
    return stats.isDirectory();
  } catch (error) {
    return false;
  }
}

async function listImageFiles(directoryPath) {
  try {
    return (await fsp.readdir(directoryPath))
      .filter((fileName) => fileName.toLowerCase().endsWith('.png'))
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }

    throw error;
  }
}

async function stageActuals(actualDir, stageActualDir, scenarios, failedFileNames = new Set()) {
  const selectedFileNames = scenarios.scenarios.flatMap((scenario) =>
    scenarios.viewports.map((viewport) => getScreenshotFileName(scenario, viewport))
  ).filter(fileName => !failedFileNames.has(fileName));

  for (const fileName of selectedFileNames) {
    const sourcePath = path.join(actualDir, fileName);
    const destinationPath = path.join(stageActualDir, fileName);
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Missing actual screenshot: ${sourcePath}`);
    }

    await fsp.mkdir(path.dirname(destinationPath), { recursive: true });
    await fsp.copyFile(sourcePath, destinationPath);
  }
}

function normalizeClip(clip) {
  return {
    x: Math.max(0, Math.floor(clip.x)),
    y: Math.max(0, Math.floor(clip.y)),
    width: Math.max(1, Math.ceil(clip.width)),
    height: Math.max(1, Math.ceil(clip.height))
  };
}

async function promoteActualsToReferences(actualDir, expectedDir, scenarios, options) {
  const fileNames = await getSelectedActualFileNames(actualDir, scenarios, options);

  if (fileNames.length === 0) {
    throw new Error(`No screenshots found in ${path.relative(rootDir, actualDir)}`);
  }

  // Validate every source before modifying any baseline.
  for (const fileName of fileNames) {
    const image = await fsp.readFile(path.join(actualDir, fileName));
    if (!image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw new Error(`Invalid actual screenshot: ${fileName}`);
    }
  }

  if (options.overwriteAll) {
    await fsp.rm(expectedDir, { recursive: true, force: true });
  }

  await fsp.mkdir(expectedDir, { recursive: true });

  for (const fileName of fileNames) {
    const sourcePath = path.join(actualDir, fileName);
    const destinationPath = path.join(expectedDir, fileName);
    await fsp.copyFile(sourcePath, destinationPath);
  }

  console.log(
    `[eaglediff] Promoted ${fileNames.length} screenshots from ${path.relative(rootDir, actualDir)} to ${path.relative(rootDir, expectedDir)}`
  );
}

async function getSelectedActualFileNames(actualDir, scenarios, options = {}) {
  if (options.fileNames) return options.fileNames;
  if (options.overwriteAll) {
    return listImageFiles(actualDir);
  }

  if (!scenarios || !scenarios.scenarios || !scenarios.viewports) {
    return listImageFiles(actualDir);
  }

  const selectedFileNames = scenarios.scenarios.flatMap((scenario) =>
    scenarios.viewports.map((viewport) => getScreenshotFileName(scenario, viewport))
  );

  if (selectedFileNames.length === 0) {
    return listImageFiles(actualDir);
  }

  return selectedFileNames;
}

async function captureScreenshotsInWorkers({ command, config, scenarios, actualDir, baseUrl, addPara, workers, diagnostics, onCaptureFailure }) {
  const captureBatches = partitionCaptures(scenarios, workers);
  const totalScreenshots = scenarios.scenarios.length * scenarios.viewports.length;
  let completedScreenshots = 0;
  const workerPath = path.join(__dirname, 'capture-worker.js');
  const children = [];
  const reportWarning = require('./warnings').createWarningReporter(diagnostics
    ? (message, code, context) => diagnostics.warning(code, message, context) : undefined);
  let aborted = false;

  const deferred = [];
  const runBatch = (captures, workerId, phase = 'initial') => new Promise((resolve, reject) => {
    const child = fork(workerPath, [], {
      cwd: rootDir,
      env: process.env,
      stdio: ['inherit', 'inherit', 'inherit', 'ipc']
    });
    children.push(child);
    let settled = false;
    let retriedScreenshots = 0;

    const fail = (error) => {
      if (settled) {
        return;
      }

      settled = true;
      reject(error);
    };

    child.on('message', (message) => {
      if (aborted || !message || typeof message !== 'object') {
        return;
      }

      if (message.type === 'profile') {
        profile.merge(message.entries);
        return;
      }

      if (message.type === 'deferred') {
        deferred.push(message.entry);
        diagnostics?.deferred(message.entry);
        return;
      }

      if (message.type === 'warning') {
        reportWarning(message.code, message.message, message.context);
        return;
      }

      if (message.type === 'retry') {
        diagnostics?.retry(message.event);
        return;
      }

      if (message.type === 'capture-failed') {
        const error = new Error(message.message);
        error.fileName = message.fileName;
        error.page = message.page;
        error.workerStack = message.stack;
        error.workerDetails = message.details;
        try { onCaptureFailure(error); } catch (stop) { fail(stop); }
        return;
      }

      if (message.type === 'progress') {
        if (phase === 'deferred') {
          console.log(`[retry ${++retriedScreenshots}/${captures.length}] ${message.scenarioLabel} @ ${message.viewportLabel}`);
          return;
        }
        completedScreenshots += 1;
        const workerTag = captureBatches.length > 1 ? ` [w${workerId}]` : '';
        console.log(`[${completedScreenshots}/${totalScreenshots}]${workerTag} ${message.scenarioLabel} @ ${message.viewportLabel}`);
        return;
      }

      if (message.type === 'error') {
        const error = new Error(message.message || `Worker ${workerId} failed`);
        error.workerStack = message.stack;
        error.workerDetails = message.details;
        fail(error);
      }
    });

    child.on('error', fail);
    child.on('exit', (code) => {
      if (settled) {
        return;
      }

      settled = true;

      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`Worker ${workerId} exited with code ${code}`));
    });

    child.send({
      command,
      config,
      captures,
      actualDir,
      baseUrl,
      addPara,
      workerId,
      phase,
      continueOnFailure: typeof onCaptureFailure === 'function'
    });
  });
  try {
    await Promise.all(captureBatches.map((captures, index) => runBatch(captures, index + 1)));
    if (deferred.length) {
      console.log(`[eaglediff] Retrying ${deferred.length} failed capture(s) one at a time.`);
      await runBatch(deferred, 1, 'deferred');
    }
  } catch (error) {
    aborted = true;
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    }
    throw new Error(`${error.message}\nCapture run stopped after a failure; remaining workers were cancelled.`, { cause: error });
  }
}

function partitionCaptures(selection, workerCount) {
  const captures = selection.viewports.flatMap(viewport =>
    selection.scenarios.map(scenario => ({ scenario, viewport }))
  );
  const batchCount = Math.min(Math.max(1, Math.floor(workerCount)), captures.length);
  const batches = Array.from({ length: batchCount }, () => []);

  captures.forEach((capture, index) => {
    batches[index % batchCount].push(capture);
  });

  return batches;
}

async function runScripts(page, scriptSpecs, context) {
  for (const scriptSpec of scriptSpecs) {
    try {
      const scriptPath = resolveScriptPath(scriptSpec);
      // eslint-disable-next-line global-require, import/no-dynamic-require
      const script = require(scriptPath);
      const runner = typeof script === 'function' ? script : script.run;

      if (typeof runner !== 'function') {
        throw new Error(`Hook must export a function: ${scriptPath}`);
      }

      await profile.time(`hook: ${typeof scriptSpec === 'string' ? scriptSpec : path.basename(scriptPath)}`, () => runner(page, context));
    } catch (error) {
      throw new Error(`Hook: ${scriptSpec}\n${error.message}`, { cause: error });
    }
  }
}

function resolveScriptPath(scriptSpec) {
  return resolveHookPath(scriptSpec, { helperDir, rootDir });
}

// Resolve reg-suit the way Node resolves Eaglediff's own dependencies: inside
// its node_modules in a checkout, next to it when npm installed it.
function resolveRegSuitBin(dir = helperDir) {
  return createRequire(path.join(dir, 'package.json')).resolve('reg-suit/lib/cli.js');
}

function runRegSuit(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [resolveRegSuitBin(), ...args], { stdio: ['inherit', 'pipe', 'inherit'], cwd: rootDir, shell: false });
    const output = createInterface({ input: child.stdout, crlfDelay: Infinity });
    output.on('line', (line) => {
      // Eaglediff supplies local references directly; snapshot-key discovery is unused.
      if (stripVTControlCharacters(line).trim() === '[reg-suit] info Skipped to detect the previous snapshot key because key generator plugin is not set up.') return;
      process.stdout.write(`${line}\n`);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`reg-suit ${args[0]} failed with exit code ${code}`));
    });
  });
}

if (require.main === module) {
  main().catch((error) => {
    reportError(error);
    process.exitCode = 1;
  });
}

module.exports = {
  resolveRegSuitBin,
  filterScenarios,
  captureScreenshots,
  resolveChromePath,
  buildBrowserLaunchOptions,
  buildScenarioUrl,
  getScenarioLabel,
  getScenarioUrl,
  getScreenshotFileName,
  validateScreenshotNames,
  slugify
};

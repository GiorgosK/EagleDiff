// A stylesheet that fails to load leaves the page unstyled or in fallback
// fonts, and no other check notices: a missing font stylesheet declares no web
// fonts for the font check to wait for. This tracks the capture's stylesheet
// requests so the capture can fail before its screenshot and be retried.
// Network errors and temporary server statuses fail the capture; other HTTP
// errors (a stale link answering 404) only warn, because they repeat on every
// visit and the page looks the same each time.
const TEMPORARY_STATUS = new Set([408, 429, 500, 502, 503, 504]);

module.exports = function trackStylesheetRequests(page) {
  const failures = new Map();
  const permanent = new Map();
  const onResponse = response => {
    const request = response.request();
    if (request.resourceType() !== 'stylesheet') return;
    const url = request.url();
    const status = response.status();
    if (status < 400) {
      failures.delete(url);
      permanent.delete(url);
    } else if (TEMPORARY_STATUS.has(status)) failures.set(url, `HTTP ${status}`);
    else permanent.set(url, status);
  };
  const onFailed = request => {
    if (request.resourceType() !== 'stylesheet') return;
    const reason = request.failure()?.errorText || 'network error';
    // The page removed or replaced the link; nothing is missing.
    if (reason === 'net::ERR_ABORTED') return;
    failures.set(request.url(), reason);
  };
  page.on('response', onResponse);
  page.on('requestfailed', onFailed);
  return {
    check(reportWarning) {
      for (const [url, status] of permanent) {
        reportWarning?.(`stylesheet-http-${status}:${url}`,
          `Warning: Stylesheet answered HTTP ${status}: ${url}. The page is captured without it.`);
      }
      if (!failures.size) return;
      // The terminal shows the first line, so it names the stylesheet.
      const [[url, reason], ...others] = failures;
      const error = new Error([
        `Stylesheet did not load (${reason}): ${url}${others.length ? ` and ${others.length} more` : ''}`,
        'Without it the page would be captured without its styles or web fonts.',
        ...others.map(([otherUrl, otherReason]) => `Also failed (${otherReason}): ${otherUrl}`)
      ].join('\n'));
      error.code = 'EAGLEDIFF_STYLESHEET_LOAD';
      throw error;
    },
    dispose() {
      page.off('response', onResponse);
      page.off('requestfailed', onFailed);
    }
  };
};

/**
 * The analytics of the newsletter issue pages, which the Worker renders without
 * the Next app: PostHog only, loaded once the content is on screen.
 */

/** A plain browser script, or an empty one without a key and host. */
export const issueAnalyticsScript = (key?: string, host?: string): string => {
  if (!key || !host) return "";
  const loader = `${host.replace(/\/$/, "").replace(".i.posthog.com", "-assets.i.posthog.com")}/static/array.js`;

  // array.js creates window.posthog itself, so no stub is needed. init
  // captures the page view. A signup click leaves the page, hence the beacon.
  return `(function () {
  var ready = false;
  function load() {
    var script = document.createElement("script");
    script.src = ${JSON.stringify(loader)};
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = function () {
      window.posthog.init(${JSON.stringify(key)}, {
        api_host: ${JSON.stringify(host)},
        capture_exceptions: true
      });
      ready = true;
    };
    document.head.appendChild(script);
  }
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-signup]");
    if (!button || !ready) return;
    window.posthog.capture(
      "newsletter_issue_signup_clicked",
      { newsletter: button.dataset.newsletter, issue_date: button.dataset.issueDate },
      { transport: "sendBeacon", send_instantly: true }
    );
  });
  window.addEventListener("load", function () {
    if (window.requestIdleCallback) window.requestIdleCallback(load);
    else setTimeout(load, 1);
  });
})();
`;
};

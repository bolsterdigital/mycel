// One pageview for a site that opted into measurement (docs/reference/analytics.md § Pageviews).
// The server decided before this tag existed that the page counts, and under which address
// (`pageviewDecision`); this file sends that decision, read from its own tag.
//
// Where the site records arrivals (`data-arrival`) it also says what kind of place the visitor came
// from, as the `utm_source` of the decided address: one class of a closed list, or nothing. Only
// then does it read the referrer and the address, and hands them to core's own function
// (`arrival-class.ts`, the module the tag names); neither leaves the browser, nor does an edition's
// id. Without that module the visit still counts, without a class. Otherwise it reads nothing of the page:
// never its title or storage, and without `data-arrival` not its address or referrer either, so a
// query, fragment, token or alias host that passed the route rules cannot reach Plausible.
// `r` is null and the request carries no referrer and no credentials.
//
// A plain classic file in `static/`, served from the site's own origin, so `script-src 'self'`
// covers it without a nonce; the request goes to the one origin `connect-src` names. `no-cors`
// with a text body is a simple request: no preflight, and nothing of the answer is read.
// Rejected: Plausible's own script, which reports `location.href` and `document.referrer` and
// would be a third-party script on every counted page, and its manual mode, which still needs an
// inline call that the nonce policy would have to carry.
(() => {
  const tag = document.currentScript;
  if (!tag) return;
  const { endpoint, domain, url, arrival } = tag.dataset;
  if (!endpoint || !domain || !url) return;
  const send = (address) =>
    fetch(endpoint, {
      method: 'POST',
      mode: 'no-cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ n: 'pageview', u: address, d: domain, r: null }),
    }).catch(() => {});
  if (!arrival) return void send(url);
  // Read before the module is there: the address can change while it loads.
  const visit = { referrer: document.referrer, url: new URL(location.href) };
  import(arrival)
    .then(({ reportedClass }) => reportedClass(visit, [domain, new URL(url).hostname]))
    .catch(() => null)
    .then((found) => send(found ? `${url}?utm_source=${found}` : url));
})();

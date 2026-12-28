// The one page a closed site shows a visitor, at every address (ADR 047 rule 3): our words, no
// name, logo, colour or language of the site, so it says nothing the site filled in, not even
// whether the address would exist. One button starts the view pass for a member of its team.
//
// A whole document from the hook, not a route: the public layout and its theme are the site's, and
// a page that must never leak them is safest where none of them is loaded. Its policy is its own
// and allows one nonce'd style and nothing else. 403, `no-store` and `noindex`: nothing here may
// be kept or indexed as the content of the address, and a monitor sees that visitors get nothing.
// Rejected: 401 (there is no HTTP authentication to answer with), 404 (it would hide from the
// team's own monitor that the site is there and closed) and 200 (a search engine would index it).

import { randomBytes } from 'node:crypto';
import { textDirection } from '@mycel/core';
import { ui } from '../../../../i18n/index.js';
import { adminLanguage } from '../../admin/admin-paths.js';
import { NO_STORE } from '../../http/http-cache.js';

const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `
:root{color-scheme:light dark;--fg:#1c1917;--bg:#fafaf9;--on:#fff;--act:#14532d;--focus:#1d4ed8}
@media(prefers-color-scheme:dark){:root{--fg:#f5f5f4;--bg:#1c1917;--on:#052e16;--act:#86efac;--focus:#93c5fd}}
body{margin:0;min-height:100svh;display:grid;grid-template-columns:minmax(0,34rem);place-content:center;background:var(--bg);color:var(--fg);font:1.0625rem/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}
main{box-sizing:border-box;min-width:0;padding:min(2rem,6vw)}
h1{margin:0 0 .75rem;font-size:clamp(1.25rem,8vw,1.75rem);line-height:1.2;text-wrap:balance}
p{margin:0 0 1.5rem}
a{display:inline-block;box-sizing:border-box;min-height:2.75rem;padding:.6rem 1.25rem;border-radius:.5rem;background:var(--act);color:var(--on);font-weight:600;text-decoration:none}
a:hover{text-decoration:underline}
a:active{opacity:.85}
a:focus-visible{outline:3px solid var(--focus);outline-offset:3px}`;

/** `start` is where the button goes; `retry` says that the visitor's own attempt just failed. */
export function closedPage(
  acceptLanguage: string | null,
  start: string,
  { retry = false }: { retry?: boolean } = {}
): Response {
  // The visitor's language among ours: the site's languages are something it chose.
  const lang = adminLanguage(undefined, acceptLanguage);
  const t = ui(lang);
  const nonce = randomBytes(16).toString('base64');
  const title = escape(t('site.closed.title'));
  const html = `<!doctype html>
<html lang="${lang}" dir="${textDirection(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<link rel="icon" href="data:,">
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${escape(t(retry ? 'site.closed.retry' : 'site.closed.body'))}</p>
<a href="${escape(start)}">${escape(t('site.closed.view'))}</a>
</main>
</body>
</html>
`;
  return new Response(html, {
    status: 403,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': NO_STORE,
      vary: 'accept-language',
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

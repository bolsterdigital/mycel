#!/usr/bin/env node
// How many signatures a day an installation takes (docs/reference/capacity.md § The load test).
// It plays a petition against a web process and a worker of its own on a scratch database: visitors
// arrive on a clock whether or not the server keeps up, each reads five pages and signs once over
// HTTP, and the worker mails through a provider that sends nothing (worker.mjs).
//
//   node --env-file=<scratch env> scripts/load/load-test.mjs --scenario day
//
//   day       5,000 signatures: a calm part, a busy hour of 1,000, a minute of 50 a second
//   big-day   25,000 on a site that has 100,000 supporters, a busy hour of 5,000, the same minute
//   trouble   1,000 an hour while the provider is slow, then refuses, then is down for an hour
//
// `--speed` plays the calm part and the busy hour faster (default 10); the minute and the trouble
// are always in real time. Exits 1 when a line of the verdict is not met.
//
// Rejected: a load tool such as k6 (a second language and a binary for what is a clock and a
// form post here, and it cannot count what the provider got twice), calling the use cases without
// HTTP (leaves out the page rendering that shares the web process), and a closed loop of N busy
// visitors (it slows down with the server and so hides the queue a real crowd would build).

import { fork, spawn } from 'node:child_process';
import http from 'node:http';
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'kysely';
import { createRuntime, loadConfig } from '@mycel/api/compose';
import { createDb, withTenant } from '@mycel/db';
import {
  contentPath,
  issueProofChallenge,
  issueStartedToken,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { ROOT } from '../lib/repo.mjs';

const { values: opts } = parseArgs({
  options: {
    scenario: { type: 'string', default: 'day' },
    speed: { type: 'string', default: '10' },
    port: { type: 'string', default: '4599' },
    'mail-ms': { type: 'string', default: '250' },
    /** trouble: minutes slow, refusing and down. */
    trouble: { type: 'string', default: '10,30,60' },
  },
});
const MINUTE = 60;
const speed = Number(opts.speed);
const mailMs = Number(opts['mail-ms']);
const [slow, refuse, down] = opts.trouble.split(',').map((m) => Number(m) * MINUTE);
/** Signatures, the seconds they take, and what the provider does meanwhile. */
const day = (total, hour) => [
  { name: 'calm', n: total - hour - 3000, s: ((total - hour - 3000) / hour) * (3600 / speed) },
  { name: 'busy hour', n: hour, s: 3600 / speed },
  { name: 'busy minute', n: 3000, s: MINUTE },
];
const perHour = (s) => Math.round((s / 3600) * 1000);
const SCENARIOS = {
  day: { supporters: 0, phases: day(5000, 1000) },
  'big-day': { supporters: 100_000, phases: day(25_000, 5000) },
  trouble: {
    supporters: 0,
    phases: [
      { name: 'slow', n: perHour(slow), s: slow, provider: { mode: 'ok', ms: 5000, lose: 20 } },
      { name: 'refusing', n: perHour(refuse), s: refuse, provider: { mode: 'refuse', ms: mailMs } },
      { name: 'down', n: perHour(down), s: down, provider: { mode: 'down' } },
    ],
  },
};
const scenario = SCENARIOS[opts.scenario];
if (!scenario) throw new Error(`--scenario is one of ${Object.keys(SCENARIOS).join(', ')}`);

const config = loadConfig();
// The one guard that matters: this fills a database with people who do not exist, and its worker
// takes over every mail that waits there.
const database = new URL(config.DATABASE_URL).pathname.slice(1);
if (!/load/.test(database)) throw new Error(`refusing ${database}: the name must contain "load"`);
if (config.MAILER !== 'console' || config.NODE_ENV === 'production')
  throw new Error('needs MAILER=console and NODE_ENV other than production');

const rt = createRuntime(config, { service: 'cli', writeLog: () => {} });
const owner = createDb(config.DATABASE_URL, 2);

/** A new site with one open petition, and the supporters it already has. */
async function petition() {
  const slug = `load-${Date.now().toString(36)}`;
  const { id } = await testTenant(owner, slug, { platformDomain: config.PLATFORM_DOMAIN });
  const admin = systemPrincipal(id, 'load-test');
  const run = (useCase, input) => rt.invoker.run(useCase, admin, input);
  const { defaultLocale: locale } = await rt.tenants.findBySlug(slug);
  const made = await run(useCases.composeCampaign, {
    kind: 'petition',
    title: { [locale]: 'Save the park' },
    defaultLocale: locale,
    locales: [locale],
    goal: { target: 150_000, milestones: [] },
  });
  const { revision } = await run(useCases.getItem, { itemId: made.landingItemId });
  const published = await run(useCases.publishItem, {
    itemId: made.landingItemId,
    revisionId: revision.id,
    locale,
  });
  await run(useCases.openCampaign, { campaignId: made.id, baseUpdatedAt: made.updatedAt });
  const { form } = await run(useCases.getForm, { id: made.formId });
  if (scenario.supporters)
    await withTenant(owner, admin, async (trx) => {
      await sql`
        with s as (
          insert into supporters (tenant_id, id, email, first_seen, last_activity, lists,
                                  applied_through_at, applied_through_id, pending_lists, grants)
          select ${id}, gen_random_uuid(), 'seed' || g || '@example.org', now(), now(), '{}',
                 now(), 'seed', '{}', '[]'::jsonb
          from generate_series(1, ${scenario.supporters}::int) g
          returning id)
        insert into campaign_participations
          (tenant_id, campaign_id, supporter_id, submission_id, confirmed_at)
        select ${id}, ${made.id}, s.id, gen_random_uuid(), now() - interval '1 day' from s`.execute(
        trx
      );
    });
  return { id, slug, admin, locale, form, published };
}

const agent = new http.Agent({ keepAlive: true, maxSockets: 512 });
const origin = `http://localhost:${opts.port}`;
/** One request as a visitor with an address of its own: the limit per address is not the test. */
function request(method, path, address, body) {
  // Without `accept` SvelteKit answers a post as its own client, with 200 and JSON.
  const headers = { 'x-forwarded-for': address, origin, accept: 'text/html' };
  if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
  const started = performance.now();
  return new Promise((resolve) => {
    const req = http.request(`${origin}${path}`, { method, headers, agent }, (res) => {
      let size = 0;
      res.on('data', (d) => (size += d.length));
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          location: res.headers.location,
          size,
          ms: performance.now() - started,
        })
      );
    });
    req.setTimeout(60_000, () => req.destroy(new Error('no answer in 60 s')));
    req.on('error', (e) =>
      resolve({ status: e.message, size: 0, ms: performance.now() - started })
    );
    req.end(body);
  });
}

const sha256 = async (text) =>
  Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).toString(
    'hex'
  );

/** What the browser of person `i` posts, a minute after opening the page. */
async function signature(site, i) {
  const now = new Date();
  // The smallest challenge there is: solving it is the visitor's work, not the server's.
  const c = await issueProofChallenge(rt.signer, site.form.id, now, 1);
  const number = (await sha256(`${c.salt}0`)) === c.challenge ? 0 : 1;
  const body = new URLSearchParams({
    formId: site.form.id,
    website: '',
    _started: await issueStartedToken(rt.signer, site.form.id, new Date(now - MINUTE * 1000)),
    _proof: btoa(
      JSON.stringify({
        algorithm: 'SHA-256',
        challenge: c.challenge,
        number,
        salt: c.salt,
        signature: c.signature,
      })
    ),
  });
  for (const f of site.form.fields)
    body.set(
      f.name,
      f.type === 'email'
        ? `load-${i}@example.org`
        : f.type === 'consent' || f.type === 'checkbox'
          ? 'on'
          : 'Test'
    );
  return body.toString();
}

const address = (i) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
const percentile = (list, p) =>
  Math.round(
    [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(p * list.length))]
  );

/** `n` visitors spread evenly over `s` seconds, each five pages and one signature. */
async function phase(site, path, { name, n, s }, offset) {
  const signs = [];
  const pages = [];
  const answers = {};
  const visits = [];
  const start = performance.now();
  for (let i = 0; i < n; i++) {
    const wait = start + (i * s * 1000) / n - performance.now();
    if (wait > 1) await sleep(wait);
    const who = offset + i;
    visits.push(
      (async () => {
        const read = Array.from({ length: 5 }, () => request('GET', path, address(who)));
        const body = await signature(site, who);
        const signed = await request('POST', path, address(who), body);
        // A refused post renders the page again with 4xx; only a redirect is a signature.
        const answer = signed.status === 303 ? 'signed' : `signature ${signed.status}`;
        answers[answer] = (answers[answer] ?? 0) + 1;
        signs.push(signed.ms);
        for (const page of await Promise.all(read)) {
          pages.push(page.ms);
          if (page.status !== 200)
            answers[`page ${page.status}`] = (answers[`page ${page.status}`] ?? 0) + 1;
        }
      })()
    );
  }
  // A phase lasts as long as it says, also when the last visitor comes earlier.
  await sleep(Math.max(0, start + s * 1000 - performance.now()));
  await Promise.all(visits);
  const result = {
    phase: name,
    signatures: n,
    seconds: Math.round(s),
    took: Math.round((performance.now() - start) / 1000),
    ...answers,
    signMs: {
      p50: percentile(signs, 0.5),
      p95: percentile(signs, 0.95),
      max: percentile(signs, 1),
    },
    pageMs: { p50: percentile(pages, 0.5), p95: percentile(pages, 0.95) },
  };
  console.log(JSON.stringify(result));
  return result;
}

/** What the database holds: signatures, mail that left, mail that waits, mail given up. */
const stand = (site) =>
  withTenant(owner, site.admin, async (trx) => {
    const { rows } = await sql`
      select (select count(*)::int from form_submissions where tenant_id = ${site.id}) as signatures,
             count(*) filter (where sent_at is not null)::int as sent,
             count(*) filter (where sent_at is null and abandoned_at is null)::int as waiting,
             count(*) filter (where abandoned_at is not null)::int as abandoned
      from mail_sends where tenant_id = ${site.id}`.execute(trx);
    return rows[0];
  });

const site = await petition();
const path = `/${site.slug}${contentPath(site.published, site.locale, site.locale)}`;
const env = { ...process.env, PUBLIC_BASE_URL: origin };
const web = spawn(process.execPath, [`${ROOT}/apps/web/build/index.js`], {
  env: { ...env, PORT: opts.port, ORIGIN: origin, ADDRESS_HEADER: 'x-forwarded-for' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const worker = fork(new URL('worker.mjs', import.meta.url), { env });
const fromWorker = () => new Promise((resolve) => worker.once('message', resolve));
await fromWorker();
worker.send({ behave: { mode: 'ok', ms: mailMs, lose: 0 } });

let verdict = [];
try {
  let up = { status: 0 };
  for (let i = 0; i < 60 && up.status !== 200; i++) {
    await sleep(500);
    up = await request('GET', path, '10.255.0.1');
  }
  if (up.status !== 200) throw new Error(`${path} answers ${up.status}`);
  console.log(
    JSON.stringify({
      scenario: opts.scenario,
      speed,
      mailWorkers: config.MAIL_WORKERS,
      pool: config.DB_POOL_MAX,
      mailMs,
      pageBytes: up.size,
    })
  );
  const results = [];
  let offset = 1;
  for (const p of scenario.phases) {
    if (p.provider) worker.send({ behave: { lose: 0, ...p.provider } });
    results.push(await phase(site, path, p, offset));
    offset += p.n;
  }
  worker.send({ behave: { mode: 'ok', ms: mailMs, lose: 0 } });

  // Until every signature has its mail, or nothing has moved for longer than the longest wait.
  const ended = performance.now();
  const total = offset - 1;
  let now = await stand(site);
  let moved = performance.now();
  while (now.sent + now.abandoned < now.signatures && performance.now() - moved < 150 * 60_000) {
    await sleep(5000);
    const next = await stand(site);
    if (next.sent !== now.sent || next.abandoned !== now.abandoned) moved = performance.now();
    now = next;
  }
  const drained = Math.round((performance.now() - ended) / 1000);
  const reply = fromWorker();
  worker.send({ report: true });
  const provider = await reply;
  console.log(JSON.stringify({ ...now, drainedAfterSeconds: drained, provider }));

  const signed = results.reduce((sum, r) => sum + (r.signed ?? 0), 0);
  const worst = Math.max(...results.map((r) => r.signMs.p95));
  const errors = results.flatMap((r) => Object.keys(r).filter((k) => /^(page|signature) /.test(k)));
  verdict = [
    ['every signature is taken and stored', signed === total && now.signatures === total],
    ['no page and no signature fails', errors.length === 0],
    ['signing stays under 2 s (p95 of every part)', worst < 2000],
    ['every mail left exactly once', provider.taken === total && provider.twice === 0],
    ['no mail is given up', now.abandoned === 0 && now.waiting === 0],
    ...(opts.scenario === 'trouble'
      ? []
      : [['the mail queue is empty within an hour', drained < 3600]]),
  ];
  for (const [line, met] of verdict) console.log(`${met ? 'ok  ' : 'NOT '} ${line}`);
} finally {
  web.kill();
  worker.send({ stop: true });
  agent.destroy();
  await rt.close();
  await owner.destroy();
}
process.exitCode = verdict.length && verdict.every(([, met]) => met) ? 0 : 1;

# Capacity

How much one installation takes, what to turn up when it is not enough, and how it says so in time. The settings are read in `packages/api/src/runtime/config.ts`, the signals are `packages/api/src/signals.ts`, the load test is [`scripts/load/load-test.mjs`](../../scripts/load/load-test.mjs).

## In short

A signature is stored at once; its confirmation mail follows from the queue. So a busy moment costs a visitor nothing as long as the web process keeps up, and shows as mail that comes later. Three things bound a day: the web process (pages and signatures), the worker (mails side by side) and the quota of the mail provider's account.

## What a page costs

A petition page asks the database 27 statements in two transactions, 100,000 signatures or none. Until 2026-12-29 it was 88 in 18, because every use case opened a transaction of its own and they read the same settings row fourteen times. Three things keep it low:

- **One transaction per page.** The reads of a public request share it ([database.md](database.md)); it closes as soon as the page waits for something else.
- **One read of the settings row**, shared by every setting on it, without the logo and font files.
- **A large count is reused.** From ten thousand participations on, a page may show a count up to fifteen seconds old (ADR 033 rule 8); counting 100,000 takes longer than the rest of the page's statements together.

On one development machine (web and Postgres side by side, twenty readers at a time) that took a page with 100,000 signatures from 337 to 517 a second.

## On a server like production

Measured on 2026-12-29 on the production server while it held no site: two shared ARM processors of 2 GHz and 4 GB of memory, with the load test below in containers of its own beside the running installation, a Postgres with the limit of production (448 MB), four mail workers and a provider that takes a quarter of a second per mail. The visitors of the test run on the same two processors, so a real crowd leaves the server a little more.

| What                                                   | Before the shared transaction | With it                    |
| ------------------------------------------------------ | ----------------------------- | -------------------------- |
| processor time for one petition page, web and Postgres | 33 ms and 17 ms               | 27 ms and 10 ms            |
| signatures a second it keeps up with, five pages each  | about 4                       | 6, with the edge at 7 or 8 |
| a minute of 3,000 signatures                           | took more than 12 minutes     | took 6.5 to 7.5 minutes    |

- **A day of 5,000** (`day`, `--speed 10`): the calm part and the busy hour sign in 0.2 seconds (p95). Every signature is stored and every mail leaves once.
- **A day of 25,000 on a site with 100,000 supporters** (`big-day`, `--speed 4`, so 5.6 signatures a second for 66 minutes): 0.5 seconds in the calm part and 1.0 in the busy hour (p95), every signature stored, every mail left once, the queue empty 70 seconds after the last signature. Postgres held up to 425 MB of its 448.
- **The busy minute of 50 a second fails in both.** Nothing is lost and no page fails, but the server works the 3,000 off in about seven minutes, so half the visitors wait more than three. That is the one line of the verdict the two days do not meet.
- **The ceiling.** Up to 6 signatures a second, each with five pages, signing stays under 0.4 seconds (p95). At 7 and 8 it is 1 to 4 seconds, and from 10 on a queue builds. Six a second is 21,600 an hour, for all sites together.

What bounds it is the web process: rendering a page takes 27 ms of processor time there, nearly three times what Postgres needs for it. More signatures a second ask for more or faster processors and more than one web process, which is not tried.

## Settings

| Variable             | Default | Meaning                                                                                                                                                         |
| -------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAIL_WORKERS`       | 1       | mails sent side by side: this many outbox loops and this many loops of the `mail` pool, which offers mail again ([jobs.md](jobs.md)); at most `DB_POOL_MAX` - 5 |
| `DB_POOL_MAX`        | 10      | the most connections one pool opens, in every process                                                                                                           |
| `MAIL_MONTHLY_QUOTA` | unset   | what the account at the mail provider may send per calendar month, over all sites; only the signal reads it                                                     |

**Mail.** One loop sends one mail at a time, so with a provider that takes a quarter of a second it sends about three or four a second. An outbox loop holds its database connection for its whole batch, also while the provider is silent; that is why `MAIL_WORKERS` stays under the pool, with five connections left for the job loops and the signals. A second worker process works as well (`SKIP LOCKED`, ADR 011 rule 4), but `PausingMailer` keeps its pause per process, so each finds out about a full quota by itself.

**Connections.** A web and an api process have two pools each and a worker three, so one of each opens at most `7 × DB_POOL_MAX`. Keep that, plus the backup and a `psql`, below `max_connections` of Postgres (100 in its image): 12 is the most that fits without raising it.

## Signals

The worker looks every minute at the mail that waits and every hour at the limits. A signal is a `CapacityWarning` to the `ErrorReporter` ([observability.md](observability.md#error-reports)): a log line always, and with `ERROR_REPORTING_DSN` an issue in the tracker, which can mail it. The message has no numbers, so the tracker keeps one issue; the numbers are in the tags.

| Signal                                  | When                                                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| mail waits                              | the oldest event in the outbox is five minutes old, or three mails were refused or unanswered for that long                                                            |
| a site is near its supporter limit      | 80% of `supporters.max`                                                                                                                                                |
| a site is near its mail limit           | 70% of `mail.monthly_max`                                                                                                                                              |
| a site is over a limit                  | more supporters than `supporters.max`, or more mail this month than `mail.monthly_max`; only a soft limit allows it ([entitlements.md](entitlements.md#hard-and-soft)) |
| the installation is near its mail quota | the mail of all sites together reaches 70% of `MAIL_MONTHLY_QUOTA`; mail of an erased person no longer counts                                                          |
| a site sent a terabyte                  | the sound and video of one site reach 1 TB in a calendar month ([entitlements.md](entitlements.md#traffic)); once per month, and nothing is slowed down                |

A signal is given once when its condition begins and again only after it ended. The process remembers that, so a restart may repeat one; the terabyte signal alone is remembered on the month's row and is not repeated. Mail of a suspended site waits on purpose and gives none, and mail the worker no longer looks at, such as a sign-in link that expired during an outage, stops counting.

## The load test

It plays a petition over HTTP: visitors arrive on a clock, each reads five pages and signs once, against a web process and a worker the script starts itself. The provider sends nothing and only takes addresses at `example.org`; the script refuses a database whose name does not contain `load`, and `NODE_ENV=production`.

| Scenario  | What happens                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `day`     | 5,000 signatures: a calm part, a busy hour of 1,000 and a minute of 50 a second                                                                                       |
| `big-day` | 25,000 on a site with 100,000 supporters, a busy hour of 5,000 and the same minute                                                                                    |
| `trouble` | 1,000 an hour while the provider takes five seconds per mail and loses one answer in twenty (10 minutes), refuses for its quota (30 minutes) and is down (60 minutes) |

```sh
docker exec mycel-postgres-1 psql -U mycel -d postgres -c 'create database mycel_load owner mycel'
# .scratch/load.env: a copy of .env whose three database URLs end in /mycel_load
npm run build
node --env-file=.scratch/load.env packages/db/dist/infra/migrate.js
node --env-file=.scratch/load.env scripts/load/load-test.mjs --scenario day
```

`--speed` plays the calm part and the busy hour faster (10 by default). Keep it low enough that the busy hour stays under 50 signatures a second (180 for `day`, 36 for `big-day`), or the test measures its own hurry. `trouble` runs in real time and takes about three hours, because the waits it tests are real. The script ends with a verdict per line and exits 1 when one is not met: every signature stored, no failed page, signing under two seconds (p95), every mail taken by the provider exactly once, none given up, and for the two days an empty queue within an hour.

It leaves out what happens after the mail (following the confirmation link is cheaper than signing) and the proxy: it talks to the web process itself, with an address per visitor, because the limit per address is not what it tests. Drop the database afterwards.

# Continuous integration

What GitHub Actions proves at each event, what it may reuse, and what it costs. The workflows are the source; this page is the contract they keep. The test layers behind the jobs are in [testing.md](../architecture/testing.md), the branch protection and the merge queue in [frontend-quality-enforcement.md](frontend-quality-enforcement.md).

The repository is public (AGPL-3.0). Workflows run on `ubuntu-24.04` with a read-only token and no secrets; only `release.yml` may write. Fork pull requests run on the same terms.

## What runs when

| Event          | `verify.yml`                                                          | `frontend-quality.yml`                             |
| -------------- | --------------------------------------------------------------------- | -------------------------------------------------- |
| Pull request   | everything, plus the DCO and unchanged-migrations checks              | the default set                                    |
| Merge queue    | reuses the PR run on exactly the same tree, otherwise everything      | the same rule                                      |
| Push to `main` | reuses the queue run on exactly the same commit, otherwise everything | the same rule                                      |
| By hand        | everything                                                            | the full set (all locales, caches, admin and demo) |
| Weekly         | does not run                                                          | the full set                                       |

`release.yml` runs on a tag and builds, attests and checks its own image from the tagged commit. `restore-drill.yml` runs monthly and on pull requests that touch what it restores. `dependency-audit.yml` audits the whole dependency tree weekly. None of the three reads or reuses a result of the two workflows above. Nothing deploys from a push to `main`.

Eight checks are required, on the pull request and on the queue's commit: `verify`, `security`, `image`, `compose`, `prepare`, `measure (default, nl, mobile, fresh)`, `measure (default, nl, desktop, fresh)` and `frontend-quality`. Main requires none: a commit gets there only after the queue passed it.

## Reuse of an earlier run

Job `reuse` in both workflows asks `scripts/queue-reuse.mjs` for one answer, each workflow for itself. On main the answer is yes only when all of this holds:

- the event is a push to `refs/heads/main`;
- the newest `merge_group` run of the same workflow file on the same commit, its latest attempt, completed with success;
- that run came from this repository and from a queue branch for `main`;
- its gate job (`verify` or `frontend-quality`) ran and passed.

Anything else runs in full: a commit pushed around the queue, a red, cancelled or unfinished run, an unexpected origin, an API error. The run's summary names the reason and links the run it leans on. That run may itself have reused the pull request's run on the same tree; its own summary links it.

To run main in full on purpose, start the workflow by hand on `main`. Re-running a reused run asks the same question and gets the same answer.

A reused main still does two things:

- **Caches.** Other refs can only read what a run on main saved. Job `main-caches` restores the npm and browser package caches and fills what is missing. In `frontend-quality.yml` a reused `prepare` does not use the npm cache at all: it installs nothing, and would save an empty cache under the key every later run reads.
- **Quality baseline.** A pull request compares its measurements with the newest passed summary of main or of main's queue (`scripts/quality/baseline.mjs`).

What it gives up: a second run on the same commit used to show flaky tests. Of the last 300 Verify runs on main before this change, 45 were red, each on a commit the queue had passed; the 24 newest were read and showed time-outs, service failures and single browser tests. Flakes still show on pull requests and in full queue runs.

## Cost

GitHub charges nothing for standard runners in a public repository; the budget is waiting time and runner use. Minutes are per job, each rounded up.

| Run                         | Minutes  | Measured on                                                                     |
| --------------------------- | -------- | ------------------------------------------------------------------------------- |
| Verify, full                | about 85 | mean of the 12 newest passed runs on main, 2026-12-29                           |
| Frontend quality, full      | about 39 | the same                                                                        |
| Verify, reused in the queue | 2        | [50157551184](https://github.com/bolsterdigital/mycel/actions/runs/50157551184) |
| Frontend quality, reused    | 11       | [50157551148](https://github.com/bolsterdigital/mycel/actions/runs/50157551148) |

On commit `26db4541` main repeated 129 minutes ([Verify](https://github.com/bolsterdigital/mycel/actions/runs/50157780653) 94, [Frontend quality](https://github.com/bolsterdigital/mycel/actions/runs/50157780643) 35) that the queue had just passed. With reuse the same push should take about 14: 3 for Verify, `main-caches` included, and 11 for Frontend quality. Main took 158 pushes in the 30 days before the change.

Artifacts stay 7 days for logs and browser evidence, 30 for raw quality reports, 90 for quality summaries and gate evidence, and 1 for the build the quality jobs share.

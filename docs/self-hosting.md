# Self-hosting Dreamkit CMS

Dreamkit CMS goes by its codename, `mycel`, in every command, image, role and file name below.

From an empty server to the first login with [`compose.yml`](../compose.yml): one box, Docker Compose, Postgres on the box and Caddy in front with automatic certificates. Nothing here needs anything outside this repository. CI runs this same stack on an empty runner on every pull request (`scripts/compose-proof.sh`, job `compose`), so what this page describes is tested, apart from the real DNS and the real certificates.

## What you need

- **A Linux server** with Docker Engine and Docker Compose v2, ports 80 and 443 reachable, in a data centre whose jurisdiction you are happy with (ADR 002 asks for the EU). Two vCPUs and 4 GB of memory carry a small installation. A site that keeps the originals of its videos also needs Linux 6.2 or newer (`uname -r`; Debian 13 and Ubuntu 24.04 have it, the standard kernels of Debian 12 and Ubuntu 22.04 are older) with Landlock enabled (`cat /sys/kernel/security/lsm` names it) and, while the worker makes their audio, free disk for the largest original plus 1 GiB ([media.md](reference/media.md#the-audio-of-a-video)).
- **A domain for the sites** (`PLATFORM_DOMAIN`, say `sites.example.org`): every tenant gets `<slug>.sites.example.org`. It needs a wildcard record `*.sites.example.org` (`A`, and `AAAA` if the server has IPv6) pointing at the server.
- **Two more names** pointing at the server: the platform origin, where the admin lives (`PUBLIC_BASE_URL`, say `https://admin.example.org`), and the HTTP API (`API_HOST`, say `api.example.org`).
- **An S3-compatible bucket** for media (any provider; private, no public access), or the `local-s3` profile below for a bucket on the same box.
- **An OIDC issuer** for operator login (any OpenID Connect provider with authorization code and PKCE; a confidential or public client with redirect URI `<PUBLIC_BASE_URL>/admin/callback`). Without one the public sites work and the admin answers 503.
- **Scaleway Transactional Email** credentials and a sending domain with SPF, DKIM and DMARC (docs/reference/mail.md). Confirmation mails go out through it; it is the only delivery adapter so far. Its terms exclude newsletters, so set `MAIL_SENDING_DOMAIN=none` with it: every site then says that it cannot send them yet, and all other mail goes out (docs/reference/mail.md § Sending domain).

## Install

1. Get the files at a release: `git clone https://github.com/bolsterdigital/mycel && cd mycel`, then check out the release you run. Compose reads `compose.yml` and mounts `docker/postgres/init-owner.sh` and `docker/caddy/Caddyfile` from this checkout.
2. `cp .env.example .env` and fill it in. Required on a server: the "Production" section at the bottom (`MYCEL_DB_PASSWORD`, `PG_SUPERUSER_PASSWORD`, `ACME_EMAIL`, `API_HOST`, and `MYCEL_IMAGE` pinned to the release), plus `MYCEL_APP_PASSWORD`, `MYCEL_AUTH_PASSWORD`, `SIGNING_SECRET`, `AUDIT_HASH_KEY`, `CONNECTION_CREDENTIAL_KEY`, `PUBLIC_BASE_URL`, `PLATFORM_DOMAIN`, `MAIL_FROM`, `TEM_SECRET_KEY`, `TEM_PROJECT_ID`, the `BLOB_S3_*` keys and the `OIDC_*` keys. Generate every password and key with `openssl rand -hex 32`: the passwords end up in connection URLs, so they must be URL-safe. Keep `CONNECTION_CREDENTIAL_KEY` stable across restores because it decrypts connector credentials. The database URL lines at the top of `.env.example` are for development; compose builds its own from the passwords. The other settings there are optional and reach the containers when you set them, `PAYMENT_PROVIDER=mollie` for donations among them; the ones that production refuses are not passed on.
3. `docker compose up -d`. Postgres starts and creates the schema owner, `migrate` runs once, then `api`, `web`, `worker` and `caddy` start. `docker compose ps` shows them healthy within a minute.
4. Create the first site and its first operator:

   ```sh
   docker compose run --rm worker mycel setup --tenant demo --name "Demo" --locales nl,en \
     --operator you@example.org --hostname www.example.org
   ```

   It creates tenant `demo` on `demo.<PLATFORM_DOMAIN>`, invites `you@example.org` as administrator, adds `www.example.org` as a custom domain and prints the DNS records that domain needs, then the admin URL. `--hostname` is optional. Running it again with the same arguments changes nothing and says so; it never asks a question, so it can be scripted.

5. Log in at `<PUBLIC_BASE_URL>/admin` with your OIDC account under exactly the invited address. The invitation becomes your membership at that first login.

## What runs, and with which credentials

Each process gets only the database login it needs (ADR 011 rule 1):

| Service    | What it does                                                                                                 | Database login                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `postgres` | Postgres 16; on the first start creates the schema owner `mycel`, an ordinary role without superuser rights. | its own superuser, used by nothing after the first start                                         |
| `migrate`  | Applies the forward-only migrations, sets the passwords of the two runtime logins, exits.                    | the owner                                                                                        |
| `api`      | The HTTP API and `/openapi.json` on `API_HOST`.                                                              | `mycel_app` (tenant data under Row Level Security) and `mycel_authenticator` (keys and sessions) |
| `web`      | The public sites, the admin and the certificate check Caddy asks.                                            | the same two                                                                                     |
| `worker`   | Delivers outbox events, sends mail, runs scheduled jobs; also where `mycel` and `mcp` run.                   | the owner, plus the two                                                                          |
| `caddy`    | TLS and routing (`docker/caddy/Caddyfile`).                                                                  | none                                                                                             |

Neither `api` nor `web` has the owner's `DATABASE_URL`; a flaw in either cannot bypass tenant isolation through it. Caddy answers 404 from outside for `/internal/*`, `/readyz` and `/metrics` on every site, and for `/readyz`, `/metrics` and `/platform/*` on the API host; those are for the compose network only. There `api` listens on port 3000, `web` on 3001 and `worker` on 3002; `compose.yml` says why they differ.

## Certificates and custom domains

Caddy gets a certificate the first time a name is requested, after asking `web` whether the name belongs to this installation: the platform origin, a platform hostname or a verified custom domain. A name nobody added never gets one. A custom domain is added with `mycel setup --hostname` or in the admin under the site's domains, and is verified through a TXT record; how that works, what an apex domain needs and how a domain is withdrawn: [`docs/reference/hostnames.md`](reference/hostnames.md). The API host gets an ordinary certificate at start.

Set `SECURITY_CONTACT` in `.env` to a `mailto:`, `https:` or `tel:` address you read: it becomes `/.well-known/security.txt` on every host, and without it that address is a 404. `docs/reference/hostnames.md` has the table per host.

The Caddyfile here keeps no access log. If you add one, or put another proxy or load balancer in front, leave the query string and the `Referer` header out of it: a query can hold a token, and Dreamkit CMS promises visitors that where they came from is not kept ([`docs/reference/analytics.md`](reference/analytics.md#arrivals)).

## A CDN or another proxy in front

Forms count posts per visitor address: 100 in ten minutes, and 10 an hour for a browser that sends no proof of work ([forms.md](reference/forms.md#constants)). As installed, Caddy faces the internet, takes the address of the connection and replaces any `X-Forwarded-For` a visitor sends. Put a CDN, a load balancer or another proxy in front and every connection comes from there: all visitors share a few addresses, and a busy form answers "too many attempts" to people who did nothing wrong.

Tell Caddy which addresses belong to that proxy, and have it pass on the one visitor address it worked out. In `docker/caddy/Caddyfile`, inside the global block at the top:

```
	servers {
		trusted_proxies static 192.0.2.0/24 2001:db8::/32
		trusted_proxies_strict
	}
```

and in the `https://` block, in place of `reverse_proxy {$WEB_ADDRESS}`:

```
	reverse_proxy {$WEB_ADDRESS} {
		header_up X-Forwarded-For {client_ip}
	}
```

Then `docker compose up -d --force-recreate caddy`.

- **List only the ranges your provider publishes for its proxies**, and keep them up to date. Whoever connects from a listed address decides which visitor address, hostname and scheme Dreamkit CMS sees; never list a range visitors can come from.
- **Keep `trusted_proxies_strict`.** A CDN usually appends the address it saw to what the visitor sent. Strict reads that list from the right; without it a visitor can invent an address per post and escape the limit.
- **Keep the `header_up` line.** With trusted proxies alone, Caddy passes on the whole list with the proxy last, and Dreamkit CMS reads the last address: again everybody shares one.
- **The proxy in front must pass on the visitor's hostname**, in `Host` and in `X-Forwarded-Host` if it sends that: the hostname decides which site is served.
- **Check it** from two networks, a phone off Wi-Fi for one: exceed the hourly limit without JavaScript on the first, and the second can still post.

## Storage

Media go to the bucket in `BLOB_S3_*`; the database holds only their metadata. For a single box without a provider, the `local-s3` profile runs an S3-compatible store (RustFS) next to the rest:

```sh
# .env: BLOB_S3_ENDPOINT=http://s3:9000, BLOB_S3_FORCE_PATH_STYLE=1, BLOB_S3_BUCKET=mycel,
#       BLOB_S3_ACCESS_KEY_ID and BLOB_S3_SECRET_ACCESS_KEY of your choice
docker compose --profile local-s3 up -d
docker compose run --rm worker mycel blob init   # creates the bucket once
```

The bucket then lives on the same disk as the database: a lost disk loses both, and a backup has to take both (§ Backups). An external bucket at a provider is the advice for anything that matters.

## The command line

`docker compose run --rm worker mycel <command>`; `mycel` without arguments prints the list. Besides `setup` and `blob init` it creates tenants, fills a new one with [a campaign to start from](reference/starter.md), sets their entitlements and status, removes a suspended site, and lists and recovers stuck work: [`docs/reference/platform-api.md`](reference/platform-api.md) § The CLI. `mycel version` prints the version of the image.

**Moving a WordPress site in.** `mycel wordpress plan --file <export.xml>` reads an export from Tools → Export, All content (or `wp export` without `--post_type`: the people grids of a Dreamkit site name their categories by term id, and only a full export carries those terms) and prints what would come over: pages, articles, files, authors, Wings people and organisations with their categories as person groups, sections, and every block, shortcode or image without alt text that does not. `mycel wordpress import --tenant <slug> --file <export.xml>` then fills an empty site through the same use cases an editor uses, with slugs, languages (Polylang) and publication dates kept. Files come from `--media-dir` (a copy of `wp-content/uploads`) or are downloaded over https from the export's own site. A site that already has content is refused unless `--into-existing`; the old ids and the new ones are written to `<export.xml>.mycel-ids.json`.

If WordPress uses a static page as its posts page, pass `--posts-page <wp-id> --posts-per-page <count>` to both plan and import. Get the page ID from the Reading setting (`wp option get page_for_posts`) and the effective page size from the posts page on the source site. Themes can override the Reading setting for page size. WXR omits these settings. The designated page and its exported translations get a paginated overview of published articles, newest first, in place of the stored page body that WordPress ignored. The supported page sizes are 1 to 24.

For Dreamkit campaign colours, pass `--brand-tokens <wings-tokens.json>` to either command. Use the site's deployed token export or generate it from its brand file with Dreamkit's token builder. The import uses the resolved `css_vars` for the form surface and text, progress surface and text, and progress fill. These values apply to the light palette. The dark palette and the rest of the destination theme retain their existing settings. Missing, unresolved or low-contrast roles are reported and keep the destination colours, including the defaults of Dreamkit CMS when no role is configured. A plan reports source candidates. Contrast against the destination theme is checked during import.

## MCP

The image's `mcp` entrypoint is the MCP server over stdio, acting with one API key of one site. Create a key in the admin (`/admin/<slug>`, API keys), set it as `MYCEL_API_KEY` in `.env`, and let your MCP client start:

```sh
docker compose run --rm -T worker mcp
```

Stdio is the transport this release ships; the agent sees exactly the tools and capabilities of that key. Remote MCP over HTTP with its own authorization is planned.

## Upgrading

Pin `MYCEL_IMAGE` to the new release, check out the same release of this repository, then `docker compose pull && docker compose up -d`. `migrate` runs before the other services start; migrations only move forward. If you changed `docker/caddy/Caddyfile`, write `{$WEB_ADDRESS}` where it says `web:3000`: since the release after 0.1.0 `web` listens on another port. Which versions may be skipped and what a rollback can and cannot do: [upgrading.md](upgrading.md).

The site search finds a page from its publication onwards. After the upgrade that brings it (migration 0055), pages published before it are found only after their next save, unless you index them once: `docker compose run --rm worker mycel search rebuild` (every site, or `--tenant <slug>` for one). Running it again is harmless.

## Busy days

As installed, one worker sends three or four mails a second, which is enough for thousands of signatures a day. Before a campaign that asks for more, set `MAIL_WORKERS=4` in `.env` and restart the worker, and set `MAIL_MONTHLY_QUOTA` to what your account at the mail provider may send. The worker then reports in its log, and in the tracker of `ERROR_REPORTING_DSN`, when mail waits longer than five minutes, a site nears a limit or the quota comes near. What bounds an installation, and a load test that sends no mail: [`reference/capacity.md`](reference/capacity.md).

## Backups

The `backup` service takes the database and the media files into one encrypted [restic](https://restic.net) snapshot, applies the retention policy and exits ([`docker/backup/backup.sh`](../docker/backup/backup.sh)). Run as `backup erasures`, it takes only the registers of what was erased (supporters, persons, operators) and of removed sites, in seconds, so that an erasure is in a backup within 15 minutes rather than a day. It has no schedule of its own: the host runs both, so a failed run is a failed cron job or timer that you see, not a container that quietly restarts.

**What it needs.** In `.env` (section "Backups" of `.env.example`):

- `MYCEL_BACKUP_PASSWORD`: the password of `mycel_backup`, a read-only login with `BYPASSRLS` that Postgres creates on its first start ([`docker/postgres/init-backup-role.sh`](../docker/postgres/init-backup-role.sh)). The dump needs it because under forced Row Level Security no other role sees every row, the schema owner included; it can read everything and write one thing: which erasure registrations a snapshot holds (`erasure_backups`, see below). A box installed before this release has no such login yet: set the password, run `docker compose up -d postgres`, then `docker compose exec postgres sh /docker-entrypoint-initdb.d/20-backup-role.sh` once.
- `RESTIC_REPOSITORY` and `RESTIC_PASSWORD`: any restic repository off this server, for instance `sftp:user@backup.example.org:/mycel` (a storage box over SSH) or `s3:https://s3.example.org/bucket/mycel` (then restic's own `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` too). The password encrypts every snapshot: keep a copy somewhere other than this server, because without it no backup can be read. For sftp, mount the SSH key and a `known_hosts` into the service with a `compose.override.yml` (`volumes: ['./backup-ssh:/root/.ssh:ro']` under `services.backup` and `services.restore`).

**One run** (the first one also creates the repository):

```sh
docker compose --profile backup run --rm backup
```

It prints what it took at each step: tables in the dump, roles, media files, then restic's summary. The media files come from the bucket in `BLOB_S3_*` (rclone, only what changed since the last run; the copy is kept in the volume `backup-staging`).

**Schedule it** once a day, for instance at 03:15. With cron (`crontab -e` as a user in the `docker` group, in the directory of `compose.yml`):

```sh
15 3 * * * cd /srv/mycel && docker compose --profile backup run --rm -T backup >>/var/log/mycel-backup.log 2>&1
```

Or with a systemd timer, which also records failures in the journal (`systemctl list-timers`, `journalctl -u mycel-backup`):

```ini
# /etc/systemd/system/mycel-backup.service
[Unit]
Description=Dreamkit CMS backup
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=/srv/mycel
ExecStart=/usr/bin/docker compose --profile backup run --rm -T backup

# /etc/systemd/system/mycel-backup.timer
[Unit]
Description=Daily Dreamkit CMS backup

[Timer]
OnCalendar=*-*-* 03:15:00
RandomizedDelaySec=15m
Persistent=true

[Install]
WantedBy=timers.target
```

Then `systemctl enable --now mycel-backup.timer`.

**Schedule the erasure register** every 15 minutes as well. Without it, a supporter erased after last night's snapshot comes back when you restore that snapshot after losing the server, and nothing remembers the erasure. The run copies the register (a hash per address, never the address) into a small snapshot of its own and then records, per registration, that a backup holds it; until then the registration counts as not yet secured (`mycel erasures status`, and a warning on the site's status page after an hour). The full run records the same for what its dump holds. The register of removed sites ([`reference/platform-api.md`](reference/platform-api.md#removing-a-site)) travels in the same snapshot, for the same reason. With cron:

```sh
*/15 * * * * cd /srv/mycel && docker compose --profile backup run --rm -T backup erasures >>/var/log/mycel-backup-erasures.log 2>&1
```

Or with systemd, next to the daily pair:

```ini
# /etc/systemd/system/mycel-backup-erasures.service
[Unit]
Description=Dreamkit CMS backup of the erasure register
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=/srv/mycel
ExecStart=/usr/bin/docker compose --profile backup run --rm -T backup erasures

# /etc/systemd/system/mycel-backup-erasures.timer
[Unit]
Description=Dreamkit CMS backup of the erasure register, every 15 minutes

[Timer]
OnCalendar=*:0/15
Persistent=true

[Install]
WantedBy=timers.target
```

Then `systemctl enable --now mycel-backup-erasures.timer`. The two runs may overlap: each waits up to ten minutes for the other's retention step to release the repository.

**What that gives you:**

|                                                        | With the defaults                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Interval, and so the RPO                               | data: once a day, at most a day of changes is lost; erasure register: every 15 minutes                             |
| Retention (`BACKUP_KEEP_DAILY`, `_WEEKLY`, `_MONTHLY`) | 14 daily, 8 weekly and 6 monthly snapshots                                                                         |
| Register retention (`ERASURES_KEEP_LAST`, `_DAILY`)    | the last 48 and one per day for 14 days; the newest holds every registration                                       |
| Expiry window                                          | about six months: nothing older than that can be restored                                                          |
| Integrity check (`BACKUP_CHECK_WEEKDAY`)               | on Sundays restic reads back a random 5% of the data                                                               |
| Time limit (`BACKUP_MAX_SECONDS`)                      | 12 hours; a longer run fails without writing a snapshot                                                            |
| RTO                                                    | what the restore drill measures (§ Restore); minutes for a small installation, growing with the dump and the media |

The expiry window matters for erasure (ADR 019 rule 8): a supporter erased today is still in the snapshots of the last six months, and a restore from one of them brings the data back. Dreamkit CMS keeps a register of erasures (who, when, a hash of the address, never the address) so that a restore applies them again: step 4 of [Restore](#restore) below. The register's own snapshots make that hold for erasures since the last full snapshot too, as long as the 15-minute run works; an erasure counts as completed only once a backup holds it.

**A snapshot is complete or not written.** The dump is taken first and the media files are copied after it, so a file deleted in between could be missing. Two things prevent that. A deleted media file stays in storage for 24 hours before it is removed (not served, not counted against the storage limit), so a backup that started before the delete still finds it. And before writing the snapshot the run checks that every media item that was live at its start has all its files, each by its name (an unrelated file in the same folder does not stand in for a missing one), and that it finished within `BACKUP_MAX_SECONDS`; if not, it fails with the ids and missing file names of the incomplete items and writes nothing. The previous snapshot stays the newest, and the next run starts over. Uploads during a run are harmless: their files come along without a row, and the orphan sweep removes them a day after a restore.

**Export archives stay out.** The archives site administrators ask for in the admin (§ Export) live under `exports/` in the store and are left out of every snapshot: they are copies of what the snapshot already holds, with a lifetime of their own (`EXPORT_RETENTION_DAYS`) and their own deletion after an erasure, which a snapshot would outlast. After a restore their rows come back without the files; the worker marks them expired within a day and the administrator asks for a new one.

**Check every day** that a new snapshot exists; a backup that silently stopped is the usual way to have none:

```sh
docker compose --profile backup run --rm -T backup restic snapshots --host mycel --latest 3
```

The newest line should be from last night. A monitoring check can run the same command and alert when the newest snapshot is older than 26 hours. For the register, `docker compose run --rm -T worker mycel erasures status` prints per site how many registrations no backup holds yet and since when, and exits with 1 when one has waited longer than an hour.

## Restore

A restore puts a snapshot back on a box with an empty database ([`docker/backup/restore.sh`](../docker/backup/restore.sh)). It runs as the schema owner, an ordinary role: it first creates the database roles the snapshot names, then loads the dump in one transaction (any error rolls it back) and copies the media files into the bucket. It refuses a database that already has tables. CI rehearses exactly this every month on an empty runner and on every change to the backup ([`restore-drill.yml`](../.github/workflows/restore-drill.yml), [`scripts/drill/drill-run.sh`](../scripts/drill/drill-run.sh)): it compares every table and every media file before and after, restores an older snapshot and proves that erasures registered after it are applied again, also one that only the 15-minute register backup held (the addresses in no table, the event counts unchanged), proves that a site removed since is gone again and one whose removal was revoked stays, runs the tenant-isolation and hostname conformance suites against the restored database and waits for a ready worker; the job summary shows the measured RTO. It starts by building the backup image on its own: the image pins Alpine by digest and restic, rclone and the Postgres client by a floor, and the drill prints the versions that release actually ships and names a tool above its floor as pin drift, apart from a build that fails for another reason.

On a new server, with this repository at the same release and the same `.env` (the restic and database passwords above all):

1. Start only the database, and the local bucket if you use one: `docker compose up -d postgres` (plus `docker compose --profile local-s3 up -d s3`). Postgres creates the owner and `mycel_backup` on its empty volume.
2. Restore the latest snapshot, or a given one (`restic snapshots` lists their ids):

   ```sh
   docker compose --profile restore run --rm restore            # or: ... restore <snapshot-id>
   ```

3. Migrate, without starting the sites yet: `docker compose run --rm migrate`. It brings a snapshot from an older release up to this one and turns the two runtime roles into logins again.
4. Apply the erasures and the removed sites, always and before the sites open again, so that everybody erased and every site removed since the restored snapshot was taken goes again:

   ```sh
   docker compose --profile restore run --rm restore erasures latest
   docker compose run --rm worker mycel erasures apply
   docker compose run --rm worker mycel tenants removals apply
   ```

   The first loads into the restored database the erasure register of the newest erasures snapshot (at most 15 minutes old) and of the newest full snapshot, and prints per source how many registrations were new ([`docker/backup/restore-erasures.sh`](../docker/backup/restore-erasures.sh)); the second erases every registered operator account the restored database holds again (ADR 035 rule 2; the operator register travels in the same snapshots) and makes every registered supporter anonymous again in every table, and prints how many operators and rows it changed. A second run changes nothing. If restic cannot list or read the snapshots of either source, the first command stops with an error and loads nothing: do not open the sites, fix access to the repository and run it again. Only an empty list counts as "no erasures snapshot yet". Full snapshots also retain `supporter_lifecycles` (migration 0046, ADR 032). The register-only snapshot keeps its existing five-column format and never creates readmission evidence. Apply preserves proven explicit readmission strictly after the latest registration, erases restored old submissions even without their projection, and lets a newer second request invalidate that readmission too. An old archive without lifecycle evidence is not treated as a new signup. Keep every front and worker stopped until all three commands succeed. The database backup conformance suite rehearses this overlay and repeated apply; the full restic drill remains the proof of snapshot transport. The contract is in [`reference/export.md`](reference/export.md#erasure-register).

   The third removes every site in the register of removed sites that the snapshot brought back, rows and files, and prints one line per site ([`reference/platform-api.md`](reference/platform-api.md#removing-a-site)). The first command loaded that register too; per site its newest state wins, so a site whose removal was revoked stays. Two cases ask something of you. Restoring to get a removed site back: run `docker compose run --rm worker mycel tenants removals revoke <slug>` between the first command and the third. And a site printed as `active again` was registered but, as far as the register knows, not removed yet, while the snapshot has it switched on: suspend it (`mycel status set <slug> suspended`) and run the third command again, or revoke the removal.

5. Start the stack: `docker compose up -d`. Check: `docker compose ps` shows every service healthy, and the sites answer.

To restore onto the same server after losing the data, stop everything first (`docker compose down`), remove the database volume (`docker volume rm <project>_postgres`; this deletes the current data for good, so only when it is lost anyway), and continue at step 1.

## Export

One site (a tenant) exports to a directory or a `.tar` with its data, its media files and a manifest, and imports into another installation, or into this one after it was lost there. The format, what travels and what does not, is in [`reference/export.md`](reference/export.md).

```sh
docker compose run --rm -v "$PWD/exports:/exports" worker mycel export <slug> --out /exports/<slug>.tar
docker compose run --rm -v "$PWD/exports:/exports" worker mycel import /exports/<slug>.tar [--slug <new slug>]
```

The image runs as user `node` (uid 1000), so the directory must be writable for it: `mkdir -p exports && sudo chown 1000 exports`. Export works for a suspended site too (ADR 015 rule 7).

**Without you.** A site administrator can ask for the same archive in the admin (Export, `/admin/<site>/export`) and download it there, also while the site is suspended: leaving never depends on the host. The worker builds it and keeps it in the store under `exports/` for `EXPORT_RETENTION_DAYS` days (7 by default, at most 90; `.env.example`), then deletes it; it also deletes an archive as soon as an erasure (by the worker or `mycel erasures apply`) reaches someone who may be in it. Only a member with `tenant:admin` can download, with a link from the export page that works for five minutes, and every download is in the site's audit log. Archives do not count towards the site's storage limit; plan room for one archive per site in the store, which is about the size of the site's media plus its data. Details: [`reference/export.md`](reference/export.md#self-service-export). Import refuses an export from a newer database schema than this installation's (upgrade first), a slug or site id that exists here, and an archive whose files do not match its manifest; a failed import leaves nothing behind. The members come back as pending invitations (they log in again here) and custom domains as unverified until their DNS answers here.

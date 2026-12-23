# Media

The media library of a site (PRs #15 and #16): one register of uploaded files per tenant, the files behind a storage port, and variants served by the site itself. This page is the contract for the `image` block (PR #25), og-images, reader access and a later delivery adapter (a CDN or an image service). The reasoning is in ADR 004 (rules 4 and 6), 008, 011, 015, 018 (rules 7 and 8) and 019 (rules 6 and 8).

## In short

**Media** (PRs #15 and #16, `docs/reference/media.md`) is a register per tenant (`media`, `media_usages`, migration 0012) with the bytes behind three ports: `BlobStore` (storage: `@mycel/blob`, a directory or a private S3-compatible bucket), `ImageProcessor` (processing: `@mycel/media-sharp`, which probes the header, applies the EXIF orientation and writes no metadata) and `MediaDelivery` (where a variant is served: `appDelivery` in core, `/media/<id>/<file>` on the site itself). Content refers to a media id, never to a URL. `media.upload` opens an image once, at most 4096 px on its longest side, and renders the original and every variant from it before it takes the tenant's media lock, then counts `media.storage_max_bytes` and writes files and row under it; `media.delete` refuses while `media_usages` has rows and moves the asset to the trash; the daily `media.orphans` platform job sweeps each tenant in its own units of work as `mycel_app`. The site serves a public variant with `immutable` caching and a restricted one only with a signed path; the original has no public route. The media admin downloads it through a session-authorized route with a ten-minute signed path (`docs/reference/media.md`).

## The model in one paragraph

Content refers to a **media id**, never to a URL. Mycel owns the record (id, checksum, sizes, editorial fields, usages, state) in the `media` table; the bytes live in a `BlobStore` under keys derived from the id. Three ports keep three concerns apart: `BlobStore` (storage), `ImageProcessor` (processing) and `MediaDelivery` (where a variant is served). Swapping a directory for a bucket, sharp for another library, or the site's own route for a CDN changes no content.

## Image makers

An optional `credit.photographerPersonId` links an asset or an image-use override to the tenant's people register. The stored `photographer` text remains an independent fallback. Rendering reads the current person name and uses the shared profile-availability decision for a link; an unavailable profile still supplies the credit name. Only name and an available profile slug enter that projection, never internal email or other contact fields. A missing person uses the credit's own free text. Names are not copied into stored assets or historical revisions.

The media form and block override use the shared searchable native choices component, with a separate free-text fallback. Stored ids stay separate from visible names, including duplicate names. Old credits remain valid without the new field. Both credits travel unchanged in the existing JSON columns during tenant export/import; no table or migration is added.

## Use cases

| Use case       | Kind    | Capability    | Notes                                                                                                                                                                                                                                                                                                                        |
| -------------- | ------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media.upload` | command | `media:write` | base64 JSON, at most 25 MB decoded; consumes `media.storage_max_bytes` (original plus every variant)                                                                                                                                                                                                                         |
| `media.get`    | query   | `media:read`  | also the MCP resource `mycel://media/{id}`                                                                                                                                                                                                                                                                                   |
| `media.list`   | query   | `media:read`  | newest first unless `sort` (`created`, `name`, `size`) and `direction` say otherwise; `{ kind?, q?, unused?, missingAlt?, sort?, direction?, cursor?, offset?, limit ≤ 100 }` (`q`: filename or caption contains, case-insensitive; `unused`, `missingAlt`: below), `nextCursor`, `total`; also `GET /v1/media.list?limit=…` |
| `media.update` | command | `media:write` | caption, credit, source, licence, focal point, access; the file never changes (upload again for a new file, a new id)                                                                                                                                                                                                        |
| `media.delete` | command | `media:write` | `conflict` while usages exist (the count only, never where); otherwise soft-deletes; restorable for 30 days                                                                                                                                                                                                                  |

Accepted: `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/gif`, `application/pdf`, `audio/mpeg`. **SVG is refused** (`media.type.svg`): scripts in an SVG run on the site; a logo or wordmark comes through the theme (ADR 013), not through the library. The content type is checked against the bytes (`media.type.mismatch`, `media.type.unreadable`), and an image larger than **50 megapixels** is refused from its header before anything is decoded (`media.pixels.too-many`); for an animated GIF every frame counts, because the whole animation is decoded at once (500x500 pixels at 200 frames is the limit). Over HTTP a body larger than the base64 of 25 MB plus 1 MB is `413 urn:mycel:problem:payload_too_large`.

**Stored size.** An image is stored at most **4096 pixels on its longest side** (`MAX_STORED_EDGE`): a larger upload is scaled down before anything is kept, over every route in (the admin, HTTP, MCP and the WordPress import all call `media.upload`). The library serves sites, whose largest variant is 1920 wide; it is not an archive of full-resolution originals. A site that needs those keeps them in an external image archive (DAM), and an image that comes from one is held to the same edge. The image is also decoded only once per upload: the original and every variant are rendered from those pixels, not from the uploaded file again. Measured on `7e05b76b` with a 50 MP progressive JPEG (11.6 MB): decoding it once per variant peaked at 1.6 GB and was killed in a container of 1 GB; opened once it peaks at 0.5 GB and uploads inside a running web container limited to 640 MB. The two refusals above still hold: an upload over 25 MB or 50 megapixels is refused, not scaled down.

**Scaled in the browser.** The admin scales a JPEG, PNG, WebP or AVIF over the edge down before it sends it (`apps/web/static/_admin/shrink-image.js`), so the server decodes 4096 pixels instead of the whole photo. Every upload in the admin goes through it: the shared `send` of the media picker, the library's drop and the edit screen's drop and paste, and the native file field (`FileDrop`), whose chosen file is replaced before the form posts. The script reads the size from the file's header first; a photo within the limit is sent byte for byte, never decoded. A scaled photo has its orientation in the pixels and its colours converted to sRGB, as the server does; EXIF, XMP and IPTC go, as they go on the server. A browser that cannot write the format (AVIF everywhere, WebP in some) writes WebP or PNG and the name says so. A photo over the edge that the browser cannot open or scale is refused with the limit and the advice to make it smaller first (`admin.media.error.browserScale`), without a request. Because the browser sends the smaller copy, a photo over 25 MB or 50 megapixels uploads with JavaScript; without it the server's refusals above apply. The limit and the words come from the admin shell (`data-image-limit`, `data-image-refusal`), so no script holds the number.

The upload is synchronous: probe, open the image, render the original and every variant, then take the tenant's media lock, count the storage, write the files and the row. Rendering happens before the lock, so the lock covers only the count and the writes. If a write fails, the files already written are removed (best effort); whatever a crash leaves is swept by `media.orphans`.

## What is stored

Keys: `tenants/<tenant id>/media/<media id>/<file>`.

| Kind                  | Files                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JPEG, PNG, WebP, AVIF | `original.<ext>` (private: the upload re-encoded at its own size up to 4096 px on the longest side, orientation applied, **no metadata**), `w<width>.avif` and `w<width>.webp` for 320, 480, 640, 800, 960, 1080, 1280, 1600 and 1920 up to the image's width, plus its own width when that is below 1920 and not one of them, and `thumb.webp` (160 wide) |
| GIF                   | `file.gif` (all frames, no metadata, at most 4096 px on the longest side; delivered as stored) and `thumb.webp` (first frame)                                                                                                                                                                                                                              |
| MP3                   | `file.mp3` (delivered as stored)                                                                                                                                                                                                                                                                                                                           |
| PDF                   | `file.pdf` (delivered as stored)                                                                                                                                                                                                                                                                                                                           |

Never upscaled. A 4000 px photo stops at `w1920`: its stored resolution stays private. `checksum` (sha256 hex) and `sizeBytes` describe the stored original (or `file`), `totalBytes` everything, which is what the cap counts. The own metadata of a PDF (author, producer) or an MP3 (ID3 tags) is not rewritten: only images pass through the processor, and a public file keeps what it came with.

The unmodified upload of an image is never kept. A photo with the GPS position of a source must not survive even in a leaked backup; whoever needs the pristine file keeps it outside Mycel.

## Editorial fields

`caption` (localised, may be empty), `credit` (`{ work: { title, maker } | null, photographer: string | null, kind?: 'photo' | 'illustration' | 'other' }`: the work and its maker, and the maker of the image, are two credits; `kind` says what kind of image that maker made and decides the icon and word on the site, and a credit without it is a photo, so no stored credit needed rewriting), `source`, `licence` (`{ code, text? }` or null: `code` from a closed list, `cc-by`, `cc-by-sa`, `cc-by-nc`, `cc-by-nd` (4.0), `cc0` (1.0), `all-rights-reserved`, `own-work`, `permission` and `other`, and only `other` carries its own name in `text`; the site shows it at the end of the credit line, a Creative Commons licence linked to its deed with `rel="license"`). The work credit is shown in the admin only when the site turns on `workCredits` in its images settings (`site.image.update`) or the asset already has one, `focal` (`{ x, y }` in 0..1, default the centre), `access` (`public` or `restricted`). **Alt text and "decorative" are not on the asset**: they belong to the use of an image, in the block. So the filters of `media.list` look at uses: `unused` is no row in `media_usages`, old revisions and site settings included, which is exactly when `media.delete` goes ahead; `missingAlt` is an image that a latest revision uses without text in one of its document's locales, not decorative. A hero without `heroAlt` is decorative, and a featured or share image has no alt to miss. Publishing already refuses a locale without its alt, so `missingAlt` finds drafts and unfinished translations (`core/media/listing.ts`).

## Delivery

`MediaDelivery.variantPath(id, file)` gives `/media/<id>/<file>`, a path on the site itself (`appDelivery`). The route `apps/web/src/routes/(public)/[tenant]/media/[id]/[variant]/+server.ts` serves it on every hostname of the tenant and, in development, under the path form `/<slug>/media/<id>/<file>` (a renderer builds the link with `sitePath(site, variant.path)`).

| Request                                                                          | Answer                                                                                                                                                                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| public variant                                                                   | `200`, `Cache-Control: public, max-age=31536000, immutable`, `ETag: "<checksum>:<file>"`, `X-Content-Type-Options: nosniff`; `304` on a matching `If-None-Match`                           |
| PDF                                                                              | as above, plus `Content-Disposition: inline; filename="<name>"` (and `filename*` for non-ASCII names)                                                                                      |
| MP3                                                                              | as above, plus `Accept-Ranges: bytes`; one range gets `206`, a range outside the file `416`, several ranges the whole file; no `Content-Disposition`, so the stored filename stays private |
| restricted variant without a valid signature                                     | `403`, `Cache-Control: private, no-store`                                                                                                                                                  |
| restricted variant with a reader's `?exp=&for=&sig=` for this tenant             | `200`, `Cache-Control: private, no-store`                                                                                                                                                  |
| `original.*`, an unknown file, an unknown id, another site's id, a deleted asset | `404` (also with a signature)                                                                                                                                                              |

A public PDF keeps its stored upload filename in `Content-Disposition`, including the UTF-8 `filename*` parameter when needed. A download block's editorial label changes the visible link text, not this filename. The library explains this before upload and on PDF details in both admin languages: choose a filename suitable for public use before uploading. Mycel does not rename the file or introduce a separate download route.

A variant never changes (a new file is a new id), which is why a public variant may be cached for a year. The same header means that making a public asset `restricted` later does not recall the copies browsers and shared caches already hold: an asset that must never have been public is uploaded as `restricted` from the start. The row is read as an anonymous visitor of the site with `media:read`, so RLS picks the tenant from the hostname, never from the URL.

**Signed paths** (ADR 018 rule 7): `signedVariantPath(signer, id, file, expiresAt, scope?)` adds `exp` (unix seconds), with a scope `for`, and `sig`, a token of the core `Signer` over `media:<id>:<file>:<exp>` plus `:<scope>` when there is one; `verifyMediaSignature` checks it with the scope the path carries. A signature opens one file of one asset until it expires; the media id is globally unique and is read under the visited site's tenant, so it opens nothing elsewhere. The site route accepts only a reader's path: its scope is `readerMediaScope(tenant, item, locale)` and must start with the visited site's tenant id. `content.published.get` hands those out to a reader with access, as `readerMedia`, for at most ten minutes and never past the session or the grants ([content-model.md](content-model.md#reader-access-the-two-projections)). The admin's "download original" is an unscoped path on an admin route, because the public route never serves an original (see below).

## The admin

`/admin/<tenant>/media` (PR #16) uploads, lists, edits and deletes through the same use cases, with native form posts and no JavaScript. The upload is a multipart form; the action turns the file into base64 and calls `media.upload`, so there is one contract for the admin, HTTP and MCP. The web process accepts bodies up to 26M for that form only (`BODY_SIZE_LIMIT`, set in `docker/entrypoint.sh`); `hooks.server.ts` counts actual bytes and answers `413` above 512K for every other request, including chunked bodies and the media update/delete actions. The 26M exception applies only to multipart POSTs selecting the upload action. Storage statistics are shown only to tenant administrators; media editors need only their media capabilities to use the library.

The upload form takes several files at once and reports per file; `?q=` searches the library. Wherever an editor chooses an image (an image block, the hero image, the article writer's image card), the shared `MediaPicker` shows a grid of thumbnails as radio buttons in a native `<dialog>`, which works without JavaScript. `static/_admin/media-picker.js` adds search through `GET /admin/<tenant>/media/choices?q=&cursor=` and uploading with progress through `POST /admin/<tenant>/media/upload` (multipart, one file, JSON back); both run the same use cases as the operator. That upload route has the same 26M ceiling as the upload action.

The same route takes files dropped or pasted on the edit screen (`static/_admin/block-drop.js`; every upload script shares `static/_admin/upload-file.js`). On a page each file is uploaded with its progress, then the screen's `insert` action brings back one pending block at the place of the drop: an image block for one image, a gallery for several (up to its 24), with the pictures chosen and the alt text in focus. The action saves what was typed first, as every action of the screen does. An image form left without a description makes the image decorative; a gallery row left without one is stored with its alt missing (ADR 020 rule 3, 2026-11-22), which the publication panel names as a warning without refusing to publish. A file that is not an image stays in the library and is named in the panel. In an article the writer places a card per image itself, between paragraphs (it splits a text block only while the item has one locale). Without JavaScript the block chooser and the picker remain the route.

One image file dropped on an image that is already there replaces it (`static/_admin/drop-replace.js`): on an image block's card, in a page or in the article writer, and on any image picker of the screen (the header image, a gallery row, the featured and share image, the picker of a block still being added); a paste with the focus on a picker does the same. The file goes through the same route with its progress under that picker, then becomes the picker's choice as an upload in its dialog would, so it is stored with the next Save. The alt text of the locale on screen is emptied and takes the focus, and "Undo" brings back the previous choice and what its fields said. At the save, a block image whose `mediaId` changed keeps no stored alt text in a locale the form does not carry (`block-form.ts`), as the header image already did (`content-admin.ts`): it described the old picture. Several files on an image are inserted as anywhere else.

The admin runs on the platform origin, so it serves its own files instead of the site's `/media/...` route:

| Route                                           | Requires                                                    | Answer                                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `/admin/<tenant>/media/<id>/thumb`              | an operator of the tenant with `media:read`                 | `thumb.webp`, `private, max-age=300`                                                   |
| `/admin/<tenant>/media/<id>/original?exp=&sig=` | the same, plus a signature made by the page for ten minutes | `original.<ext>` (or `file.<ext>` for a PDF or GIF), `attachment`, `private, no-store` |

Without a session or membership both are `403`; another site's id is `404` (RLS reads the row under the operator's principal). The signature uses the same `signedVariantPath` over the file name, so a copied download link stops working after ten minutes.

## Usages and deleting

`media_usages` (`tenant_id`, `media_id`, `ref`, `block_id`) records references. `ref` is opaque to the media module: `item:<id>:rev:<id>` for a revision's block tree and its hero, featured and share image (block ids `doc:hero`, `doc:featured`, `doc:seo`), `pattern:<id>` for a pattern, `section:<id>` for a section cover (block id `cover`), `site:images` for the site's default image (block id `default-image`), `og:<...>` was reserved for a cached og-image; generated share cards record no usage, since they reference no asset by id beyond what the revision's `doc:seo`, `doc:featured` and `doc:hero` and `site:images` already record (content-model.md § Share images). The writer replaces all rows of one ref in its own transaction:

```ts
await ctx.media.replaceUsages(`item:${itemId}:rev:${revisionId}`, [
  { mediaId, blockId }, // one per image block and per hero image
]);
```

The repository skips an unknown or deleted media id and returns how many rows it wrote; the content module checks the reference first and refuses a save whose count falls short, so a usage is never silently missing (`docs/reference/content-model.md` § Media references). Usages of older revisions stay: deleting is refused while any revision or pattern uses the asset. `media.get` shows `usageCount`; `media.delete` takes the tenant's media lock, then refuses with `conflict` (issue `media.in-use`) while it is above zero (ADR 004 rule 6). Content saves take the same lock before they read media, so a save and a delete of one asset never both succeed.

A delete sets `deleted_at`: the asset disappears from every read and from the storage count at once, and the trash can restore it for 30 days (`MEDIA_TRASH_RETENTION_MS` in `model.ts`). That window is also the floor a backup or export needs: one that started before the delete still finds the files of a row its database snapshot holds, and both fail rather than run longer than half of `MEDIA_PURGE_DELAY_MS` ([`../self-hosting.md`](../self-hosting.md#backups), [`export.md`](export.md#what-travels-in-this-order)). The daily platform job `media.orphans` takes the tenant list from the platform role and sweeps each tenant as `mycel_app` in two units of work. The first removes the rows of expired trash under the media lock, so a restore serialises with it. The second, with the lock released, deletes their files and every other key under the tenant's prefix whose media id has no row and which is older than 24 hours; younger files may belong to an upload whose transaction has not committed. A file whose delete fails has no row any more, so it is an orphan a later sweep removes; the job fails and is retried. There is no cross-tenant policy on `media` (ADR 011 rule 1). A `media.purge { mediaId, keys }` job planned before the trash existed still runs: it leaves an asset alone while it is live or restorable and otherwise deletes the keys and the row. It is idempotent, refuses keys outside its own asset's prefix, and runs for a suspended tenant too (deleting is not publishing).

## Configuration

| Variable                                             | Default         | Meaning                                                                     |
| ---------------------------------------------------- | --------------- | --------------------------------------------------------------------------- |
| `BLOB_STORE`                                         | `fs`            | `fs` or `s3`; production requires `s3`                                      |
| `BLOB_DIR`                                           | `.scratch/blob` | the `fs` directory; relative to the repository root                         |
| `BLOB_S3_ENDPOINT`                                   | (AWS)           | e.g. `https://s3.fr-par.scw.cloud`, `https://fsn1.your-objectstorage.com`   |
| `BLOB_S3_REGION`                                     | `us-east-1`     |                                                                             |
| `BLOB_S3_BUCKET`                                     | (none)          | required for `s3`; the bucket stays private, nothing is ever served from it |
| `BLOB_S3_ACCESS_KEY_ID`, `BLOB_S3_SECRET_ACCESS_KEY` | (none)          | required for `s3`                                                           |
| `BLOB_S3_FORCE_PATH_STYLE`                           | `0`             | `1` for endpoints without virtual-hosted buckets (RustFS, MinIO)            |

Locally, `docker compose -f compose.dev.yml --profile blob up -d` starts an S3-compatible store (RustFS; MinIO no longer publishes images) and the `BLOB_S3_*` values in `.env.example` point at it; the contract suite in `packages/blob` then runs against it as well as against a directory. CI runs it against the same image.

The Docker image needs nothing extra: sharp's libvips binary for linux-x64 or arm64 (glibc) is an optional npm dependency and installs with `npm ci --ignore-scripts`.

## For the `image` block

Props (#8b2): `{ mediaId, decorative, alt: localised | null, caption?: localised, credit?: MediaCredit, layout }`; alt is null when decorative; not decorative with alt null is "alt missing" (ADR 020 rule 3, 2026-11-22): valid and publishable, a warning in the publication panel (`altWarnings`), found by the library's "missing alt" filter, and rendered as `alt=""` until someone describes it. A present alt is required in every published locale. A block caption or credit overrides the asset's for this use; an absent one inherits it; an empty caption string hides it in that locale. A hero's image has the same props with `layout: content`. A save refuses a media id that is unknown in the tenant, deleted or not an image.

The renderer (#8c) reads the asset with `media.get` (or the repository in the same transaction), builds `srcset` from the `variants` of one format each (`<picture>` with an AVIF and a WebP `<source>`), sets `width` and `height` from the asset (ADR 009 rule 4), and `object-position` from `focal`. A missing caption translation is not filled from another locale. A restricted asset has empty paths; such an image renders only in the item's own blocks and header for a reader with access, from the signed views of `readerMedia`; an anonymous visitor never gets a restricted path.

## Managed video

[ADR 039](../adr/039-managed-video.md) defines video as reusable media with publication through a page or article. Under Media, open Videos to choose a recording and a public image from the media library for its poster. After Bunny finishes encoding, use **Check processing** to verify readiness. Choose the recording via the **Video from library** block in each document. Each placement has its own caption.

The installation operator assigns a dedicated Bunny Stream library to each site. Before enabling it, confirm EU storage and processing, retained originals, MP4 fallback, embed token authentication and token authentication on the delivery zone. Keep direct CDN access token-protected and originals accessible only through the private storage API. Configure CORS on that zone for the site's public origins, including HLS playlists, segments and MP4. Disable provider transcription. A live check of unsigned CDN URLs must refuse access.

Set `BUNNY_VIDEO_LIBRARIES` to a JSON array of objects with these keys. The server resolves the binding by the tenant UUID.

| Keys                                           | Value                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| `tenantId`, `libraryId`                        | Mycel site UUID and Bunny library's numeric id as a string            |
| `apiKey`                                       | Stream API key scoped to this library                                 |
| `cdnHost`, `cdnKey`                            | Dedicated `b-cdn.net` hostname and its CDN token key                  |
| `storageHost`, `storageZone`, `storageReadKey` | EU Bunny Storage endpoint, library storage zone and its read-only key |

In the site's managed integrations, enable Bunny Stream to permit the explicit play action. The initial HTML uses the site's own poster. The play action rechecks the published placement and scopes the HLS and MP4 grant to its recording for 15 minutes. A visitor can play the MP4 with JavaScript disabled. The reader sees the caption and any external watch link independently of delivery.

With JavaScript the recording plays in the page itself (`static/_site/managed-video.js`, MY-305): the press creates the `<video>` and calls `play()` before anything is awaited, so browsers that only honour a press while it lasts (Safari) start it at once; the grant then arrives as JSON from the same POST (`renew=1`), which also renews it. A page with a playable recording therefore adds the binding's CDN origin to its `media-src` (with `blob:` for the HLS client) and `connect-src` (`integrations.ts`); no other page does. Without JavaScript the form opens the player page, which keeps its own policy and cannot be framed. A `?t=` moment on a media article's address travels as a hidden `t` field; the player page starts the MP4 there with `#t=`. Captions and chapters are separate signed tracks of the placement (`?exp=&sig=`, chapters with `kind=chapters`), each signature over its own text.

Pending uploads reserve declared bytes and seconds. The server reconciles duration, storage and required outputs before a recording becomes playable. The entitlement keys are `video.storage_max_bytes` and `video.stored_max_minutes`. An uncertain create remains in the job queue for reconciliation under the intent marker.

Tenant archives include video records, published tracks, poster assets and retained source bytes. Bunny library bindings are installation data. Import requires a new verified binding or upload before a restored record can play. Mycel refuses trash while a retained revision or pattern refers to a video. Trashing a local record leaves provider removal for a separate operation.

## Making an image

`/admin/<tenant>/media/create` makes an image in the house style of the site, in the operator's own browser, and stores it in Media. The editor is the MIT package `dreamkit-image-editor`, pinned to an exact version; `apps/web/src/lib/admin/media/ImageEditor.svelte` is its host. Every site has it, without a setting. It needs `content:read`, `media:read` and `media:write`; anyone else gets a `403`. It needs JavaScript, because it draws on a canvas; the page says so and points at the ordinary upload.

**House style** (`apps/web/src/lib/server/admin/media/house-style.ts`). Two profiles, light and dark: the primary and accent colours of that palette, the heading and body font with the heading weight, and the site's logo. The versions of the theme and the logo are read again at the end; when one changed in between, everything is read once more, and after three attempts the page asks to be reloaded. A design that is open keeps the style it started with.

**Fonts.** Only the fonts Mycel ships go into an image. The licence recorded with a site's own font covers serving it from the site's domains, not an image that is shared elsewhere. Such a site first sees which font stands in, and the editor opens after the operator chose that (`?fonts=theme`).

**Photos** come from the site's own library, as the widest WebP variant over the admin's own origin. `GET media/create/source?id=` decides per photo (`image-source.ts`):

| Photo                                                               | Outcome                                                        |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| Restricted, not an image, animated, or `cc-by-nd`                   | Refused, with the reason                                       |
| No licence recorded, `all-rights-reserved`, `permission` or `other` | Usable once the operator confirms they may edit and publish it |
| Any other licence                                                   | Usable                                                         |

**Storing.** The PNG goes through `POST /admin/<tenant>/media/upload`, like any upload, so the session, the rights and every check are those of the moment it is stored. An image with a photo then gets that photo's credit, source and licence: `POST media/create/origin` takes the two ids and reads the origin on the server. When only that step fails, the image stays and the page offers to repeat the step. An upload whose outcome is unknown is not repeated by itself, because `media.upload` does not deduplicate; the page says to look in Media first. After any failure the design stays as it was.

A media asset has no alt text (it belongs to each use, ADR 020 rule 3), so the page shows the image's alt text next to the link to the item, with a copy button.

The admin's Content Security Policy is unchanged: the editor needs no `blob:` image, no inline style and no other origin.

## Images from the separate image editor

An installation can also offer an image editor that runs elsewhere: `/admin/<tenant>/media/create/window` opens it in a window of its own and stores what the operator exports there. Mycel needs no account at the editor and the editor gets no key: the image arrives in the operator's browser and goes through `POST /admin/<tenant>/media/upload`, with their session, their rights and every check of an ordinary upload.

| Variable                 | Value                                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `IMAGE_CREATOR_ORIGIN`   | The editor's exact origin, such as `https://images.example`; https in production                                            |
| `IMAGE_CREATOR_PROJECTS` | JSON object of site UUID to the key of its project there, lower case letters, digits and hyphens: `{"<uuid>":"my-project"}` |

Set both or neither. The page, and the link to it on the page above, exist only for a site with a project and an operator with `content:read`, `media:read` and `media:write`; anyone else gets a `404`. The editor in turn has to know this admin's origin and the site's slug as a destination of that project.

**The opener policy.** The two windows talk through `window.opener`, which the admin's `Cross-Origin-Opener-Policy: same-origin` cuts. This page alone answers `same-origin-allow-popups`: it keeps the link to a window it opened itself, and a page elsewhere that opens this one still gets none. The route sets it after its access check, and `image-creator.test.ts` fails when another source file does.

**Messages** (`static/_admin/image-creator.js`). Each is an object with `schema: 'dreamkit.image-export/draft-1'`, a `kind` and the `project`.

| `kind`      | From   | Also carries                              | Meaning                                                                              |
| ----------- | ------ | ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `ready`     | editor |                                           | The editor is open. Every one is answered, because each export starts with a new one |
| `connected` | Mycel  | `site` (the slug)                         | This page belongs to the project and can store an image                              |
| `export`    | editor | `exportKey`, `file`, `title`, `alt`       | Store this image. Title and alt text are one line, at most 240 and 500 characters    |
| `stored`    | Mycel  | `exportKey`                               | It is in Media                                                                       |
| `refused`   | Mycel  | `exportKey`, `reason`, at times `message` | It is not, or that is not known; `message` is the upload route's own sentence        |

`reason` is `signed-out`, `forbidden`, `too-large`, `rejected` or `unknown` (a timeout or a server error: the file may be there). The page acts on a message only when it comes from the window it opened, from the configured origin and about its own project, and ignores any other without an answer. So an editor left open cannot store in a site its tab went to afterwards.

A repeated export key on the same page gets the first upload's answer and makes no second item. The page keeps that in memory: after a reload the same key is a new upload, as `media.upload` does not deduplicate. When the session expires, the operator logs in again in another tab and exports once more; this page is not reloaded, which would drop the link to the editor.

The page shows the exported alt text next to the link to the item, with a copy button, for the same reason as above.

## A later delivery adapter

A CDN or an image service (ImageKit) is another `MediaDelivery`: `variantPath` returns its URL for the same `(id, file)`, `signedVariantPath` its signed form. The variants and their names stay what this page lists, so content and the register do not change; the composition root (`packages/api/src/runtime/compose.ts`, `media.delivery`) is the only place that changes. Moving files between stores is a copy of the `tenants/` prefix; the keys are the contract.

## Constants

| Constant               | Value                                              | Where                                | Why                                                                                       |
| ---------------------- | -------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `MAX_UPLOAD_BYTES`     | 25 MiB                                             | `packages/core/src/media/model.ts`   | decoded upload size; the base64 body is a third larger                                    |
| `MAX_PIXELS`           | 50,000,000                                         | `packages/core/src/media/model.ts`   | refuses decompression bombs                                                               |
| `MAX_STORED_EDGE`      | 4096 px                                            | `packages/core/src/media/model.ts`   | longest side of a stored image; full-resolution originals belong in a DAM                 |
| `VARIANT_WIDTHS`       | 320, 480, 640, 800, 960, 1080, 1280, 1600, 1920 px | `packages/core/src/media/model.ts`   | fixed variant widths, never upscaled; from 640 up no step above 1.25 (`VARIANT_MAX_STEP`) |
| `VARIANT_FORMATS`      | `avif`, `webp`                                     | `packages/core/src/media/model.ts`   | one `<source>` per format in `<picture>`                                                  |
| `THUMB_WIDTH`          | 160 px                                             | `packages/core/src/media/model.ts`   | the `thumb.webp` the admin and picker show                                                |
| `MEDIA_PURGE_DELAY_MS` | 24 h                                               | `packages/core/src/media/model.ts`   | a backup or export that began before a delete still finds the files                       |
| `ORPHAN_AGE_MS`        | 24 h                                               | `packages/core/src/media/service.ts` | younger orphans may belong to an upload that has not committed                            |
| `ORIGINAL_TTL_MS`      | 10 min                                             | `apps/web/src/lib/server/media.ts`   | how long a signed download link for an original works                                     |
| `media.list` `limit`   | default 50, at most 100                            | `packages/core/src/media/service.ts` | bounds one page of the library                                                            |
| `PART_BYTES`           | 16 MiB                                             | `packages/blob/src/s3.ts`            | one part in memory at a time, and 10,000 parts reach 160 GiB                              |
| `BATCH`                | 1,000 keys                                         | `packages/blob/src/s3.ts`            | DeleteObjects takes at most a thousand keys per call                                      |

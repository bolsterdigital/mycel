// See https://svelte.dev/docs/kit/types#app.d.ts
import type { OperatorPreferences, OperatorSession, Principal, TenantInfo } from '@mycel/core';
import type { PageSources } from '#lib/server/http/security-headers.js';
import type { Site } from '#lib/server/site.js';

declare global {
  namespace App {
    interface Locals {
      /** Negotiated locale of the current response; becomes <html lang>. */
      lang?: string;
      /** The site a public request is for, from the hostname or the dev path (hooks.server.ts). */
      site?: Site;
      /**
       * How this request got past the gate of a closed site: with a view pass, or on a route that
       * stays open. Unset on an open site (lib/server/public/closed/gate.ts).
       */
      closed?: 'viewing' | 'open-route';
      /** `site.tenant`, for handlers that only need the tenant (ADR 002 rule 3). */
      tenant?: TenantInfo;
      /** The logged-in operator on /admin/*, from the signed session cookie (hooks.server.ts). */
      session?: OperatorSession;
      /** The operator's principal for the tenant in an /admin/[tenant] URL, from the membership. */
      principal?: Principal;
      /** The logged-in operator's own preferences (#88), read once per admin request. */
      preferences?: OperatorPreferences;
      /**
       * The zone the admin shows and reads times in: the operator's own, else the site's, else
       * Europe/Amsterdam. Set by `adminTimeZone` (lib/server/admin/admin.ts), the one place deciding it.
       */
      timeZone?: string;
      /** What a public page's integration decision adds to its CSP (hooks.server.ts). */
      pageSources?: PageSources;
      videoUploadPage?: boolean;
    }
  }
}

export {};

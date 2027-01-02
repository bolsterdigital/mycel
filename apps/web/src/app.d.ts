// See https://svelte.dev/docs/kit/types#app.d.ts
import type {
  OperatorPreferences,
  OperatorSession,
  Principal,
  SitePass,
  TenantInfo,
} from '@mycel/core';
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
       * The view pass this browser holds, once somebody asked and it stands: the gate of a closed
       * site asks for every request, the public layout of an open one for a page. What it shows is
       * its holder's alone (lib/server/public/closed/pass.ts, hooks.server.ts).
       */
      pass?: SitePass | null;
      /** Past the gate of a closed site without a pass, on a route that stays open there. */
      closed?: 'open-route';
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

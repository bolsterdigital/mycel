// The analytics module's port (docs/reference/analytics.md): the tenant's setting, a versioned
// value under the same RLS boundary as the other site settings. There is no transport: the
// visitor's browser posts the pageview, and Mycel itself sends the counter nothing (ADR 044 rule 3).

import type { AnalyticsSettings } from './model.js';

export interface AnalyticsSettingsRepository {
  get(): Promise<{ version: number; value: AnalyticsSettings }>;
  /** Compare-and-set: the next version, or null when the stored version is not `baseVersion`. */
  update(baseVersion: number, value: AnalyticsSettings): Promise<number | null>;
}

declare module '../ports.js' {
  interface TransactionContext {
    analyticsSettings: AnalyticsSettingsRepository;
  }
}

// Both the list and the CSV use local calendar days in the site's timezone.
import { dayStart } from '#lib/public/wall-clock.js';
export function submissionFilters(search: URLSearchParams, zone: string) {
  const status = search.get('status') || undefined;
  const q = search.get('q')?.trim() || undefined;
  const from = search.get('from') || '',
    until = search.get('until') || '';
  return {
    q,
    status: status as 'confirmed' | 'unconfirmed' | undefined,
    from: from ? (dayStart(from, zone)?.toISOString() ?? from) : undefined,
    until: until ? (dayStart(until, zone, true)?.toISOString() ?? until) : undefined,
  };
}

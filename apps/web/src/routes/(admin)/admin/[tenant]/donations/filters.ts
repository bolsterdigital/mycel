// The list, paging links and CSV share the filters in the URL. Parse local dates at the admin
// boundary so a day in the form matches the list and the CSV across daylight-saving changes.
import {
  PaymentGivingKind,
  PaymentStatus,
  SubscriptionAttention,
  SubscriptionKind,
  SubscriptionStatus,
} from '@mycel/core';
import { dayStart } from '#lib/public/wall-clock.js';

export function paymentFilters(search: URLSearchParams, zone: string) {
  const values = {
    status: PaymentStatus.safeParse(search.get('status')).data,
    givingKind: PaymentGivingKind.safeParse(search.get('givingKind')).data,
    dateFrom: search.get('dateFrom') ?? '',
    dateUntil: search.get('dateUntil') ?? '',
  };
  const from = dayStart(values.dateFrom, zone);
  const until = dayStart(values.dateUntil, zone, true);
  return {
    selection: {
      status: values.status,
      givingKind: values.givingKind,
      from: from?.toISOString(),
      until: until?.toISOString(),
    },
    values: {
      status: values.status ?? '',
      givingKind: values.givingKind ?? '',
      dateFrom: from ? values.dateFrom : '',
      dateUntil: until ? values.dateUntil : '',
    },
  };
}

export function recurringFilters(search: URLSearchParams) {
  return {
    status: SubscriptionStatus.safeParse(search.get('status')).data,
    kind: SubscriptionKind.safeParse(search.get('kind')).data,
    attention: SubscriptionAttention.safeParse(search.get('attention')).data,
  };
}

export function filterQuery(filters: Record<string, string | undefined>) {
  return new URLSearchParams(
    Object.entries(filters).flatMap(([key, value]) => (value ? [[key, value]] : []))
  );
}

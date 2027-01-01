// One call to the AhaSend API (v2, read and measured on 2027-01-01): the address, the key, the
// time-out and an error that keeps the status apart from the words. Global fetch; rejected: the
// AhaSend SDK, a dependency for the eight endpoints used here.

import { SEND_TIMEOUT_MS } from '@mycel/core';

export interface AhaSendHttp {
  /** Injectable for tests. */
  fetch?: typeof fetch;
  /** `SEND_TIMEOUT_MS` unless set; the core's claim lease assumes that default. */
  timeoutMs?: number;
}

/** AhaSend answered, and not with success. */
export class AhaSendError extends Error {
  override name = 'AhaSendError';
  constructor(
    readonly status: number,
    readonly body: string
  ) {
    super(`AhaSend API ${status}: ${body.slice(0, 300).trim()}`);
  }
}

export interface AhaSendRequest {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  /** Only for a call that always sends the same body under the same key (see `ahasend.ts`). */
  idempotencyKey?: string;
}

/** Calls `path` under `accounts/`. Throws `AhaSendError` for any status outside 2xx. */
export async function call(
  http: AhaSendHttp,
  secret: string,
  path: string,
  { method = 'GET', body, idempotencyKey }: AhaSendRequest = {}
): Promise<unknown> {
  const res = await (http.fetch ?? fetch)(`https://api.ahasend.com/v2/accounts/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(http.timeoutMs ?? SEND_TIMEOUT_MS),
  });
  if (!res.ok) throw new AhaSendError(res.status, await res.text().catch(() => ''));
  return res.json();
}

const PAGE_SIZE = 100;
/** Pages one reading follows; past it the answer is "cannot say". */
const MAX_PAGES = 100;

/** Every row of a listing, or null when it cannot be read completely. */
export async function list<T>(
  http: AhaSendHttp,
  secret: string,
  path: string,
  query: Record<string, string>,
  isRow: (row: unknown) => row is T
): Promise<T[] | null> {
  const rows: T[] = [];
  let after: string | undefined;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({
        ...query,
        limit: String(PAGE_SIZE),
        ...(after && { after }),
      });
      const answer = (await call(http, secret, `${path}?${params}`)) as {
        data?: unknown;
        pagination?: { has_more?: unknown; next_cursor?: unknown };
      };
      if (!Array.isArray(answer.data) || !answer.data.every(isRow)) return null;
      rows.push(...answer.data);
      if (answer.pagination?.has_more === false) return rows;
      if (typeof answer.pagination?.next_cursor !== 'string') return null;
      after = answer.pagination.next_cursor;
    }
  } catch {
    // An error, no answer or no JSON: the caller is told that nobody can say.
  }
  return null;
}

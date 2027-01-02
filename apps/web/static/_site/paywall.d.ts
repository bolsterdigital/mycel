export interface PaywallRecord {
  month: string;
  read: string[];
  closedAt: number;
  joined: number;
  paid: number;
}
export interface PaywallRule {
  form: string;
  opens: string;
}
export function monthOf(now: number): string;
export function parseRecord(text: string | null, now: number): PaywallRecord;
export function opened(record: PaywallRecord, rule: PaywallRule, now: number): boolean;
export function shows(
  record: PaywallRecord,
  rule: PaywallRule & { free: number; item: string },
  now: number
): boolean;
export function withRead(record: PaywallRecord, item: string, free: number): PaywallRecord;
export function withMark(record: PaywallRecord, kind: string, now: number): PaywallRecord;
export function boundaryOf(texts: readonly string[]): number;

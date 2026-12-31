export interface Act {
  at: number;
  due: number;
  worth: number;
}
export interface Pulse {
  total: number;
  acts: Act[];
}
export function pulseOf(
  live: {
    participants: number;
    raised: { amount: number; currency: string } | null;
    recent: readonly { age: number; amount: number | null }[];
  },
  read: number
): Pulse;
export function holdLatest(pulse: Pulse, now: number, due: number): void;
export function stepAt(
  pulse: Pulse,
  now: number,
  shown: number,
  told: number
): { total: number; told: number; line: { n: number; worth: number } | null };

// How an amount reads on a page (ADR 005 rule 1: integers in minor units with their currency):
// "€ 25" and "€ 12,50" in Dutch, "€25" and "€12.50" in English. Whole amounts without decimals,
// since a gift is mostly a round number. Client-safe; the donation form, the return page, the
// fake payment screen and the admin list all format through here.

/** An amount in minor units (cents). */
export function formatMoney(minor: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: minor % 100 ? 2 : 0,
  }).format(minor / 100);
}

/** An amount in euros, as a form's amount field holds it. */
export const formatEuros = (euros: number, locale: string): string =>
  formatMoney(Math.round(euros * 100), 'EUR', locale);

/** "12,50", "12.50", "€ 12" → 1250 cents, or null. */
export function centsOf(input: string): number | null {
  const cleaned = input.replace(/[€\s]/g, '').replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

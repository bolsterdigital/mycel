// Copied from datavis 07aee57 src/lib/rekenen.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Rekenwerk dat elke grafiek deelt: getallen in het Nederlands, aandelen, honderd
 * vakjes en een as die op een rond getal eindigt. Overgenomen uit tegenmacht-gasten
 * (`site/src/lib/grafiek.ts`, `honderd`; `site/src/lib/tekst.ts`), losgemaakt van de
 * kanten en de optredens.
 */

const NL = new Intl.NumberFormat('nl-NL');
const NL1 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });

/** 1.284 */
export const nl = (n: number) => NL.format(n);

/** 4,2 */
export const nl1 = (n: number) => NL1.format(n);

/** Deel van het geheel als breuk; nul bij een leeg geheel. */
export const deel = (n: number, geheel: number) => (geheel > 0 ? n / geheel : 0);

/** "37%", of een streepje bij een leeg geheel. */
export const procent = (n: number, geheel: number) =>
  geheel > 0 ? `${Math.round((n * 100) / geheel)}%` : '-';

export const som = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Verdeel honderd vakjes naar rato met de methode van de grootste rest (Hamilton):
 * eerst elk het hele deel, dan de overgebleven vakjes naar de grootste resten, bij
 * gelijke rest in de volgorde van de invoer. Het totaal is zo altijd precies 100.
 * Zonder iets om te verdelen: geen vakjes.
 */
export function honderd(waarden: readonly number[]): number[] {
  const totaal = som(waarden);
  if (!totaal) return waarden.map(() => 0);
  const uit = waarden.map((w) => Math.floor((w * 100) / totaal));
  let over = 100 - som(uit);
  const resten = waarden
    .map((w, i) => ({ i, rest: (w * 100) / totaal - uit[i]! }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of resten) {
    if (over-- <= 0) break;
    uit[i]!++;
  }
  return uit;
}

/**
 * De bovenkant van een as: het eerstvolgende ronde getal (1, 2, 2,5 of 5 maal een
 * macht van tien) op of boven het hoogste punt. Voor aandelen tussen 0 en 1 eindigt de
 * as op het eerstvolgende tiental procent, zoals bij de lijn per maand van Tegenmacht.
 */
export function asTop(max: number, aandeel = false): number {
  if (max <= 0) return 1;
  if (aandeel) return Math.min(1, Math.ceil(max * 10) / 10);
  const macht = 10 ** Math.floor(Math.log10(max));
  for (const stap of [1, 2, 2.5, 5, 10]) if (stap * macht >= max) return stap * macht;
  return 10 * macht;
}

/** Hooguit `max` labels op een as van `n` punten: de eerste, de laatste en wat ertussen past. */
export function labelIndexen(n: number, max = 6): number[] {
  if (n <= 0) return [];
  const stap = Math.max(1, Math.ceil(n / max));
  return Array.from({ length: n }, (_, i) => i).filter(
    (i) => i === 0 || i === n - 1 || (i % stap === 0 && n - 1 - i >= stap / 2)
  );
}

const MAAND = [
  'januari',
  'februari',
  'maart',
  'april',
  'mei',
  'juni',
  'juli',
  'augustus',
  'september',
  'oktober',
  'november',
  'december',
];

/** "2026-11" → "november 2026" */
export function maandNaam(jjjjmm: string): string {
  const [j, m] = jjjjmm.split('-');
  return `${MAAND[Number(m) - 1]} ${j}`;
}

/** "2026-11" → "nov" */
export const maandKort = (jjjjmm: string) => MAAND[Number(jjjjmm.slice(5, 7)) - 1]!.slice(0, 3);

/** "2026-11-04" → "4 november 2026" */
export function datumLang(iso: string): string {
  const [j, m, d] = iso.split('-');
  return `${Number(d)} ${MAAND[Number(m) - 1]} ${j}`;
}

/** Maandag 0 tot en met zondag 6, voor een datum als JJJJ-MM-DD. */
export const weekdag = (iso: string) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;

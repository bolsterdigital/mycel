// Copied from datavis 07aee57 src/lib/taal.ts. Change it there and copy again (packages/chart/README.md).
/**
 * De taal van een grafiek (TODO 13): getalnotatie, maanden en datums, en de paar woorden die
 * de kern zelf zet (de noot onder de wafel, "Gestreept:", de samenvatting voor wie de
 * tekening niet ziet). Titel, bron en de tekst uit de tabel komen van de redacteur en gaan
 * zoals ze zijn. Nederlands is de standaard, zodat wie niets meegeeft dezelfde uitvoer houdt.
 *
 * Engels volgt de Britse schrijfwijze: 1,284 en 4 November 2026.
 */
import { datumLang, maandKort, maandNaam, nl, nl1 } from './rekenen.js';

export type Taal = 'nl' | 'en';
export const TALEN: readonly Taal[] = ['nl', 'en'];

/** Wat de kern per taal schrijft. */
export interface Woorden {
  /** 1.284 of 1,284 */
  getal(n: number): string;
  /** Hooguit één decimaal: 4,2 of 4.2 */
  getal1(n: number): string;
  /** "2026-11": november 2026 of November 2026 */
  maandNaam(jjjjmm: string): string;
  /** "2026-11": nov of Nov */
  maandKort(jjjjmm: string): string;
  /** "2026-11-04": 4 november 2026 of 4 November 2026 */
  datumLang(iso: string): string;
  /** De legenda bij een gestreepte referentie. */
  gestreept(naam: string): string;
  /** Onder een balans: uit hoeveel het aandeel komt, en wat daarnaast niet meetelt. */
  vanTotaal(n: string): string;
  daarnaast(n: string, wat: string): string;
  /** De noot onder een ranglijst die niet alles toont, en hetzelfde kort in de samenvatting. */
  eersteVan(n: string, van: string): string;
  eersteVanKort(n: string, van: string): string;
  /** De wafel: de titel van een groep vakjes, de noot en het begin van de samenvatting. */
  vakjes(naam: string, n: number): string;
  wafelNoot: string;
  honderdVakjes: string;
  /** De samenvatting van een lijn. */
  vanTot(eerste: string, laatste: string): string;
  vanNaar(naam: string, eerste: string, laatste: string): string;
  bij(reeks: string, periode: string, tekst: string): string;
  /** De uitklapper met de tabel. */
  tabelKnop: string;
  tabelLabel: string;
}

const MONTH = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const EN = new Intl.NumberFormat('en-GB');
const EN1 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const maand = (jjjjmm: string) => MONTH[Number(jjjjmm.slice(5, 7)) - 1]!;

export const WOORDEN: Record<Taal, Woorden> = {
  nl: {
    getal: nl,
    getal1: nl1,
    maandNaam,
    maandKort,
    datumLang,
    gestreept: (naam) => `Gestreept: ${naam}`,
    vanTotaal: (n) => `van ${n}`,
    daarnaast: (n, wat) => `; daarnaast ${n} ${wat}`,
    eersteVan: (n, van) => `De eerste ${n} van ${van}; de tabel heeft ze allemaal.`,
    eersteVanKort: (n, van) => `; de eerste ${n} van ${van}`,
    vakjes: (naam, n) => `${naam}: ${n} vakjes`,
    wafelNoot: 'Afgerond met de grootste rest, zodat het er samen altijd honderd zijn.',
    honderdVakjes: 'Honderd vakjes: ',
    vanTot: (eerste, laatste) => `Van ${eerste} tot ${laatste}: `,
    vanNaar: (naam, eerste, laatste) => `${naam} van ${eerste} naar ${laatste}`,
    bij: (reeks, periode, tekst) => `. Bij ${reeks}, ${periode}: ${tekst}`,
    tabelKnop: 'Cijfers als tabel',
    tabelLabel: 'Cijfers bij de grafiek',
  },
  en: {
    getal: (n) => EN.format(n),
    getal1: (n) => EN1.format(n),
    maandNaam: (jjjjmm) => `${maand(jjjjmm)} ${jjjjmm.slice(0, 4)}`,
    maandKort: (jjjjmm) => maand(jjjjmm).slice(0, 3),
    datumLang: (iso) => `${Number(iso.slice(8, 10))} ${maand(iso)} ${iso.slice(0, 4)}`,
    gestreept: (naam) => `Hatched: ${naam}`,
    vanTotaal: (n) => `out of ${n}`,
    daarnaast: (n, wat) => `; plus ${n} ${wat}`,
    eersteVan: (n, van) => `The top ${n} of ${van}; the table lists them all.`,
    eersteVanKort: (n, van) => `; the top ${n} of ${van}`,
    vakjes: (naam, n) => `${naam}: ${n} squares`,
    wafelNoot: 'Rounded by largest remainder, so the squares always add up to one hundred.',
    honderdVakjes: 'One hundred squares: ',
    vanTot: (eerste, laatste) => `From ${eerste} to ${laatste}: `,
    vanNaar: (naam, eerste, laatste) => `${naam} from ${eerste} to ${laatste}`,
    bij: (reeks, periode, tekst) => `. For ${reeks}, ${periode}: ${tekst}`,
    tabelKnop: 'Data as a table',
    tabelLabel: 'Data for the chart',
  },
};

/** De woorden van een taal; gooit bij een onbekende, zodat een tikfout niet stil Nederlands wordt. */
export function woordenVan(taal: Taal = 'nl'): Woorden {
  const w = WOORDEN[taal];
  if (!w) throw new Error(`Onbekende taal "${taal}"; de kern kent ${TALEN.join(' en ')}.`);
  return w;
}

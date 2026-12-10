// Copied from datavis 07aee57 src/lib/model.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Wat een grafiek is, in de afspraak van datavis (besluit 2026-12-09): type, kleine
 * tabel, titel, bron en huisstijl. De tabel is tegelijk de invoer van de tekening en
 * het tekstuele alternatief eronder: wat in de grafiek staat, staat ook in de tabel,
 * omdat het dezelfde rijen zijn.
 *
 * Elk type heeft een vaste vorm en leest de tabel op een vaste manier (zie `TYPEN` in
 * typen.ts); er is geen vrije grafiekbouwer. Kleur volgt de entiteit, niet de plek in
 * de rij: `kleuren` koppelt een naam (een rij, een kolom of een groep, per type) aan een
 * kleurplek van de huisstijl. De volgorde van `kleuren` is die van de legenda.
 *
 * Puur: geen Astro, geen DOM. De kern (src/lib/kern) tekent uit dit model.
 */

/** Een kleurplek in de huisstijl: drie reeksen, het grijs voor de rest, en het accent. */
export type Kleur = 'r1' | 'r2' | 'r3' | 'rest' | 'accent';
export const KLEUREN: readonly Kleur[] = ['r1', 'r2', 'r3', 'rest', 'accent'];

export type Cel = string | number;

export interface Tabel {
  /** De kolomkoppen; de eerste kolom benoemt de rij. */
  kolommen: string[];
  rijen: Cel[][];
}

interface Basis {
  /** Uniek binnen de galerij; ook het anker op de pagina. */
  id: string;
  titel: string;
  /** De bronregel, voluit: "Bron: ..., periode". */
  bron: string;
  /** Eén zin onder de grafiek, voor wat erbij hoort maar er niet in staat. */
  noot?: string;
  tabel: Tabel;
  /** Naam → kleurplek; de volgorde is die van de legenda. */
  kleuren: Record<string, Kleur>;
}

/** Twee tot vier grote getallen naast elkaar. Tabel: Wat, Getal. */
export interface Kerncijfers extends Basis {
  type: 'kerncijfers';
}

/**
 * Liggende staven per groep, als aandeel van het geheel. Tabel: Groep, Meting, en
 * optioneel een Referentie die gestreept naast de meting staat (bij Tegenmacht: de
 * zetels in de Kamer naast de stoelen aan tafel). `kleuren` per groep.
 */
export interface Staven extends Basis {
  type: 'staven';
}

/** De grootste eerst, liggend. Tabel: Naam, Groep, Aantal. `kleuren` per groep. */
export interface Ranglijst extends Basis {
  type: 'ranglijst';
  /** Hoeveel plekken de grafiek toont; de tabel toont ze allemaal. */
  toon: number;
}

/**
 * Per rij een balans rond een middenas: de ene pool naar links, de andere naar rechts,
 * het midden voor de helft aan elke kant. Tabel: Rij, Links, Midden, Rechts, en
 * optioneel Rest (telt niet mee in het aandeel, staat als aantal onder de balk).
 * `kleuren` per kolom. Een `referentie` is de naam van een rij die gestreept als
 * vergelijking onderaan staat (bij Tegenmacht: de Kamer onder de programma's).
 */
export interface Balans extends Basis {
  type: 'balans';
  referentie?: string;
}

/** Een lijn per reeks door de tijd. Tabel: Periode, dan één kolom per reeks. */
export interface Lijn extends Basis {
  type: 'lijn';
  /** Aandeel per periode tekenen in plaats van het aantal. */
  alsAandeel?: boolean;
  /**
   * Eén punt dat de lezer moet zien, met een korte tekst erbij die altijd in beeld staat
   * (geen tooltip: wat de lezer moet weten staat er zonder klik). De reeks is een kolom, de
   * periode een rij van de tabel.
   */
  aantekening?: { reeks: string; periode: string; tekst: string };
}

/** Honderd vakjes, afgerond met de grootste rest. Tabel: Reeks, Aantal. */
export interface Wafel extends Basis {
  type: 'wafel';
}

/** Eén stip per eenheid, per reeks een veld. Tabel: Reeks, Aantal. */
export interface Stippenveld extends Basis {
  type: 'stippenveld';
}

/** Elke dag een vakje in de kleur van zijn staat. Tabel: Datum (JJJJ-MM-DD), Staat. */
export interface Kalender extends Basis {
  type: 'kalender';
}

/** De samenstelling van één gelegenheid, in volgorde van plek. Tabel: Naam, Groep. */
export interface Tafel extends Basis {
  type: 'tafel';
  /** Wat er op het tafelblad staat: de gelegenheid en de datum. */
  gelegenheid: string;
}

export type Grafiek =
  Kerncijfers | Staven | Ranglijst | Balans | Lijn | Wafel | Stippenveld | Kalender | Tafel;

export type TypeId = Grafiek['type'];

/* ---------- meldingen: wat er niet past aan een grafiek ---------- */

/**
 * Wat er aan een grafiek niet kan kloppen (TODO 13). De code is voor wie de melding zelf in
 * een taal zet, zoals het beheer van Mycel uit zijn vertaalcatalogus; de zin is de
 * Nederlandse melding die de kern gooit.
 *
 * - `type`: een type dat de kern niet kent (`waarde`); bijvoorbeeld uit opgeslagen data
 * - `kolommen`: te weinig of te veel kolommen voor het type (`aantal`, `min`, `max`)
 * - `rijen`: te weinig of te veel rijen (`aantal`, `min`, `max`)
 * - `leeg`: een lege cel (`rij`, `kolom`)
 * - `geen-getal`: geen getal van nul of meer (`rij`, `kolom`, `waarde`)
 * - `geen-datum`: geen datum als JJJJ-MM-DD (`rij`, `kolom`, `waarde`)
 * - `geen-kleur`: een naam zonder kleurplek in `kleuren` (`waarde`, en `rij` of `kolom` waar hij
 *   het eerst staat)
 * - `toon`: een ranglijst die minder dan één plek toont (`waarde`)
 * - `referentie`: de referentierij van een balans staat niet in de tabel (`waarde`)
 * - `aantekening`: de aantekening bij een lijn hoort niet bij een reeks en periode uit de
 *   tabel, of heeft geen tekst
 */
export type MeldingCode =
  | 'type'
  | 'kolommen'
  | 'rijen'
  | 'leeg'
  | 'geen-getal'
  | 'geen-datum'
  | 'geen-kleur'
  | 'toon'
  | 'referentie'
  | 'aantekening';

export interface Melding {
  code: MeldingCode;
  /** De melding in het Nederlands, zoals de kern hem gooit. */
  zin: string;
  /** De rij als index in `tabel.rijen`, vanaf 0; de zin telt vanaf 1. */
  rij?: number;
  /** De kolom als index in `tabel.kolommen`, vanaf 0. */
  kolom?: number;
  /** Wat er stond: de cel, de naam zonder kleur, de referentie. */
  waarde?: Cel;
  /** Bij `kolommen` en `rijen`: hoeveel er zijn en wat het type aanneemt. */
  aantal?: number;
  min?: number;
  max?: number;
}

/** De fout die de kern gooit als een grafiek niet past, met de melding erbij. */
export class TabelFout extends Error {
  readonly melding: Melding;
  constructor(melding: Melding) {
    super(melding.zin);
    this.name = 'TabelFout';
    this.melding = melding;
  }
}

/** De zinnen bij de meldingen over cellen, ook voor de toets in teken.ts. */
export const zinGeenGetal = (t: Tabel, rij: number, kolom: number) =>
  `Rij ${rij + 1}, kolom "${t.kolommen[kolom]}": geen getal van nul of meer.`;
export const zinLeeg = (t: Tabel, rij: number, kolom: number) =>
  `Rij ${rij + 1}, kolom "${t.kolommen[kolom]}": leeg.`;
export const zinGeenKleur = (g: Grafiek, naam: string) =>
  `Grafiek "${g.titel}": geen kleur voor "${naam}".`;

export const isGetal = (v: Cel | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;
export const isLeeg = (v: Cel | undefined) => v === undefined || v === '';

/** Een kolom als getallen; gooit als een cel geen getal is. */
export function getallen(t: Tabel, kolom: number): number[] {
  return t.rijen.map((r, i) => {
    const v = r[kolom];
    if (!isGetal(v))
      throw new TabelFout({
        code: 'geen-getal',
        zin: zinGeenGetal(t, i, kolom),
        rij: i,
        kolom,
        ...(v === undefined ? {} : { waarde: v }),
      });
    return v;
  });
}

/** Een kolom als tekst; gooit als een cel leeg is. */
export function teksten(t: Tabel, kolom: number): string[] {
  return t.rijen.map((r, i) => {
    const v = r[kolom];
    if (isLeeg(v)) throw new TabelFout({ code: 'leeg', zin: zinLeeg(t, i, kolom), rij: i, kolom });
    return String(v);
  });
}

/**
 * De kleurplek van een naam, of `undefined` als de grafiek hem geen kleurplek gaf. Alleen
 * eigen sleutels: een rij die "constructor" heet krijgt geen kleur van het object zelf.
 */
export const kleurplek = (g: Grafiek, naam: string): Kleur | undefined => {
  const k = Object.hasOwn(g.kleuren, naam) ? g.kleuren[naam] : undefined;
  return k && KLEUREN.includes(k) ? k : undefined;
};

/** De kleurplek van een naam; gooit als de grafiek die naam geen kleur gaf. */
export function kleurVan(g: Grafiek, naam: string): Kleur {
  const k = kleurplek(g, naam);
  if (!k) throw new TabelFout({ code: 'geen-kleur', zin: zinGeenKleur(g, naam), waarde: naam });
  return k;
}

// Copied from datavis c72f289 src/lib/kern/tekst.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Tekst in de tekening: meten, afbreken en zetten. Overgenomen uit tegenmacht-gasten
 * (`site/src/lib/og/teken.ts`: `breedte`, `regel`, `wikkel`, `pas`) en losgemaakt van de
 * deelkaart.
 *
 * Met letters (een lettertype per snit, geladen buiten de kern, zie src/png/letters.ts)
 * meet de kern precies en zet hij voor de PNG elke regel als pad: dan hoeft de rasteraar
 * geen lettertype te vinden. Zonder letters schat hij de breedte met de gemiddelde
 * tekenbreedte van de huisstijl en zet hij `<text>`, die de pagina of Dash zelf tekent.
 */
import type { Tokens } from '../huisstijlen.js';
import type { Doel, Element } from './element.js';
import { esc } from './element.js';

/** Wat de kern van een lettertype nodig heeft: per teken een omtrek en een breedte. */
export interface Letter {
  unitsPerEm: number;
  glyphsForString(tekst: string): {
    /** 0 is het ontbrekende teken (.notdef). */
    id: number;
    advanceWidth: number;
    path: {
      transform(
        a: number,
        b: number,
        c: number,
        d: number,
        e: number,
        f: number
      ): {
        toSVG(): string;
      };
    };
  }[];
}

/** Koppen en cijfers, lopende tekst, en lopende tekst vet (namen, het getal bij een staaf). */
export type Snit = 'kop' | 'tekst' | 'vet';

export type Letters = Partial<Record<Snit, Letter>>;

export interface Zet {
  maat: number;
  snit?: Snit;
  kleur: string;
  anker?: 'start' | 'middle' | 'end';
}

/**
 * Meten en zetten in één huisstijl, voor één doel. De tekenaars krijgen dit mee en hoeven
 * niet te weten of er letters zijn.
 */
export interface Zetter {
  breedte(tekst: string, maat: number, snit?: Snit): number;
  /** Eén regel; `y` is de basislijn. */
  regel(tekst: string, x: number, y: number, zet: Zet): string;
  /**
   * Op woorden afbreken tot regels van hooguit `breed`; meer dan `max`: de laatste met "…".
   * Een woord dat alleen al te breed is, breekt na een streepje of met een streepje.
   */
  wikkel(tekst: string, maat: number, breed: number, snit?: Snit, max?: number): string[];
}

export function zetter(t: Tokens, doel: Doel, el: Element, letters: Letters = {}): Zetter {
  const familie = (snit: Snit) => (snit === 'kop' ? t.letterKop : t.letterTekst);
  const gewicht = (snit: Snit) => (snit === 'kop' ? t.gewichtKop : snit === 'vet' ? 600 : 400);
  const schatting = (snit: Snit) => (snit === 'kop' ? t.breedteKop : t.breedteTekst);

  const breedte = (tekst: string, maat: number, snit: Snit = 'tekst') => {
    const l = letters[snit];
    if (!l) return tekst.length * maat * schatting(snit) * (snit === 'vet' ? 1.04 : 1);
    let w = 0;
    for (const glyph of l.glyphsForString(tekst)) w += glyph.advanceWidth;
    return (w * maat) / l.unitsPerEm;
  };

  const regel = (tekst: string, x: number, y: number, zet: Zet) => {
    const snit = zet.snit ?? 'tekst';
    const l = letters[snit];
    // Een teken dat de letter niet heeft wordt geen pad maar <text>: liever de systeemletter
    // dan een leeg blokje.
    const compleet = (l: Letter) =>
      l.glyphsForString(tekst).every((g, i) => g.id !== 0 || /\s/.test([...tekst][i] ?? ''));
    if (doel === 'png' && l && compleet(l)) {
      // Elk teken als omtrek, op de basislijn; de y-as van een lettertype wijst omhoog.
      const w = breedte(tekst, zet.maat, snit);
      const begin = zet.anker === 'end' ? x - w : zet.anker === 'middle' ? x - w / 2 : x;
      const s = zet.maat / l.unitsPerEm;
      let voor = 0;
      let d = '';
      for (const glyph of l.glyphsForString(tekst)) {
        d += glyph.path.transform(s, 0, 0, -s, begin + voor * s, y).toSVG();
        voor += glyph.advanceWidth;
      }
      return d ? el('path', { d, fill: zet.kleur }) : '';
    }
    return el(
      'text',
      {
        x,
        y,
        'font-size': zet.maat,
        'font-family': familie(snit),
        'font-weight': gewicht(snit) === 400 ? undefined : gewicht(snit),
        fill: zet.kleur,
        'text-anchor': zet.anker && zet.anker !== 'start' ? zet.anker : undefined,
      },
      esc(tekst)
    );
  };

  const wikkel = (
    tekst: string,
    maat: number,
    breed: number,
    snit: Snit = 'tekst',
    max = Infinity
  ) => {
    const woorden = tekst
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((w) => breek(w, (deel) => breedte(deel, maat, snit) <= breed));
    const regels: string[] = [];
    let nu = '';
    for (const { deel: w, vast } of woorden) {
      const proef = nu ? `${nu} ${w}` : w;
      if (nu && (vast || breedte(proef, maat, snit) > breed)) {
        regels.push(nu);
        nu = w;
      } else nu = proef;
    }
    if (nu) regels.push(nu);
    if (regels.length <= max) return regels;
    const kort = regels.slice(0, max);
    let laatste = kort[max - 1]!;
    while (laatste.includes(' ') && breedte(`${laatste} …`, maat, snit) > breed)
      laatste = laatste.slice(0, laatste.lastIndexOf(' '));
    kort[max - 1] = `${laatste} …`;
    return kort;
  };

  return { breedte, regel, wikkel };
}

/** Een deel van een woord; `vast` als het op een nieuwe regel moet beginnen. */
interface Deel {
  deel: string;
  vast: boolean;
}

/**
 * Een woord in delen die elk passen: liefst na een streepje of schuine streep in het woord
 * zelf, anders zo laat mogelijk met een streepje erbij. Past het woord, dan blijft het heel.
 */
function breek(woord: string, past: (deel: string) => boolean): Deel[] {
  const uit: Deel[] = [];
  let rest = woord;
  while (!past(rest)) {
    // Per teken met zijn losse accenten, zodat een accent nooit alleen op de volgende regel komt.
    const tekens = rest.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
    let eigen = '';
    let gezet = '';
    let voor = '';
    for (const t of tekens.slice(0, -1)) {
      voor += t;
      if (/[-/]$/.test(voor)) {
        if (past(voor)) eigen = voor;
      } else if (past(`${voor}-`)) gezet = voor;
    }
    const kop = eigen || gezet || tekens[0]!;
    // Zelfs één teken past niet: dan houdt het op.
    if (kop.length >= rest.length) break;
    uit.push({ deel: eigen || !gezet ? kop : `${kop}-`, vast: uit.length > 0 });
    rest = rest.slice(kop.length);
  }
  uit.push({ deel: rest, vast: uit.length > 0 });
  return uit;
}

/** De basislijn van een regel tekst die verticaal op `midden` moet staan. */
export const basisOp = (midden: number, maat: number) => midden + maat * 0.35;

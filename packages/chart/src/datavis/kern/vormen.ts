// Copied from datavis b232c42 src/lib/kern/vormen.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Wat de typen delen: de maten, de legenda, een staaf met afgeronde kop, en de gestreepte
 * referentie. Gestreept zonder `<pattern>` of `clipPath` (Dash neemt ze niet aan): de
 * strepen zijn veelhoeken die hier al tot de staaf zijn bijgesneden.
 */
import type { Tokens } from '../huisstijlen.js';
import type { Kleur } from '../model.js';
import type { Taal, Woorden } from '../taal.js';
import type { Doel, Element } from './element.js';
import { esc, getal } from './element.js';
import { LICHT, mengRol, metRol, splits } from './kleur.js';
import type { Zet, Zetter } from './tekst.js';

/** Alles wat een type nodig heeft om te tekenen. */
export interface Ctx {
  el: Element;
  z: Zetter;
  t: Tokens;
  doel: Doel;
  /** De breedte van de tekening, zonder marge. */
  breed: number;
  /** Een smal vak: minder labels, namen boven de staaf. */
  smal: boolean;
  kleur(k: Kleur): string;
  /** De taal van getallen, maanden en de vaste woorden. */
  taal: Taal;
  w: Woorden;
  /**
   * De hoogte die de tekening mag vullen, om een kader te vullen. De lijn (een hoger
   * plotvlak), de wafel (grotere vakjes), de staven en de ranglijst (dikker, ruimer, tot een
   * grens) rekken op; de andere typen hebben een vaste hoogte.
   */
  hoogte?: number;
}

/** Een getekend deel, van y = 0 tot `hoogte`. */
export interface Stuk {
  svg: string;
  hoogte: number;
}

/** De lettermaten, in pixels bij schaal 1. */
export const MAAT = {
  naam: 14,
  tekst: 13,
  klein: 12,
  getal: 13,
} as const;

/**
 * Eén ding in de grafiek (een plek, een groep, een reeks, een rij) met een sleutel, zodat een
 * los script het terugvindt: een overgang naar een andere stand, een opbouw in stappen
 * (src/interactie/). Alleen in `web` een groep met `data-sleutel`; voor Dash en PNG blijft de
 * tekening zoals hij was.
 */
export function sleutel(ctx: Ctx, naam: string, inhoud: string): string {
  return ctx.doel === 'web' && inhoud ? ctx.el('g', { 'data-sleutel': naam }, inhoud) : inhoud;
}

/**
 * Twee kleuren gemengd: `deel` van `a`, de rest `b` (zoals color-mix in srgb). Hebben beide
 * een rol (kleur.ts), dan het mengsel ook, zodat de site het kan volgen.
 */
export function meng(a: string, b: string, deel: number): string {
  const [ka, kb] = [splits(a), splits(b)];
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [rgb(ka.hex), rgb(kb.hex)];
  const hex =
    '#' +
    x
      .map((v, i) =>
        Math.round(v * deel + y[i]! * (1 - deel))
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
  return ka.rol && kb.rol ? metRol(hex, mengRol(ka.rol, kb.rol, deel)) : hex;
}

/** Een staaf als pad, met de hoeken aan `kant` afgerond. Breedte nul: niets. */
export function balk(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  vul: string,
  kant: 'rechts' | 'links' | 'geen' = 'rechts',
  titel?: string
): string {
  if (w <= 0.25) return '';
  const r = kant === 'geen' ? 0 : Math.min(ctx.t.hoekData, h / 2, w / 2);
  const p = getal;
  const d =
    r === 0
      ? `M${p(x)} ${p(y)}H${p(x + w)}V${p(y + h)}H${p(x)}Z`
      : kant === 'rechts'
        ? `M${p(x)} ${p(y)}H${p(x + w - r)}A${p(r)} ${p(r)} 0 0 1 ${p(x + w)} ${p(y + r)}V${p(y + h - r)}A${p(r)} ${p(r)} 0 0 1 ${p(x + w - r)} ${p(y + h)}H${p(x)}Z`
        : `M${p(x + w)} ${p(y)}H${p(x + r)}A${p(r)} ${p(r)} 0 0 0 ${p(x)} ${p(y + r)}V${p(y + h - r)}A${p(r)} ${p(r)} 0 0 0 ${p(x + r)} ${p(y + h)}H${p(x + w)}Z`;
  return ctx.el('path', { d, fill: vul }, titel ? ctx.el('title', {}, esc(titel)) : '');
}

interface Punt {
  x: number;
  y: number;
}

/** Sutherland-Hodgman tegen één halfvlak: houd de punten waar `x + y` aan de goede kant ligt. */
function knip(veelhoek: Punt[], grens: number, boven: boolean): Punt[] {
  const binnen = (p: Punt) => (boven ? p.x + p.y >= grens : p.x + p.y <= grens);
  const uit: Punt[] = [];
  veelhoek.forEach((a, i) => {
    const b = veelhoek[(i + 1) % veelhoek.length]!;
    if (binnen(a)) uit.push(a);
    if (binnen(a) !== binnen(b)) {
      const t = (grens - a.x - a.y) / (b.x + b.y - a.x - a.y);
      uit.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  });
  return uit;
}

/**
 * Een gestreepte staaf: de kleur licht op het vlak, met schuine banen in de kleur erover
 * (zoals de Kamer bij Tegenmacht: drie pixels kleur, drie licht, onder 45 graden).
 */
export function gestreept(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  kleur: string,
  kant: 'rechts' | 'links' | 'geen' = 'rechts',
  titel?: string
): string {
  if (w <= 0.25) return '';
  const grond = balk(ctx, x, y, w, h, meng(kleur, ctx.t.vlak, LICHT), kant, titel);
  const periode = 6 * Math.SQRT2;
  const rechthoek = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  let d = '';
  for (let c = x + y; c < x + w + y + h; c += periode) {
    const baan = knip(knip(rechthoek, c, true), c + periode / 2, false);
    if (baan.length < 3) continue;
    d += 'M' + baan.map((p) => `${getal(p.x)} ${getal(p.y)}`).join('L') + 'Z';
  }
  return grond + (d ? ctx.el('path', { d, fill: kleur }) : '');
}

export interface Post {
  naam: string;
  /** De kleur van het staal; zonder kleur alleen tekst. */
  kleur?: string;
  vorm?: 'blok' | 'streep' | 'gestreept';
}

/** De regelafstand van een naam over meer dan een regel. */
export const regelafstand = (maat: number) => Math.round(maat * 1.25);

/**
 * Een naam over zoveel regels als hij nodig heeft, nooit afgekapt; `y` is de basislijn van de
 * eerste regel. Met `anker: 'end'` eindigt elke regel op `x`.
 */
export function naamRegels(
  ctx: Ctx,
  regels: readonly string[],
  x: number,
  y: number,
  zet: Zet
): string {
  return regels.map((r, i) => ctx.z.regel(r, x, y + i * regelafstand(zet.maat), zet)).join('');
}

/**
 * Een regel met stalen en namen die doorloopt op de volgende regel als hij niet past: de
 * legenda, en de regel onder een balans. Een naam die breder is dan het vak breekt af onder
 * zichzelf. Kleur staat nooit alleen: elk staal heeft zijn naam ernaast.
 */
export function legenda(
  ctx: Ctx,
  posten: readonly Post[],
  y: number,
  { maat = MAAT.tekst, kleur = ctx.t.inkt }: { maat?: number; kleur?: string } = {}
): Stuk {
  if (!posten.length) return { svg: '', hoogte: 0 };
  const regel = Math.round(maat * 1.55);
  const staal = Math.round(maat * 0.9);
  let x = 0;
  let rij = 0;
  let svg = '';
  for (const p of posten) {
    const sw = p.kleur ? (p.vorm === 'streep' ? staal * 1.4 : staal) + 6 : 0;
    const heel = sw + ctx.z.breedte(p.naam, maat);
    const regels = heel > ctx.breed ? ctx.z.wikkel(p.naam, maat, ctx.breed - sw) : [p.naam];
    const w = Math.min(heel, ctx.breed);
    if (x > 0 && x + w > ctx.breed) {
      x = 0;
      rij++;
    }
    const midden = y + rij * regel + regel / 2;
    if (p.kleur) {
      if (p.vorm === 'streep')
        svg += ctx.el('rect', {
          x,
          y: midden - 1.25,
          width: staal * 1.4,
          height: 2.5,
          rx: 1,
          fill: p.kleur,
        });
      else if (p.vorm === 'gestreept')
        svg += gestreept(ctx, x, midden - staal / 2, staal, staal, p.kleur, 'geen');
      else
        svg += ctx.el('rect', {
          x,
          y: midden - staal / 2,
          width: staal,
          height: staal,
          rx: 2,
          fill: p.kleur,
        });
    }
    regels.forEach((r, i) => {
      svg += ctx.z.regel(r, x + sw, midden + i * regel + maat * 0.35, { maat, kleur });
    });
    rij += regels.length - 1;
    x += w + Math.round(maat * 1.3);
  }
  return { svg, hoogte: (rij + 1) * regel };
}

/** Tekst in regels onder elkaar, de eerste regel bovenaan op `y`. */
export function alinea(
  ctx: Ctx,
  tekst: string,
  y: number,
  { maat = MAAT.klein, kleur = ctx.t.gedempt }: { maat?: number; kleur?: string } = {}
): Stuk {
  const regels = ctx.z.wikkel(tekst, maat, ctx.breed);
  const lh = Math.round(maat * 1.45);
  const svg = regels
    .map((r, i) => ctx.z.regel(r, 0, y + i * lh + maat * 1.05, { maat, kleur }))
    .join('');
  return { svg, hoogte: regels.length * lh };
}

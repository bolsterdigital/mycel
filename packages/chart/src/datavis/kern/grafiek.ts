// Copied from datavis 07aee57 src/lib/kern/grafiek.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Van grafiek naar SVG: de context (stijl, taal, doel, letters, breedte), per type de
 * tekening en de samenvatting, en de losse SVG met titel en beschrijving. De ingang voor
 * afnemers is index.ts.
 */
import { stijlId, tokensVan, type Stijl } from '../huisstijlen.js';
import type { Grafiek } from '../model.js';
import { woordenVan, type Taal } from '../taal.js';
import { elementen, esc, type Doel } from './element.js';
import { metRollen } from './kleur.js';
import { zetter, type Letters } from './tekst.js';
import { samenvattingBalans, tekenBalans } from './typen/balans.js';
import { samenvattingKerncijfers, tekenKerncijfers } from './typen/kerncijfers.js';
import { samenvattingLijn, tekenLijn } from './typen/lijn.js';
import { samenvattingRanglijst, tekenRanglijst } from './typen/ranglijst.js';
import { samenvattingStaven, tekenStaven } from './typen/staven.js';
import { samenvattingWafel, tekenWafel } from './typen/wafel.js';
import type { Ctx, Stuk } from './vormen.js';

/**
 * De typen die de kern tekent: de zes uit TODO 2. "Gestapeld" is de balans, zoals in
 * Tafelmonitor (Gestapeld.astro tekent met Balans.astro). Stippenveld, kalender en tafel
 * staan in de galerij als HTML en komen in de kern als een afnemer ze vraagt.
 */
export const KERN_TYPEN = [
  'kerncijfers',
  'wafel',
  'lijn',
  'ranglijst',
  'staven',
  'balans',
] as const;
export type KernType = (typeof KERN_TYPEN)[number];
export type KernGrafiek = Extract<Grafiek, { type: KernType }>;

export const inKern = (g: Grafiek): g is KernGrafiek =>
  (KERN_TYPEN as readonly string[]).includes(g.type);

/** Onder deze breedte tekent de kern smal: namen boven de staaf, minder labels. */
export const SMAL_ONDER = 420;

export interface SvgOpties {
  /** Een vaste huisstijl bij naam, of de tokens van de site zelf. */
  huisstijl: Stijl;
  /** Getalnotatie, maanden en de vaste woorden. Standaard `nl`. */
  taal?: Taal;
  /** Waar de SVG heen gaat; bepaalt welke attributen erin mogen. Standaard `web`. */
  doel?: Doel;
  /**
   * Alleen `web`: bij elke kleur een klasse naar zijn rol (`kern-vul-r1`, `kern-rand-lijn`),
   * zodat de site de kleuren met CSS zet; de hex blijft als terugval (kleur.ts). Standaard uit.
   */
  kleurKlassen?: boolean;
  /** De breedte van de tekening in pixels, zonder marge. Standaard 560. */
  breedte?: number;
  /** Ruimte rondom. Standaard 0 voor `web`, 16 voor `dash` en `png`. */
  marge?: number;
  /** Een vlak in de kleur van de huisstijl eronder. Standaard aan voor `dash` en `png`. */
  achtergrond?: boolean;
  /** Lettertypen om mee te meten, en voor `png` om tekst als pad te zetten. */
  letters?: Letters;
  /** Voorvoegsel voor de ids van titel en beschrijving (`web`); uniek per pagina. */
  id?: string;
  /** Alleen lijn, wafel, staven en ranglijst: rek op tot deze hoogte (zonder marge). */
  hoogte?: number;
}

/** De context waarin een type tekent; ook voor het kader. */
export function context(opties: SvgOpties & { breedte: number }): Ctx {
  const doel = opties.doel ?? 'web';
  const tokens = tokensVan(opties.huisstijl);
  const t = doel === 'web' && opties.kleurKlassen ? metRollen(tokens) : tokens;
  const el = elementen(doel);
  const taal = opties.taal ?? 'nl';
  return {
    el,
    z: zetter(t, doel, el, opties.letters),
    t,
    doel,
    breed: opties.breedte,
    smal: opties.breedte < SMAL_ONDER,
    kleur: (k) => t.kleuren[k],
    taal,
    w: woordenVan(taal),
    hoogte: opties.hoogte,
  };
}

/** Eén type in een context, van y = 0 tot de hoogte die het teruggeeft. */
export function teken(g: KernGrafiek, ctx: Ctx): Stuk {
  switch (g.type) {
    case 'kerncijfers':
      return tekenKerncijfers(g, ctx);
    case 'wafel':
      return tekenWafel(g, ctx);
    case 'lijn':
      return tekenLijn(g, ctx);
    case 'ranglijst':
      return tekenRanglijst(g, ctx);
    case 'staven':
      return tekenStaven(g, ctx);
    case 'balans':
      return tekenBalans(g, ctx);
  }
}

/** De grafiek in één zin, voor `<desc>` en voor wie de tekening niet ziet. */
export function samenvatting(g: KernGrafiek, taal: Taal = 'nl'): string {
  const w = woordenVan(taal);
  switch (g.type) {
    case 'kerncijfers':
      return samenvattingKerncijfers(g, w);
    case 'wafel':
      return samenvattingWafel(g, w);
    case 'lijn':
      return samenvattingLijn(g, w);
    case 'ranglijst':
      return samenvattingRanglijst(g, w);
    case 'staven':
      return samenvattingStaven(g, w);
    case 'balans':
      return samenvattingBalans(g, w);
  }
}

/** Het voorvoegsel van ids als er geen is meegegeven: de huisstijl, of `kern` bij eigen tokens. */
export const idVoorvoegsel = (stijl: Stijl) => stijlId(stijl) ?? 'kern';

/**
 * De grafiek als losse SVG. De titel en de beschrijving staan erin voor wie hem niet
 * ziet; de zichtbare titel, de tabel en de bron horen eromheen (`figuurHtml`), of in het
 * kader (`kader`).
 */
export function svg(g: KernGrafiek, opties: SvgOpties): string {
  const doel = opties.doel ?? 'web';
  const breedte = opties.breedte ?? 560;
  const marge = opties.marge ?? (doel === 'web' ? 0 : 16);
  const achtergrond = opties.achtergrond ?? doel !== 'web';
  const ctx = context({ ...opties, breedte });
  const stuk = teken(g, ctx);
  const W = breedte + 2 * marge;
  const H = Math.ceil(stuk.hoogte + 2 * marge);
  const id = opties.id ?? `${idVoorvoegsel(opties.huisstijl)}-${g.id}`;
  const web = doel === 'web';
  return ctx.el(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      // De marge zit in de viewBox, niet in een transform: Dash neemt `transform` niet aan.
      viewBox: `${-marge} ${-marge} ${W} ${H}`,
      width: W,
      height: H,
      role: web ? 'img' : undefined,
      'aria-labelledby': web ? `${id}-titel ${id}-desc` : undefined,
      class: web ? `kern kern-${g.type}` : undefined,
      'data-type': web ? g.type : undefined,
      'data-huisstijl': web ? stijlId(opties.huisstijl) : undefined,
    },
    ctx.el('title', { id: web ? `${id}-titel` : undefined }, esc(g.titel)),
    ctx.el('desc', { id: web ? `${id}-desc` : undefined }, esc(samenvatting(g, ctx.taal))),
    achtergrond
      ? ctx.el('rect', { x: -marge, y: -marge, width: W, height: H, fill: ctx.t.vlak })
      : '',
    stuk.svg
  );
}

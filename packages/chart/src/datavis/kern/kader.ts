// Copied from datavis b232c42 src/lib/kern/kader.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Het kader voor een stilstaand beeld: titel boven, de grafiek in het midden, noot en bron
 * onder met het logo rechts. Een SVG van precies het formaat; src/png/ zet hem om naar PNG.
 *
 * Hoe groot de grafiek staat, rekent `indeling` uit: lijn en wafel vullen de hoogte (een
 * hoger plotvlak, grotere vakjes); de andere typen groeien in vierkant en staand in schaal
 * mee tot de breedte of de titel de grens is, en staven en ranglijst vullen de rest. Wat niet
 * past, krimpt.
 *
 * De formaten volgen de Image Creator van de CIIIC-beeldbank (server/engine/formats.ts).
 * LinkedIn: vierkant of staand voor een bericht, og voor een gedeelde link (1200 bij 627 is
 * og op drie pixels na).
 */
import { huisstijlVan, stijlId, type Stijl } from '../huisstijlen.js';
import type { Taal } from '../taal.js';
import { context, samenvatting, SMAL_ONDER, teken, type KernGrafiek } from './grafiek.js';
import type { Letters } from './tekst.js';
import { GROOT } from './typen/kerncijfers.js';
import { MAAT, type Stuk } from './vormen.js';

export type Formaat = 'og' | 'vierkant' | 'staand' | 'slide';

export const FORMATEN: Record<Formaat, { breedte: number; hoogte: number; naam: string }> = {
  og: { breedte: 1200, hoogte: 630, naam: 'Link en OG, 1200 × 630' },
  vierkant: { breedte: 1200, hoogte: 1200, naam: 'Vierkant, 1200 × 1200' },
  staand: { breedte: 1080, hoogte: 1350, naam: 'Staand 4:5, 1080 × 1350' },
  slide: { breedte: 1920, hoogte: 1080, naam: 'Slide 16:9, 1920 × 1080' },
};

/** Een logo als data-URL, met zijn eigen verhouding. Zonder logo staat het woordmerk er. */
export interface Logo {
  href: string;
  breedte: number;
  hoogte: number;
}

export interface KaderOpties {
  /** Een vaste huisstijl bij naam, of de tokens van de site zelf. */
  huisstijl: Stijl;
  formaat: Formaat;
  /** Getalnotatie, maanden en de vaste woorden, ook in de alt-tekst. Standaard `nl`. */
  taal?: Taal;
  /**
   * De naam rechtsonder als er geen logo is. Standaard de naam van de vaste huisstijl; bij
   * eigen tokens zonder woordmerk blijft de hoek leeg.
   */
  woordmerk?: string;
  /** `png` zet tekst als pad als er letters zijn; `web` houdt `<text>`. Standaard `png`. */
  doel?: 'png' | 'web';
  letters?: Letters;
  logo?: Logo | null;
  /**
   * Hoe groot de tekst van de grafiek op het beeld staat, tegenover de pagina. Standaard
   * breedte / 760; in vierkant en staand groeien typen die niet oprekken daarboven mee.
   */
  schaal?: number;
}

/** Alt-tekst voor het beeld: titel, de grafiek in één zin, en de bron. */
export const altTekst = (g: KernGrafiek, taal: Taal = 'nl') =>
  `${g.titel}. ${samenvatting(g, taal)}. ${g.bron}`;

/** Het woordmerk bij de opties: het meegegeven, de naam van de vaste huisstijl, of geen. */
const woordmerkVan = (o: KaderOpties) => {
  const vast = stijlId(o.huisstijl);
  return o.woordmerk ?? (vast ? huisstijlVan(vast).naam : null);
};

/** Waar alles in het kader staat: de titel boven, de voet onder, de grafiek ertussen. */
export interface Indeling {
  breedte: number;
  hoogte: number;
  /** De rand rondom. */
  rand: number;
  titel: string[];
  titelMaat: number;
  voet: string[];
  voetMaat: number;
  voetTop: number;
  logoBreedte: number;
  logoHoogte: number;
  /** De band tussen titel en voet waarin de grafiek staat: waar hij begint en hoe hoog hij is. */
  band: { top: number; hoogte: number };
  /** De grafiek, getekend op `breedte - 2 * rand` gedeeld door de schaal. */
  stuk: Stuk;
  schaal: number;
  /** Waar de grafiek begint; hij staat midden in de band. */
  y: number;
}

/** Zoveel mag de schaal onder de grootste passende blijven voordat `indeling` verder zoekt. */
const SPELING = 1.02;

/**
 * Hoe groot de grafiek in het kader staat. Lijn en wafel rekken op tot de hoogte van de band
 * en houden de schaal waarbij hun tekst op het beeld groot genoeg is. De andere typen groeien
 * in een vierkant of staand beeld in schaal mee met de band, tot de breedte de grens is (de
 * tekening wordt niet smal, zie `SMAL_ONDER`) of hun grootste letter de maat van de titel
 * haalt; staven en ranglijst vullen daarna de rest met dikkere staven en ruimere groepen of
 * rijen. In een liggend
 * beeld blijft de schaal vast. Wat niet in de hoogte past, krimpt, en niet verder dan nodig:
 * de schaal blijft binnen `SPELING` van de grootste die past.
 */
export function indeling(g: KernGrafiek, o: KaderOpties): Indeling {
  const { breedte: W, hoogte: H } = FORMATEN[o.formaat];
  const doel = o.doel ?? 'png';
  const { z } = context({
    huisstijl: o.huisstijl,
    taal: o.taal,
    doel,
    letters: o.letters,
    breedte: W,
  });
  const P = Math.round(Math.max(48, Math.min(W, H) * 0.065));
  const binnen = W - 2 * P;

  // De titel: de grootste maat waarop hij in drie regels past.
  let titelMaat = Math.round(W * 0.042);
  let titel = z.wikkel(g.titel, titelMaat, binnen, 'kop');
  while (titel.length > 3 && titelMaat > W * 0.028) {
    titelMaat -= 2;
    titel = z.wikkel(g.titel, titelMaat, binnen, 'kop');
  }
  titel = z.wikkel(g.titel, titelMaat, binnen, 'kop', 3);
  const titelOnder = P + titel.length * titelMaat * 1.12;

  // De voet: noot en bron links, logo rechts, op de onderrand.
  // Een breed logo (CIIIC) lager dan een compact (Tegenmacht, Vers Beton), zodat ze even zwaar staan.
  const logoHoogte = Math.round(W * (o.logo && o.logo.breedte / o.logo.hoogte < 3 ? 0.042 : 0.028));
  const merk = woordmerkVan(o);
  const logoBreedte = o.logo
    ? (logoHoogte * o.logo.breedte) / o.logo.hoogte
    : merk
      ? z.breedte(merk, logoHoogte * 0.9, 'kop')
      : 0;
  const voetMaat = Math.round(W * 0.0155);
  const voetBreed = binnen - logoBreedte - 32;
  const voet = [
    ...(g.noot ? z.wikkel(g.noot, voetMaat, voetBreed, 'tekst', 2) : []),
    ...z.wikkel(g.bron, voetMaat, voetBreed, 'tekst', 2),
  ];
  const voetTop = H - P - Math.max(logoHoogte, voet.length * voetMaat * 1.35);

  // De grafiek, zo groot als past.
  const top = titelOnder + H * 0.045;
  const ruimte = voetTop - H * 0.045 - top;
  // Lijn en wafel rekken op tot de hoogte die er is en houden hun schaal. De andere typen
  // groeien in een vierkant of staand beeld op hun eigen hoogte; daarna mag een type dat kan
  // oprekken (staven, ranglijst) de rest van de band vullen. In een liggend beeld (og, slide) is de
  // hoogte al de grens en blijft de schaal vast.
  const rekt = g.type === 'lijn' || g.type === 'wafel';
  const groeit = !rekt && H >= W;
  const maak = (s: number, rekken: boolean) =>
    teken(
      g,
      context({
        huisstijl: o.huisstijl,
        taal: o.taal,
        doel,
        letters: o.letters,
        breedte: binnen / s,
        hoogte: rekken ? ruimte / s : undefined,
      })
    );
  const basis = o.schaal ?? W / 760;
  const grootste = g.type === 'kerncijfers' ? GROOT : MAAT.naam;
  const hooguit = groeit
    ? Math.max(basis, Math.min(binnen / SMAL_ONDER, titelMaat / grootste))
    : basis;
  let s = basis;
  let stuk = maak(s, rekt);
  // De hoogte hangt van de breedte af (een legenda die afbreekt), dus een paar keer bijstellen.
  for (let i = 0; i < 4; i++) {
    const volgende = Math.min(hooguit, ruimte / stuk.hoogte);
    if (Math.abs(volgende - s) < 0.001) break;
    s = volgende;
    stuk = maak(s, rekt);
  }
  s = Math.min(s, ruimte / stuk.hoogte);
  // Springt de hoogte (de namen gaan van naast naar boven de staaf), dan slingert het bijstellen
  // en blijft de schaal te klein. Past er nog een stap bij, zoek dan de grens door te halveren:
  // een grotere schaal is een smallere tekening en bijna altijd hoger op het beeld. Alleen
  // kerncijfers met lange woorden kunnen even lager worden; wat hij kiest past ook dan.
  const past = (schaal: number) => maak(schaal, rekt).hoogte * schaal <= ruimte;
  const stap = Math.min(hooguit, s * SPELING);
  if (stap > s && past(stap)) {
    let teGroot = hooguit;
    s = past(hooguit) ? hooguit : stap;
    while (teGroot / s > 1.001) {
      const midden = (s + teGroot) / 2;
      if (past(midden)) s = midden;
      else teGroot = midden;
    }
    stuk = maak(s, rekt);
  }
  if (groeit) {
    stuk = maak(s, true);
    s = Math.min(s, ruimte / stuk.hoogte);
  }

  return {
    breedte: W,
    hoogte: H,
    rand: P,
    titel,
    titelMaat,
    voet,
    voetMaat,
    voetTop,
    logoBreedte,
    logoHoogte,
    band: { top, hoogte: ruimte },
    stuk,
    schaal: s,
    y: top + (ruimte - stuk.hoogte * s) / 2,
  };
}

export function kader(g: KernGrafiek, o: KaderOpties): string {
  const doel = o.doel ?? 'png';
  const i = indeling(g, o);
  const { breedte: W, hoogte: H, rand: P, titelMaat, voetMaat } = i;
  const { el, z, t } = context({
    huisstijl: o.huisstijl,
    taal: o.taal,
    doel,
    letters: o.letters,
    breedte: W,
  });
  const merk = woordmerkVan(o);
  const titelLh = titelMaat * 1.12;
  const voetLh = voetMaat * 1.35;

  let svg = i.titel
    .map((r, n) =>
      z.regel(r, P, P + titelMaat * 0.9 + n * titelLh, {
        maat: titelMaat,
        snit: 'kop',
        kleur: t.inkt,
      })
    )
    .join('');
  svg += i.voet
    .map((r, n) =>
      z.regel(r, P, i.voetTop + voetMaat * 1.05 + n * voetLh, { maat: voetMaat, kleur: t.gedempt })
    )
    .join('');
  svg += o.logo
    ? el('image', {
        href: o.logo.href,
        x: W - P - i.logoBreedte,
        y: H - P - i.logoHoogte,
        width: i.logoBreedte,
        height: i.logoHoogte,
      })
    : merk
      ? z.regel(merk, W - P, H - P - i.logoHoogte * 0.15, {
          maat: i.logoHoogte * 0.9,
          snit: 'kop',
          kleur: t.inkt,
          anker: 'end',
        })
      : '';
  svg += el(
    'g',
    { transform: `translate(${P} ${i.y.toFixed(2)}) scale(${i.schaal.toFixed(4)})` },
    i.stuk.svg
  );

  return el(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `0 0 ${W} ${H}`,
      width: W,
      height: H,
      role: doel === 'web' ? 'img' : undefined,
      'aria-label': doel === 'web' ? altTekst(g, o.taal) : undefined,
    },
    el('rect', { width: W, height: H, fill: t.vlak }),
    svg
  );
}

// Copied from datavis 07aee57 src/lib/kern/typen/staven.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Per groep het aandeel als liggende staaf, met een referentie gestreept eronder
 * (Tegenmacht, grafiek/Staven.astro: optredens aan tafel tegenover zetels in de Kamer). De
 * naam staat boven elke groep, dus de kleur heeft geen legenda nodig; alleen het verschil
 * tussen vol en gestreept.
 *
 * Is er een hoogte te vullen (een kader), dan worden de staven dikker en de groepen ruimer,
 * tot een grens: daarboven blijft de rest leeg.
 */
import type { Staven } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { staven } from '../../teken.js';
import { balk, gestreept, legenda, MAAT, sleutel, type Ctx, type Stuk } from '../vormen.js';

const pct = (f: number) => `${Math.round(f * 100)}%`;

export function tekenStaven(g: Staven, ctx: Ctx): Stuk {
  const s = staven(g);
  const wat = [s.metingNaam, s.referentieNaam].filter((x): x is string => !!x);
  const watB = Math.min(
    ctx.breed * 0.35,
    Math.max(...wat.map((w) => ctx.z.breedte(w, MAAT.klein))) + 10
  );
  const getalB = ctx.z.breedte('100%', MAAT.getal, 'vet') + 8;
  const ruimte = ctx.breed - watB - getalB;
  let svg = '';
  let y = 0;

  if (s.referentieNaam) {
    const l = legenda(
      ctx,
      [{ naam: ctx.w.gestreept(s.referentieNaam), kleur: ctx.t.gedempt, vorm: 'gestreept' }],
      0
    );
    svg += l.svg;
    y = l.hoogte + 8;
  }

  // Wat er bij oprekken groeit, van 0 (de vaste maten) tot 1 (de grens). De hoogte is lineair
  // in `k`, dus de k die de hoogte vult volgt uit de hoogte bij 0 en bij 1.
  const sporen = s.rijen.reduce(
    (n, r) => n + (r.referentie !== null && s.referentieNaam ? 2 : 1),
    0
  );
  const maten = (k: number) => ({
    h: 18 + 10 * k,
    tussen: 4 + 4 * k,
    groep: 12 + 24 * k,
    onderNaam: 8 + 4 * k,
  });
  const hoog = (k: number) => {
    const m = maten(k);
    return (
      y +
      (s.rijen.length - 1) * m.groep +
      s.rijen.length * (MAAT.naam + m.onderNaam) +
      sporen * (m.h + m.tussen)
    );
  };
  const k = ctx.hoogte ? Math.max(0, Math.min(1, (ctx.hoogte - hoog(0)) / (hoog(1) - hoog(0)))) : 0;
  const { h, tussen, groep, onderNaam } = maten(k);

  const spoor = (naam: string, wat: string, f: number, kleur: string, ref: boolean) => {
    const w = ruimte * s.breedte(f);
    const midden = y + h / 2;
    const titel = `${naam}, ${wat.toLowerCase()}: ${pct(f)}`;
    let uit = ctx.z.regel(wat, 0, midden + MAAT.klein * 0.35, {
      maat: MAAT.klein,
      kleur: ctx.t.gedempt,
    });
    uit += ref
      ? gestreept(ctx, watB, y, w, h, kleur, 'rechts', titel)
      : balk(ctx, watB, y, w, h, kleur, 'rechts', titel);
    uit += ctx.z.regel(pct(f), watB + w + 6, midden + MAAT.getal * 0.35, {
      maat: MAAT.getal,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    y += h + tussen;
    return uit;
  };

  s.rijen.forEach((r, i) => {
    if (i > 0) y += groep;
    let stuk = ctx.z.regel(r.naam, 0, y + MAAT.naam, {
      maat: MAAT.naam,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    y += MAAT.naam + onderNaam;
    const kleur = ctx.kleur(r.kleur);
    stuk += spoor(r.naam, s.metingNaam, r.meting, kleur, false);
    if (r.referentie !== null && s.referentieNaam)
      stuk += spoor(r.naam, s.referentieNaam, r.referentie, kleur, true);
    svg += sleutel(ctx, r.naam, stuk);
  });
  return { svg, hoogte: y };
}

export function samenvattingStaven(g: Staven, _w?: Woorden): string {
  const s = staven(g);
  return s.rijen
    .map(
      (r) =>
        `${r.naam}: ${s.metingNaam.toLowerCase()} ${pct(r.meting)}` +
        (r.referentie !== null && s.referentieNaam
          ? `, ${s.referentieNaam.toLowerCase()} ${pct(r.referentie)}`
          : '')
    )
    .join('; ');
}

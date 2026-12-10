// Copied from datavis 07aee57 src/lib/kern/typen/balans.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Per rij een balans rond een middenas (Tegenmacht, grafiek/Balans.astro), de gestapelde
 * vorm van de galerij: zoals een gedivergeerde gestapelde balk bij een Likert-schaal. De
 * ene pool groeit naar links, de andere naar rechts, het midden ligt voor de helft aan
 * elke kant. Alle rijen op één schaal, als aandeel van de drie samen; de rest staat als
 * aantal onder de balk. Een referentierij staat gestreept onderaan.
 */
import type { Balans } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { balans } from '../../teken.js';
import { balk, gestreept, legenda, MAAT, sleutel, type Ctx, type Stuk } from '../vormen.js';

const pct = (f: number) => `${Math.round(f * 100)}%`;

export function tekenBalans(g: Balans, ctx: Ctx): Stuk {
  const b = balans(g);
  const { links, midden, rechts } = b.polen;
  const kl = ctx.kleur(links.kleur);
  const km = ctx.kleur(midden.kleur);
  const kr = ctx.kleur(rechts.kleur);
  const as = ctx.breed / 2;
  const ruimte = ctx.z.breedte('100%', MAAT.getal, 'vet') + 10;
  const half = as - ruimte;
  const h = 22;
  let svg = '';
  let y = 0;

  if (g.referentie) {
    const l = legenda(
      ctx,
      [{ naam: ctx.w.gestreept(g.referentie), kleur: ctx.t.gedempt, vorm: 'gestreept' }],
      0
    );
    svg += l.svg;
    y = l.hoogte + 6;
  }

  // De polen boven de as: links naar links, rechts naar rechts. De pijlen zijn getekend,
  // niet als teken gezet: niet elke letter heeft ← en →.
  const kop = y + 14;
  const pijl = (x: number, richting: 1 | -1) =>
    ctx.el('path', {
      d: `M${x} ${kop - 4}h${10 * richting}M${x + 10 * richting - 4 * richting} ${kop - 8}l${4 * richting} 4l${-4 * richting} 4`,
      fill: 'none',
      stroke: ctx.t.inkt,
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
  const lw = ctx.z.breedte(links.naam, MAAT.tekst, 'vet');
  svg += ctx.z.regel(links.naam, as - 10, kop, {
    maat: MAAT.tekst,
    snit: 'vet',
    kleur: ctx.t.inkt,
    anker: 'end',
  });
  svg += pijl(as - 10 - lw - 6, -1);
  svg += ctx.el('rect', {
    x: as - 10 - lw - 6 - 10 - 18,
    y: kop - 10,
    width: 11,
    height: 11,
    rx: 2,
    fill: kl,
  });
  const rw = ctx.z.breedte(rechts.naam, MAAT.tekst, 'vet');
  svg += ctx.z.regel(rechts.naam, as + 10, kop, {
    maat: MAAT.tekst,
    snit: 'vet',
    kleur: ctx.t.inkt,
  });
  svg += pijl(as + 10 + rw + 6, 1);
  svg += ctx.el('rect', {
    x: as + 10 + rw + 6 + 10 + 7,
    y: kop - 10,
    width: 11,
    height: 11,
    rx: 2,
    fill: kr,
  });
  y = kop + 12;

  for (const r of b.rijen) {
    y += 6;
    if (r.referentie) {
      svg += ctx.el('line', {
        x1: 0,
        x2: ctx.breed,
        y1: y + 2,
        y2: y + 2,
        stroke: ctx.t.lijn,
        'stroke-width': 1,
      });
      y += 12;
    }
    let rij = ctx.z.regel(r.naam, 0, y + MAAT.naam, {
      maat: MAAT.naam,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    y += MAAT.naam + 8;

    const wl = half * b.breedte(r.links);
    const wm = half * b.breedte(r.midden / 2);
    const wr = half * b.breedte(r.rechts);
    const seg = r.referentie ? gestreept : balk;
    const titel = (pool: string, f: number) => `${r.naam}, ${pool.toLowerCase()}: ${pct(f)}`;
    // Twee pixels lucht tussen de delen, zoals de gap in de HTML-versie.
    rij += seg(ctx, as - wm, y, Math.max(0, wm - 1), h, km, 'geen', titel(midden.naam, r.midden));
    rij += seg(ctx, as + 1, y, Math.max(0, wm - 1), h, km, 'geen', titel(midden.naam, r.midden));
    rij += seg(
      ctx,
      as - wm - wl,
      y,
      Math.max(0, wl - 2),
      h,
      kl,
      'links',
      titel(links.naam, r.links)
    );
    rij += seg(
      ctx,
      as + wm + 2,
      y,
      Math.max(0, wr - 2),
      h,
      kr,
      'rechts',
      titel(rechts.naam, r.rechts)
    );
    rij += ctx.el('line', {
      x1: as,
      x2: as,
      y1: y - 5,
      y2: y + h + 5,
      stroke: ctx.t.inkt,
      'stroke-width': 2,
    });
    const basis = y + h / 2 + MAAT.getal * 0.35;
    rij += ctx.z.regel(pct(r.links), as - wm - wl - 6, basis, {
      maat: MAAT.getal,
      snit: 'vet',
      kleur: ctx.t.inkt,
      anker: 'end',
    });
    rij += ctx.z.regel(pct(r.rechts), as + wm + wr + 6, basis, {
      maat: MAAT.getal,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    y += h + 10;

    const tweede = legenda(
      ctx,
      [
        { naam: `${midden.naam} ${pct(r.midden)}`, kleur: km },
        {
          naam:
            ctx.w.vanTotaal(ctx.w.getal(r.noemer)) +
            (b.restNaam && r.rest > 0
              ? ctx.w.daarnaast(ctx.w.getal(r.rest), b.restNaam.toLowerCase())
              : ''),
        },
      ],
      y,
      { maat: MAAT.klein, kleur: ctx.t.gedempt }
    );
    rij += tweede.svg;
    svg += sleutel(ctx, r.naam, rij);
    y += tweede.hoogte;
  }
  return { svg, hoogte: y };
}

export function samenvattingBalans(g: Balans, _w?: Woorden): string {
  const b = balans(g);
  const { links, midden, rechts } = b.polen;
  return b.rijen
    .map(
      (r) =>
        `${r.naam}: ${links.naam.toLowerCase()} ${pct(r.links)}, ${midden.naam.toLowerCase()} ${pct(r.midden)}, ${rechts.naam.toLowerCase()} ${pct(r.rechts)}`
    )
    .join('; ');
}

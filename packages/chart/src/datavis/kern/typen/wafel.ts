// Copied from datavis 07aee57 src/lib/kern/typen/wafel.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Honderd vakjes (Tegenmacht, grafiek/Wafel.astro): het aandeel per reeks, rij voor rij en
 * reeks na reeks, afgerond met de grootste rest zodat het er altijd honderd zijn. In een
 * breed vak staat de legenda als lijst naast het raster, met het aantal vakjes erbij; in
 * een smal vak erboven.
 */
import type { Wafel } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { wafel } from '../../teken.js';
import { esc } from '../element.js';
import { alinea, legenda, MAAT, type Ctx, type Stuk } from '../vormen.js';

export function tekenWafel(g: Wafel, ctx: Ctx): Stuk {
  const w = wafel(g);
  const naast = ctx.breed >= 440;
  const NOOT = ctx.w.wafelNoot;
  let svg = '';
  let y = 0;

  if (!naast) {
    const l = legenda(
      ctx,
      w.groepen.map((x) => ({ naam: x.naam, kleur: ctx.kleur(x.kleur) })),
      0
    );
    svg += l.svg;
    y = l.hoogte + 10;
  }
  // Een vakje van hooguit 24 pixels, tenzij er een hoogte te vullen is (een kader).
  const nootHoogte =
    ctx.z.wikkel(NOOT, MAAT.klein, ctx.breed).length * Math.round(MAAT.klein * 1.45);
  const opBreedte = (naast ? ctx.breed * 0.5 : ctx.breed) / 10;
  const vak = ctx.hoogte
    ? Math.max(12, Math.min(opBreedte, (ctx.hoogte - y - 12 - nootHoogte) / 10))
    : Math.min(24, opBreedte);

  const r = Math.min(ctx.t.hoekData, 3);
  for (const x of w.groepen) {
    const vakjes = x.vakjes
      .map((v) =>
        ctx.el('rect', {
          x: (v % 10) * vak + 1,
          y: y + Math.floor(v / 10) * vak + 1,
          width: vak - 2,
          height: vak - 2,
          rx: r,
        })
      )
      .join('');
    if (vakjes)
      svg += ctx.el(
        'g',
        { fill: ctx.kleur(x.kleur), 'data-sleutel': ctx.doel === 'web' ? x.naam : undefined },
        ctx.el('title', {}, esc(ctx.w.vakjes(x.naam, x.vakjes.length))),
        vakjes
      );
  }

  if (naast) {
    // De lijst naast het raster: staal, naam, en het aantal vakjes groot.
    const x0 = 10 * vak + 28;
    const stap = Math.max(46, (10 * vak) / Math.max(3, w.groepen.length));
    w.groepen.forEach((x, i) => {
      const top = y + i * stap;
      svg += ctx.el('rect', {
        x: x0,
        y: top + 4,
        width: 12,
        height: 12,
        rx: 2,
        fill: ctx.kleur(x.kleur),
      });
      svg += ctx.z.regel(x.naam, x0 + 20, top + 15, { maat: MAAT.naam, kleur: ctx.t.inkt });
      svg += ctx.z.regel(String(x.vakjes.length), x0 + 20, top + 15 + 28, {
        maat: 26,
        snit: 'kop',
        kleur: ctx.t.inkt,
      });
    });
  }
  y += 10 * vak + 12;

  const noot = alinea(ctx, NOOT, y);
  return { svg: svg + noot.svg, hoogte: y + noot.hoogte };
}

export const samenvattingWafel = (g: Wafel, w: Woorden) =>
  w.honderdVakjes +
  wafel(g)
    .groepen.map((x) => `${x.naam.toLowerCase()} ${x.vakjes.length}`)
    .join(', ');

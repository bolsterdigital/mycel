// Copied from datavis 07aee57 src/lib/kern/typen/lijn.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Een lijn per reeks door de tijd (Tegenmacht, grafiek/Lijn.astro). Alleen perioden met
 * gegevens: een zomerstop is een stap, geen gat. Raster op nul, de helft en de top; op de
 * tijdas hooguit zes labels, in een smal vak alleen de eerste en de laatste.
 */
import type { Lijn } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { lijn } from '../../teken.js';
import { esc } from '../element.js';
import { legenda, MAAT, sleutel, type Ctx, type Stuk } from '../vormen.js';

const MAAND = /^\d{4}-\d{2}$/;
const periodeKort = (p: string, w: Woorden) => (MAAND.test(p) ? w.maandKort(p) : p);
const periodeLang = (p: string, w: Woorden) => (MAAND.test(p) ? w.maandNaam(p) : p);
/** Een waarde bij een punt: het aantal, of het aandeel met een decimaal. */
const waardeTekst = (v: number, alsAandeel: boolean, w: Woorden) =>
  alsAandeel ? `${w.getal1(v * 100)}%` : w.getal(v);

export function tekenLijn(g: Lijn, ctx: Ctx): Stuk {
  const l = lijn(g);
  const w = ctx.w;
  const as = (v: number) => (l.alsAandeel ? `${Math.round(v * 100)}%` : w.getal(v));
  const waarde = (v: number) => waardeTekst(v, l.alsAandeel, w);

  const lg = legenda(
    ctx,
    l.reeksen.map((r) => ({ naam: r.naam, kleur: ctx.kleur(r.kleur), vorm: 'streep' as const })),
    0
  );
  let svg = lg.svg;
  const boven = lg.hoogte + 14;
  const onder = 8 + MAAT.klein + 4;
  const hoog = ctx.hoogte ? Math.max(120, ctx.hoogte - boven - onder) : ctx.smal ? 170 : 210;
  const links = Math.max(...l.tikken.map((t) => ctx.z.breedte(as(t.waarde), MAAT.klein))) + 8;
  const rechts = 6;
  const breed = ctx.breed - links - rechts;
  const X = (x: number) => links + (x / 100) * breed;
  const Y = (y: number) => boven + (y / 100) * hoog;

  for (const t of l.tikken) {
    svg += ctx.el('line', {
      x1: links,
      x2: ctx.breed - rechts,
      y1: Y(t.y),
      y2: Y(t.y),
      stroke: t.waarde === 0 ? ctx.t.lijn : ctx.t.raster,
      'stroke-width': 1,
    });
    svg += ctx.z.regel(as(t.waarde), links - 8, Y(t.y) + MAAT.klein * 0.35, {
      maat: MAAT.klein,
      kleur: ctx.t.gedempt,
      anker: 'end',
    });
  }

  for (const r of l.reeksen) {
    const kleur = ctx.kleur(r.kleur);
    let reeks = ctx.el('polyline', {
      points: r.punten.map((p) => `${X(p.x).toFixed(2)},${Y(p.y).toFixed(2)}`).join(' '),
      fill: 'none',
      stroke: kleur,
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    });
    for (const p of r.punten)
      reeks += ctx.el(
        'circle',
        {
          cx: X(p.x),
          cy: Y(p.y),
          r: 3.5,
          fill: kleur,
          stroke: ctx.t.vlak,
          'stroke-width': 2,
        },
        ctx.el('title', {}, esc(`${r.naam}, ${periodeLang(p.periode, w)}: ${waarde(p.waarde)}`))
      );
    svg += sleutel(ctx, r.naam, reeks);
  }

  if (l.aantekening) {
    const a = l.aantekening;
    const p = l.reeksen[a.reeks]!.punten[a.punt]!;
    svg += aantekening(ctx, a.tekst, X(p.x), Y(p.y), {
      links,
      rechts: ctx.breed - rechts,
      boven,
      onder: boven + hoog,
    });
  }

  const n = l.perioden.length;
  const labels = ctx.smal ? new Set([0, n - 1]) : l.labels;
  l.perioden.forEach((p, i) => {
    if (!labels.has(i)) return;
    const anker = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
    svg += ctx.z.regel(periodeKort(p.periode, w), X(p.x), boven + hoog + 8 + MAAT.klein, {
      maat: MAAT.klein,
      kleur: ctx.t.gedempt,
      anker,
    });
  });
  return { svg, hoogte: boven + hoog + onder };
}

/**
 * Een aantekening bij één punt: een ring om het punt en de tekst bovenin het plotvlak, met
 * een lijntje ertussen. Staat het punt zelf bovenin, dan komt de tekst onderin. De tekst staat
 * op een vlak in de kleur van de achtergrond, zodat een lijn erachter hem niet onleesbaar
 * maakt. Hij begint bij het punt en loopt naar de kant met de meeste ruimte.
 */
function aantekening(
  ctx: Ctx,
  tekst: string,
  px: number,
  py: number,
  vlak: { links: number; rechts: number; boven: number; onder: number }
): string {
  const ring = 7;
  const lh = Math.round(MAAT.klein * 1.35);
  const regels = ctx.z.wikkel(tekst, MAAT.klein, Math.min(200, ctx.breed * 0.55), 'vet', 3);
  const w = Math.max(...regels.map((r) => ctx.z.breedte(r, MAAT.klein, 'vet'))) + 8;
  const h = regels.length * lh + 6;
  const bovenin = py - ring - 10 > vlak.boven + h;
  const y = bovenin ? vlak.boven + 2 : vlak.onder - h - 2;
  const x = Math.max(
    vlak.links,
    Math.min(vlak.rechts - w, px < (vlak.links + vlak.rechts) / 2 ? px - 4 : px + 4 - w)
  );
  let svg = ctx.el('line', {
    x1: px,
    x2: px,
    y1: bovenin ? y + h : py + ring,
    y2: bovenin ? py - ring : y,
    stroke: ctx.t.inkt,
    'stroke-width': 1,
  });
  svg += ctx.el('circle', {
    cx: px,
    cy: py,
    r: ring,
    fill: 'none',
    stroke: ctx.t.inkt,
    'stroke-width': 1.5,
  });
  svg += ctx.el('rect', { x, y, width: w, height: h, rx: 3, fill: ctx.t.vlak });
  regels.forEach((r, i) => {
    svg += ctx.z.regel(r, x + 4, y + 3 + i * lh + MAAT.klein, {
      maat: MAAT.klein,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
  });
  return svg;
}

export function samenvattingLijn(g: Lijn, w: Woorden): string {
  const l = lijn(g);
  const waarde = (v: number) => waardeTekst(v, l.alsAandeel, w);
  const eerste = l.perioden[0]?.periode ?? '';
  const laatste = l.perioden.at(-1)?.periode ?? '';
  const a = g.aantekening;
  return (
    w.vanTot(periodeLang(eerste, w), periodeLang(laatste, w)) +
    l.reeksen
      .map((r) => w.vanNaar(r.naam, waarde(r.punten[0]!.waarde), waarde(r.punten.at(-1)!.waarde)))
      .join(', ') +
    (a ? w.bij(a.reeks, periodeLang(a.periode, w), a.tekst) : '')
  );
}

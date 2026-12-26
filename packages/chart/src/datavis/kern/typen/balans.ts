// Copied from datavis b232c42 src/lib/kern/typen/balans.ts. Change it there and copy again (packages/chart/README.md).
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
import {
  balk,
  gestreept,
  legenda,
  MAAT,
  naamRegels,
  regelafstand,
  sleutel,
  type Ctx,
  type Stuk,
} from '../vormen.js';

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

  // De polen boven de as: links naar links, rechts naar rechts, elk binnen zijn helft. Is een
  // naam te lang voor één regel, dan staan ze gelijk van onderen en de pijl en het staal
  // halverwege de naam. De pijlen zijn getekend, niet als teken gezet: niet elke letter heeft
  // ← en →.
  const naastPool = 6 + 10 + 7 + 11;
  const poolRegels = (naam: string) => ctx.z.wikkel(naam, MAAT.tekst, as - 10 - naastPool, 'vet');
  const lh = regelafstand(MAAT.tekst);
  const [nl, nr] = [poolRegels(links.naam), poolRegels(rechts.naam)];
  const kop = y + 14 + (Math.max(nl.length, nr.length) - 1) * lh;
  const pool = (regels: string[], richting: 1 | -1, kleur: string) => {
    const w = Math.max(...regels.map((r) => ctx.z.breedte(r, MAAT.tekst, 'vet')));
    const hoogst = kop - (regels.length - 1) * lh;
    const midden = (hoogst + kop) / 2;
    const x = as + 10 * richting + w * richting + 6 * richting;
    return (
      naamRegels(ctx, regels, as + 10 * richting, hoogst, {
        maat: MAAT.tekst,
        snit: 'vet',
        kleur: ctx.t.inkt,
        anker: richting < 0 ? 'end' : 'start',
      }) +
      ctx.el('path', {
        d: `M${x} ${midden - 4}h${10 * richting}M${x + 10 * richting - 4 * richting} ${midden - 8}l${4 * richting} 4l${-4 * richting} 4`,
        fill: 'none',
        stroke: ctx.t.inkt,
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }) +
      ctx.el('rect', {
        x: richting < 0 ? x - 10 - 18 : x + 10 + 7,
        y: midden - 10,
        width: 11,
        height: 11,
        rx: 2,
        fill: kleur,
      })
    );
  };
  svg += pool(nl, -1, kl) + pool(nr, 1, kr);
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
    const naam = ctx.z.wikkel(r.naam, MAAT.naam, ctx.breed, 'vet');
    let rij = naamRegels(ctx, naam, 0, y + MAAT.naam, {
      maat: MAAT.naam,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    y += MAAT.naam + (naam.length - 1) * regelafstand(MAAT.naam) + 8;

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

// Copied from datavis b232c42 src/lib/kern/typen/ranglijst.ts. Change it there and copy again (packages/chart/README.md).
/**
 * De grootste eerst, liggend, in de kleur van hun groep (Tegenmacht,
 * grafiek/Ranglijst.astro). In een breed vak staat de naam links van de staaf; in een smal
 * vak, of als een van de namen niet op één regel in de kolom past, staan ze er allemaal boven.
 * Een naam wordt nooit afgekapt. De grafiek toont de top; de tabel heeft ze allemaal.
 *
 * Is er een hoogte te vullen (een kader), dan worden de staven dikker en de rijen ruimer,
 * tot een grens: daarboven blijft de rest leeg.
 */
import type { Ranglijst } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { ranglijst } from '../../teken.js';
import {
  alinea,
  balk,
  legenda,
  MAAT,
  naamRegels,
  regelafstand,
  sleutel,
  type Ctx,
  type Stuk,
} from '../vormen.js';

export function tekenRanglijst(g: Ranglijst, ctx: Ctx): Stuk {
  const r = ranglijst(g);
  const nl = ctx.w.getal;
  const l = legenda(
    ctx,
    r.legenda.map((p) => ({ naam: p.naam, kleur: ctx.kleur(p.kleur) })),
    0
  );
  const nootTekst =
    r.van > r.plekken.length ? ctx.w.eersteVan(nl(r.plekken.length), nl(r.van)) : null;
  const nootHoogte = nootTekst ? alinea(ctx, nootTekst, 0).hoogte : 0;

  const langste = Math.max(...r.plekken.map((p) => ctx.z.breedte(p.naam, MAAT.naam, 'vet')));
  const boven = ctx.smal || langste + 10 > ctx.breed * 0.4;
  const namen = r.plekken.map((p) =>
    boven ? ctx.z.wikkel(p.naam, MAAT.naam, ctx.breed, 'vet') : [p.naam]
  );
  const extra = namen.reduce((s, x) => s + (x.length - 1) * regelafstand(MAAT.naam), 0);

  // Wat er bij oprekken groeit, van 0 (de vaste maten) tot 1 (de grens). De hoogte is lineair
  // in `k`, dus de k die de hoogte vult volgt uit de hoogte bij 0 en bij 1.
  const n = r.plekken.length;
  const maten = (k: number) => ({
    h: 18 + 14 * k,
    tussen: (boven ? 10 : 8) + 10 * k,
    onderNaam: 6 + 4 * k,
    onderLegenda: 10 + 8 * k,
    voorNoot: 12 + 4 * k,
  });
  const hoog = (k: number) => {
    const m = maten(k);
    return (
      l.hoogte +
      m.onderLegenda +
      n * m.h +
      (n - 1) * m.tussen +
      (boven ? n * (MAAT.naam + m.onderNaam) + extra : 0) +
      (nootTekst ? m.voorNoot + nootHoogte : 0)
    );
  };
  const k = ctx.hoogte ? Math.max(0, Math.min(1, (ctx.hoogte - hoog(0)) / (hoog(1) - hoog(0)))) : 0;
  const { h, tussen, onderNaam, onderLegenda, voorNoot } = maten(k);

  let svg = l.svg;
  let y = l.hoogte + onderLegenda;

  const getalB =
    Math.max(...r.plekken.map((p) => ctx.z.breedte(nl(p.aantal), MAAT.getal, 'vet'))) + 8;
  const naamB = boven ? 0 : Math.min(ctx.breed * 0.4, langste + 14);
  const ruimte = ctx.breed - naamB - getalB;

  r.plekken.forEach((p, i) => {
    if (i > 0) y += tussen;
    const naam = namen[i]!;
    let plek = naamRegels(ctx, naam, 0, boven ? y + MAAT.naam : y + h / 2 + MAAT.naam * 0.35, {
      maat: MAAT.naam,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    if (boven) y += MAAT.naam + (naam.length - 1) * regelafstand(MAAT.naam) + onderNaam;
    const w = ruimte * r.breedte(p.aantal);
    plek += balk(
      ctx,
      naamB,
      y,
      w,
      h,
      ctx.kleur(p.kleur),
      'rechts',
      `${p.naam}, ${p.groep.toLowerCase()}: ${nl(p.aantal)}`
    );
    plek += ctx.z.regel(nl(p.aantal), naamB + w + 6, y + h / 2 + MAAT.getal * 0.35, {
      maat: MAAT.getal,
      snit: 'vet',
      kleur: ctx.t.inkt,
    });
    svg += sleutel(ctx, p.naam, plek);
    y += h;
  });

  if (nootTekst) {
    const noot = alinea(ctx, nootTekst, y + voorNoot);
    svg += noot.svg;
    y += voorNoot + noot.hoogte;
  }
  return { svg, hoogte: y };
}

export function samenvattingRanglijst(g: Ranglijst, w: Woorden): string {
  const r = ranglijst(g);
  return (
    r.plekken.map((p) => `${p.naam} ${w.getal(p.aantal)}`).join(', ') +
    (r.van > r.plekken.length ? w.eersteVanKort(String(r.plekken.length), String(r.van)) : '')
  );
}

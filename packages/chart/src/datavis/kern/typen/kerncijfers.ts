// Copied from datavis c72f289 src/lib/kern/typen/kerncijfers.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Twee tot vier grote getallen naast elkaar, met eronder wat ze tellen (Tegenmacht,
 * blok/Kerncijfers.astro). Past de rij niet, door een lang getal of een lang woord eronder,
 * dan gaan ze per twee of onder elkaar. Het getal in de inktkleur: kleur draagt hier geen
 * betekenis.
 */
import type { Kerncijfers } from '../../model.js';
import type { Woorden } from '../../taal.js';
import { kerncijfers } from '../../teken.js';
import { MAAT, sleutel, type Ctx, type Stuk } from '../vormen.js';

/** De maat van de grote getallen in een breed vak; het kader rekent ermee (`kader.ts`). */
export const GROOT = 42;

export function tekenKerncijfers(g: Kerncijfers, ctx: Ctx): Stuk {
  const cijfers = kerncijfers(g);
  const groot = ctx.smal ? 34 : GROOT;
  const gat = 28;
  // Het langste woord van een bijschrift; het afbreken van een woord is de laatste uitweg.
  const woord = Math.max(
    ...cijfers.flatMap((c) =>
      c.wat
        .trim()
        .split(/\s+/)
        .map((w) => ctx.z.breedte(w, MAAT.tekst))
    )
  );
  const nodig = Math.max(
    120,
    woord,
    ...cijfers.map((c) => ctx.z.breedte(ctx.w.getal(c.getal), groot, 'kop'))
  );
  const perRij = Math.max(
    1,
    Math.min(cijfers.length, Math.floor((ctx.breed + gat) / (nodig + gat)))
  );
  const kol = (ctx.breed - gat * (perRij - 1)) / perRij;
  const lh = Math.round(MAAT.tekst * 1.4);

  let svg = '';
  let y = 0;
  for (let i = 0; i < cijfers.length; i += perRij) {
    const rij = cijfers.slice(i, i + perRij);
    let hoogste = 0;
    rij.forEach((c, j) => {
      const x = j * (kol + gat);
      const tekst = ctx.w.getal(c.getal);
      // Een getal dat zijn kolom niet past wordt kleiner, nooit afgekapt.
      const maat = Math.min(groot, (groot * kol) / ctx.z.breedte(tekst, groot, 'kop'));
      let cijfer = ctx.z.regel(tekst, x, y + maat * 0.9, { maat, snit: 'kop', kleur: ctx.t.inkt });
      const regels = ctx.z.wikkel(
        c.wat,
        MAAT.tekst,
        Math.min(kol, Math.max(200, woord)),
        'tekst',
        3
      );
      regels.forEach((r, k) => {
        cijfer += ctx.z.regel(r, x, y + groot * 1.05 + 8 + k * lh + MAAT.tekst, {
          maat: MAAT.tekst,
          kleur: ctx.t.gedempt,
        });
      });
      svg += sleutel(ctx, c.wat, cijfer);
      hoogste = Math.max(hoogste, groot * 1.05 + 8 + regels.length * lh + 4);
    });
    y += hoogste + (i + perRij < cijfers.length ? 20 : 0);
  }
  return { svg, hoogte: y };
}

export const samenvattingKerncijfers = (g: Kerncijfers, w: Woorden) =>
  kerncijfers(g)
    .map((c) => `${w.getal(c.getal)} ${c.wat}`)
    .join('; ');

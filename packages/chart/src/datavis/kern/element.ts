// Copied from datavis 07aee57 src/lib/kern/element.ts. Change it there and copy again (packages/chart/README.md).
/**
 * SVG als tekst, zonder DOM. Eén tekening, drie doelen:
 *
 * - `web`: voor een pagina (Astro, SvelteKit, een slide). Met `role`, `aria-labelledby`,
 *   ids, klassen en letters, zodat een los script er later iets aan kan hangen (TODO 8).
 * - `dash`: voor een document in Dash. Alleen wat `documenten/src/svg.ts` aanneemt: geen
 *   `font-family`, `font-weight`, `style`, `class`, `id`, `transform` of `aria-*`, kleuren
 *   alleen als #hex, getallen zonder exponent. Wat er niet mag valt hier weg, zodat de
 *   tekenaars niet per doel hoeven te denken.
 * - `png`: voor de rasteraar (sharp). Tekst wordt pad als er letters zijn (tekst.ts).
 */

import { kleurKlasse, splits } from './kleur.js';

export type Doel = 'web' | 'dash' | 'png';

/** De elementen die Dash aanneemt (documenten/src/svg.ts, `tags`). */
export const DASH_ELEMENTEN: ReadonlySet<string> = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'title',
  'desc',
]);

/** De getalattributen die Dash aanneemt (documenten/src/svg.ts, `numeric`). */
export const DASH_GETALLEN: ReadonlySet<string> = new Set([
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'stroke-width',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'font-size',
]);

/** De overige attributen die Dash aanneemt, elk met een eigen vorm (documenten/src/svg.ts). */
export const DASH_OVERIG: ReadonlySet<string> = new Set([
  'xmlns',
  'viewBox',
  'd',
  'points',
  'fill',
  'stroke',
  'text-anchor',
  'stroke-linecap',
  'stroke-linejoin',
]);

export const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );

/** Een getal in een attribuut: hooguit twee decimalen, nooit een exponent of -0. */
export function getal(x: number): string {
  if (!Number.isFinite(x)) throw new Error(`Geen eindig getal in de tekening: ${x}.`);
  const r = Math.round(x * 100) / 100;
  return r === 0 ? '0' : r.toFixed(2).replace(/\.?0+$/, '');
}

export type Waarde = string | number | undefined | null | false;
export type Attributen = Record<string, Waarde>;

/**
 * Een element. `inhoud` is al opgemaakte SVG (andere elementen, of tekst die door `esc`
 * ging). Attributen die het doel niet aanneemt vallen weg; `undefined`, `null` en `false`
 * ook.
 *
 * Een kleur met een rol (`#hex|rol`, zie kleur.ts) wordt de hex; in `web` komt de rol erbij als
 * klasse, achter een klasse die het element al had.
 */
export type Element = (naam: string, attributen?: Attributen, ...inhoud: string[]) => string;

export function elementen(doel: Doel): Element {
  return (naam, attributen = {}, ...inhoud) => {
    if (doel === 'dash' && !DASH_ELEMENTEN.has(naam))
      throw new Error(`Element <${naam}> komt niet door Dash.`);
    const klassen: string[] = [];
    for (const k of ['fill', 'stroke'] as const) {
      const v = attributen[k];
      if (typeof v !== 'string' || !v.includes('|')) continue;
      const { hex, rol } = splits(v);
      attributen = { ...attributen, [k]: hex };
      if (doel === 'web' && rol) klassen.push(kleurKlasse(k, rol));
    }
    if (klassen.length) {
      const al = attributen.class;
      attributen = Object.fromEntries(Object.entries(attributen).filter(([k]) => k !== 'class'));
      attributen.class = [al, ...klassen].filter(Boolean).join(' ');
    }
    let s = `<${naam}`;
    for (const [k, v] of Object.entries(attributen)) {
      if (v === undefined || v === null || v === false) continue;
      if (doel === 'dash' && !DASH_GETALLEN.has(k) && !DASH_OVERIG.has(k)) continue;
      s += ` ${k}="${typeof v === 'number' ? getal(v) : esc(v)}"`;
    }
    const binnen = inhoud.join('');
    return binnen ? `${s}>${binnen}</${naam}>` : `${s}/>`;
  };
}

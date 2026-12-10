// Copied from datavis 07aee57 src/lib/kern/html.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Wat bij elke grafiek hoort naast de tekening, als HTML-tekst zonder framework: de tabel
 * (het tekstuele alternatief, dezelfde rijen als de tekening) en de hele figuur met titel,
 * tekening, tabel en bron (besluit 2026-12-09). De klassen zijn die van grafiek.css in de
 * galerij; een afnemer stijlt ze zelf of neemt die CSS over.
 */
import { stijlId, type Stijl } from '../huisstijlen.js';
import type { Cel, Grafiek, Tabel } from '../model.js';
import { woordenVan, type Taal } from '../taal.js';
import { esc } from './element.js';
import { idVoorvoegsel, svg, type KernGrafiek } from './grafiek.js';
import type { Letters } from './tekst.js';

/** Een cel zoals hij in de tabel staat: getallen in de notatie van de taal, een maand of datum voluit. */
export function celTekst(c: Cel, taal: Taal = 'nl'): string {
  const w = woordenVan(taal);
  if (typeof c === 'number') return w.getal(c);
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return w.datumLang(c);
  if (/^\d{4}-\d{2}$/.test(c)) return w.maandNaam(c);
  return c;
}

/** Of een kolom alleen getallen heeft; die lijnt rechts uit. */
export const getalKolom = (t: Tabel, k: number) => t.rijen.every((r) => typeof r[k] === 'number');

/** De tabel in een uitklapper, zoals Tabel.astro in de galerij. */
export function tabelHtml(
  g: Grafiek,
  { open = false, taal = 'nl' }: { open?: boolean; taal?: Taal } = {}
): string {
  const t = g.tabel;
  const w = woordenVan(taal);
  const kop = t.kolommen
    .map((k, i) => `<th scope="col"${i > 0 && getalKolom(t, i) ? ' class="n"' : ''}>${esc(k)}</th>`)
    .join('');
  const rijen = t.rijen
    .map(
      (r) =>
        '<tr>' +
        r
          .map((c, i) =>
            i === 0
              ? `<th scope="row">${esc(celTekst(c, taal))}</th>`
              : `<td${typeof c === 'number' ? ' class="n"' : ''}>${esc(celTekst(c, taal))}</td>`
          )
          .join('') +
        '</tr>'
    )
    .join('');
  return (
    `<details class="cijfers"${open ? ' open' : ''}><summary>${esc(w.tabelKnop)}</summary>` +
    `<div class="schuif" tabindex="0" role="region" aria-label="${esc(w.tabelLabel)}">` +
    `<table><thead><tr>${kop}</tr></thead><tbody>${rijen}</tbody></table></div></details>`
  );
}

export interface FiguurOpties {
  /** Een vaste huisstijl bij naam, of de tokens van de site zelf. */
  huisstijl: Stijl;
  /** Getalnotatie, maanden en de vaste woorden, ook in de tabel. Standaard `nl`. */
  taal?: Taal;
  /** Bij elke kleur in de tekening een klasse naar zijn rol (zie `SvgOpties`). Standaard uit. */
  kleurKlassen?: boolean;
  /** De breedte van de tekening in een breed en een smal vak. Standaard 560 en 300: 300 past op een telefoon van 360 pixels zonder te krimpen. */
  breedtes?: readonly [number, number];
  tabelOpen?: boolean;
  letters?: Letters;
  /** Uniek per pagina; standaard huisstijl (of `kern`) en id van de grafiek. */
  id?: string;
}

/**
 * De hele figuur: titel, tekening, tabel en bron. De tekening staat er twee keer in, breed
 * en smal; de CSS toont er één, op de breedte van het vak (grafiek.css, .kern-teken).
 */
export function figuurHtml(g: KernGrafiek, o: FiguurOpties): string {
  const id = o.id ?? `${idVoorvoegsel(o.huisstijl)}-${g.id}-kern`;
  const [breed, smal] = o.breedtes ?? [560, 300];
  const { huisstijl, taal, kleurKlassen, letters } = o;
  const teken = (breedte: number, soort: string) =>
    `<div class="kern-${soort}">${svg(g, { huisstijl, taal, kleurKlassen, breedte, letters, id: `${id}-${soort}` })}</div>`;
  const vast = stijlId(huisstijl);
  return (
    `<figure class="grafiek kern-figuur"${vast ? ` data-huisstijl="${vast}"` : ''} aria-labelledby="${id}">` +
    `<p class="grafiek-titel" id="${id}">${esc(g.titel)}</p>` +
    `<div class="kern-teken">${teken(breed, 'breed')}${teken(smal, 'smal')}</div>` +
    tabelHtml(g, { open: o.tabelOpen, taal }) +
    `<figcaption>${g.noot ? `<p>${esc(g.noot)}</p>` : ''}<p>${esc(g.bron)}</p></figcaption>` +
    `</figure>`
  );
}

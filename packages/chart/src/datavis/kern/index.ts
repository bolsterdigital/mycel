// Copied from datavis 07aee57 src/lib/kern/index.ts. Change it there and copy again (packages/chart/README.md).
/**
 * De kern van datavis (TODO 2): uit type, tabel en huisstijl één SVG als tekst, zonder
 * framework en zonder DOM, zodat hij werkt bij het bouwen in Astro, in SvelteKit, in een
 * slide, als PNG en in Dash (besluit 2026-12-09). Daarnaast de tabel en de bronregel, het
 * tekstuele alternatief dat bij elke grafiek hoort, en het kader voor de sociale formaten.
 *
 *   svg(g, { huisstijl: 'ciiic' })                    voor een pagina
 *   svg(g, { huisstijl: 'ciiic', doel: 'dash' })      voor een Dash-document
 *   figuurHtml(g, { huisstijl: 'ciiic' })             titel, tekening, tabel en bron
 *   kader(g, { huisstijl: 'ciiic', formaat: 'og' })   het beeld; src/png/ maakt er PNG van
 *
 * Een site met een eigen huisstijl en taal (TODO 13, Mycel):
 *
 *   svg(g, { huisstijl: tokens, taal: 'en', kleurKlassen: true })   kleuren volgen de CSS
 *   toets(g)                                         wat niet past, als meldingen met een code
 *
 * Puur: geen Astro, geen Node, geen DOM (zuiver.test.ts houdt dat zo).
 */
export type { Stijl, Tokens } from '../huisstijlen.js';
export {
  TabelFout,
  type Cel,
  type Grafiek,
  type Kleur,
  type Melding,
  type MeldingCode,
  type Tabel,
} from '../model.js';
export { TALEN, type Taal } from '../taal.js';
export { toets, VORM } from '../teken.js';
export type { Doel } from './element.js';
export { KLEUR_ROLLEN, kleurCss, kleurKlasse, type KleurRol } from './kleur.js';
export type { Letter, Letters, Snit } from './tekst.js';
export {
  inKern,
  KERN_TYPEN,
  samenvatting,
  SMAL_ONDER,
  svg,
  type KernGrafiek,
  type KernType,
  type SvgOpties,
} from './grafiek.js';
export { celTekst, figuurHtml, getalKolom, tabelHtml, type FiguurOpties } from './html.js';
export {
  altTekst,
  FORMATEN,
  indeling,
  kader,
  type Formaat,
  type Indeling,
  type KaderOpties,
  type Logo,
} from './kader.js';

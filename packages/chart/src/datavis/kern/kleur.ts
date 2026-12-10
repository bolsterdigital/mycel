// Copied from datavis 07aee57 src/lib/kern/kleur.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Kleur die de site kan volgen (TODO 13). De kern zet elke kleur als hex in de SVG; zo werkt
 * hij in Dash, als PNG en op een pagina zonder eigen CSS. Een site met donkere modus, een
 * thema per site of geforceerde kleuren wil de kleuren zelf zetten. Met `kleurKlassen` krijgt
 * in `web` elk gekleurd element daarom ook een klasse naar zijn rol:
 *
 *   <path d="…" fill="#3e6fef" class="kern-vul-r1"/>
 *   <line … stroke="#c9c9c9" class="kern-rand-lijn"/>
 *
 * Een regel in de CSS van de site wint van het fill-attribuut, dus de site zet de kleur met
 * een klasse en een eigen variabele; zonder die CSS blijft de hex staan. Geen `style`-
 * attributen: een strikt beveiligingsbeleid (Mycel) weigert die. `kleurCss` geeft de regels
 * voor alle rollen, als een site de variabelen van de galerij gebruikt.
 *
 * Hoe de rol door de tekenaars reist: de context geeft in dat geval kleuren als `#hex|rol`
 * mee in plaats van `#hex`. `elementen` (element.ts) haalt de rol eraf en maakt er de klasse
 * van; `meng` mengt de hex en houdt beide rollen bij. Dash en PNG krijgen nooit een rol.
 */
import type { Tokens } from '../huisstijlen.js';
import { KLEUREN, type Kleur } from '../model.js';

/** Een rol: de vlakken en lijnen van de huisstijl, en de kleurplekken uit het model. */
export type KleurRol = 'vlak' | 'inkt' | 'gedempt' | 'lijn' | 'raster' | Kleur;
export const KLEUR_ROLLEN: readonly KleurRol[] = [
  'vlak',
  'inkt',
  'gedempt',
  'lijn',
  'raster',
  ...KLEUREN,
];

/** Hoeveel van de kleur de grond van een gestreepte staaf heeft; de rest is het vlak. */
export const LICHT = 0.35;

/** Een kleur met zijn rol erbij, zoals de tekenaars hem doorgeven. */
export const metRol = (hex: string, rol: string) => `${hex}|${rol}`;

/** Hex en rol uit een kleur die door de tekenaars ging; een gewone hex heeft geen rol. */
export function splits(kleur: string): { hex: string; rol: string | null } {
  const i = kleur.indexOf('|');
  return i < 0 ? { hex: kleur, rol: null } : { hex: kleur.slice(0, i), rol: kleur.slice(i + 1) };
}

/** De rol van een mengsel: `r1-35-vlak` is 35% van r1, de rest vlak. */
export const mengRol = (a: string, b: string, deel: number) =>
  `${a}-${Math.round(deel * 100)}-${b}`;

/** De klasse bij een rol, voor de vulling of de rand. */
export const kleurKlasse = (attribuut: 'fill' | 'stroke', rol: string) =>
  `kern-${attribuut === 'fill' ? 'vul' : 'rand'}-${rol}`;

/** De tokens met bij elke kleur zijn rol: de kleuren die de context in `web` met klassen meegeeft. */
export function metRollen(t: Tokens): Tokens {
  const kleuren = Object.fromEntries(KLEUREN.map((k) => [k, metRol(t.kleuren[k], k)])) as Record<
    Kleur,
    string
  >;
  return {
    ...t,
    vlak: metRol(t.vlak, 'vlak'),
    inkt: metRol(t.inkt, 'inkt'),
    gedempt: metRol(t.gedempt, 'gedempt'),
    lijn: metRol(t.lijn, 'lijn'),
    raster: metRol(t.raster, 'raster'),
    kleuren,
  };
}

const REEKS: Partial<Record<KleurRol, string>> = {
  r1: '--reeks-1',
  r2: '--reeks-2',
  r3: '--reeks-3',
};

/** De variabele bij een rol: dezelfde namen als `tokensCss` in de galerij. */
export const standaardVariabele = (rol: KleurRol) => REEKS[rol] ?? `--${rol}`;

/** De hex van een rol in een set tokens. */
export const tokenKleur = (t: Tokens, rol: KleurRol): string =>
  (KLEUREN as readonly string[]).includes(rol)
    ? t.kleuren[rol as Kleur]
    : t[rol as Exclude<KleurRol, Kleur>];

/**
 * De CSS die de klassen aan variabelen koppelt, voor elke rol en elk mengsel dat de kern
 * maakt. Zet de site een variabele niet, dan valt de regel terug op `terugval` (de tokens
 * van de site); zonder terugval krijgt het element dan de kleur van zijn ouder, meestal
 * zwart. Geef dus alle variabelen, of de tokens als terugval. Voorbeeld voor donkere modus: zet in `@media (prefers-color-scheme: dark)`
 * andere waarden voor --vlak, --inkt en de reeksen.
 */
export function kleurCss({
  variabele = standaardVariabele,
  terugval,
}: {
  variabele?: (rol: KleurRol) => string;
  terugval?: Tokens;
} = {}): string {
  const v = (rol: KleurRol) =>
    `var(${variabele(rol)}${terugval ? `, ${tokenKleur(terugval, rol)}` : ''})`;
  const regels: string[] = [];
  for (const rol of KLEUR_ROLLEN) {
    regels.push(`.${kleurKlasse('fill', rol)} { fill: ${v(rol)}; }`);
    regels.push(`.${kleurKlasse('stroke', rol)} { stroke: ${v(rol)}; }`);
    const licht = mengRol(rol, 'vlak', LICHT);
    regels.push(
      `.${kleurKlasse('fill', licht)} { fill: color-mix(in srgb, ${v(rol)} ${Math.round(LICHT * 100)}%, ${v('vlak')}); }`
    );
  }
  return regels.join('\n');
}

// Copied from datavis 07aee57 src/lib/huisstijlen.ts. Change it there and copy again (packages/chart/README.md).
/**
 * De drie huisstijlen. Hier staan de kleuren, letters en hoeken zelf (`tokens`): de kern
 * zet ze als kleur in de SVG, want een SVG in Dash of als PNG kan geen CSS-variabele lezen,
 * en de galerij maakt er met `tokensCss()` de variabelen van op `[data-huisstijl]`. Eén
 * bron, twee vormen.
 *
 * Elk categorisch palet is getoetst met de validator van de dataviz-skill (lichtheid,
 * verzadiging, kleurenblindheid, onderscheid, contrast); de uitkomst staat per huisstijl in
 * `toets`.
 *
 * --rest is het grijs voor wat niet de boodschap is (lokaal en geen kant bij Tegenmacht,
 * het midden van een balans). --accent is het ene ding dat moet opvallen.
 */
import { KLEUREN, type Kleur } from './model.js';

export type HuisstijlId = 'ciiic' | 'tegenmacht' | 'vers-beton';

export interface Tokens {
  schema: 'light' | 'dark';
  vlak: string;
  inkt: string;
  gedempt: string;
  lijn: string;
  raster: string;
  /** De kleurplekken uit het model: drie reeksen, het grijs en het accent. */
  kleuren: Record<Kleur, string>;
  /** CSS-letterstapels; de eerste is de huisletter. */
  letterKop: string;
  letterTekst: string;
  gewichtKop: number;
  hoekData: number;
  hoekVlak: number;
  /**
   * Gemiddelde tekenbreedte in em, om tekst te schatten waar de kern geen letter heeft om
   * te meten (in de browser, in Dash). Ruim genomen: liever lucht dan overlap.
   */
  breedteKop: number;
  breedteTekst: number;
}

export interface Huisstijl {
  id: HuisstijlId;
  naam: string;
  oppervlak: 'licht' | 'donker';
  letters: string;
  /** Waar de kleuren vandaan komen. */
  herkomst: string;
  /** Wat de paletvalidator ervan zei, en waarom een afwijking zo blijft. */
  toets: string;
  tokens: Tokens;
}

export const HUISSTIJLEN: readonly Huisstijl[] = [
  {
    id: 'ciiic',
    naam: 'CIIIC',
    oppervlak: 'donker',
    letters: 'GT America Extended voor koppen en cijfers, Inter voor tekst',
    herkomst:
      'Mat zwart en lime uit ciiic-design (ciiic-tokens.css); indigo en roze uit de grafieken van de chatbot (ciiic-mcp), waar ze een regeling kleuren.',
    toets:
      'Onderscheid, kleurenblindheid en contrast slagen op het donkere vlak. Lime valt boven de lichtheidsband: bewust, want lime is bij CIIIC het accent en hoort het ene ding te zijn dat je ziet.',
    tokens: {
      schema: 'dark',
      vlak: '#141414',
      inkt: '#f2f4f3',
      gedempt: '#a9b3af',
      lijn: '#3b403e',
      raster: '#2a2e2c',
      kleuren: { r1: '#dbff00', r2: '#7c7ff2', r3: '#f43f5e', rest: '#6b6b66', accent: '#dbff00' },
      letterKop: "'GT America Extended', 'Inter', system-ui, sans-serif",
      letterTekst: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
      gewichtKop: 700,
      hoekData: 2,
      hoekVlak: 8,
      breedteKop: 0.74,
      breedteTekst: 0.56,
    },
  },
  {
    id: 'tegenmacht',
    naam: 'Tegenmacht',
    oppervlak: 'licht',
    letters: 'Gottak voor koppen en cijfers, Nudica voor tekst',
    herkomst:
      'De kanten uit Tafelmonitor (tegenmacht-gasten, stijl.css): blauw, rood en geel, grijs voor de rest. Cyaan is daar de huisstijl, blauw is data.',
    toets:
      'Alles slaagt; geel haalt op wit geen 3:1. Daarom staat het getal altijd in tekst naast de vorm, en de tabel eronder.',
    tokens: {
      schema: 'light',
      vlak: '#ffffff',
      inkt: '#111111',
      gedempt: '#444444',
      lijn: '#c9c9c9',
      raster: '#e3e3e3',
      kleuren: { r1: '#3e6fef', r2: '#e23b2e', r3: '#d9a400', rest: '#9a9a9a', accent: '#3e6fef' },
      letterKop: "Gottak, 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
      letterTekst: "Nudica, system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', sans-serif",
      gewichtKop: 700,
      hoekData: 4,
      hoekVlak: 0,
      breedteKop: 0.56,
      breedteTekst: 0.56,
    },
  },
  {
    id: 'vers-beton',
    naam: 'Vers Beton',
    oppervlak: 'licht',
    letters: 'Figtree voor koppen en cijfers, de systeemletter voor tekst',
    herkomst:
      'Het signaalrood en de datakleur van vers-beton-maps (layout.css), de datakleur iets verzadigder gemaakt; groenblauw als derde.',
    toets:
      'Alles slaagt, ook contrast. De oorspronkelijke datakleur (#456485) las als grijs; #3a6db0 is dezelfde toon met genoeg kleur.',
    tokens: {
      schema: 'light',
      vlak: '#ffffff',
      inkt: '#1e2022',
      gedempt: '#646b73',
      lijn: '#dde2e8',
      raster: '#eef1f4',
      kleuren: { r1: '#3a6db0', r2: '#d7263d', r3: '#2a9d8f', rest: '#a3aab2', accent: '#d7263d' },
      letterKop: 'Figtree, system-ui, sans-serif',
      letterTekst: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      gewichtKop: 700,
      hoekData: 2,
      hoekVlak: 4,
      breedteKop: 0.6,
      breedteTekst: 0.56,
    },
  },
];

export const huisstijl = (id: string) => HUISSTIJLEN.find((h) => h.id === id);

/** De huisstijl bij een id; gooit bij een onbekende. */
export function huisstijlVan(id: HuisstijlId): Huisstijl {
  const h = huisstijl(id);
  if (!h) throw new Error(`Onbekende huisstijl "${id}".`);
  return h;
}

/**
 * Waarin de kern tekent: een van de vaste huisstijlen bij naam, of de tokens van een site
 * zelf (TODO 13: Mycel geeft per site zijn thema mee, voor licht en donker apart).
 */
export type Stijl = HuisstijlId | Tokens;

/** De id van een vaste huisstijl; `undefined` bij eigen tokens. */
export const stijlId = (stijl: Stijl): HuisstijlId | undefined =>
  typeof stijl === 'string' ? stijl : undefined;

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * De tokens bij een stijl. Eigen tokens worden eerst getoetst: elke kleur als #rrggbb, want
 * Dash neemt alleen hex aan en de gestreepte referentie mengt de kleur met het vlak.
 */
export function tokensVan(stijl: Stijl): Tokens {
  if (typeof stijl === 'string') return huisstijlVan(stijl).tokens;
  const kleuren: [string, unknown][] = [
    ...(['vlak', 'inkt', 'gedempt', 'lijn', 'raster'] as const).map(
      (k) => [k, stijl[k]] as [string, unknown]
    ),
    ...KLEUREN.map((k) => [`kleuren.${k}`, stijl.kleuren?.[k]] as [string, unknown]),
  ];
  for (const [naam, w] of kleuren)
    if (typeof w !== 'string' || !HEX.test(w))
      throw new Error(`Tokens: "${naam}" is geen kleur als #rrggbb (${JSON.stringify(w)}).`);
  for (const naam of ['gewichtKop', 'hoekData', 'hoekVlak', 'breedteKop', 'breedteTekst'] as const)
    if (!Number.isFinite(stijl[naam]) || stijl[naam] < 0)
      throw new Error(`Tokens: "${naam}" is geen getal van nul of meer.`);
  return stijl;
}

/**
 * De tokens als CSS-variabelen per `[data-huisstijl]`, voor HTML rond de grafiek (titel,
 * legenda, tabel). De rolnamen zijn die van grafiek.css: --vlak, --inkt, --reeks-1 ...
 */
export function tokensCss(): string {
  return HUISSTIJLEN.map(({ id, tokens: t }) =>
    [
      `[data-huisstijl='${id}'] {`,
      `  --schema: ${t.schema};`,
      `  --vlak: ${t.vlak};`,
      `  --inkt: ${t.inkt};`,
      `  --gedempt: ${t.gedempt};`,
      `  --lijn: ${t.lijn};`,
      `  --raster: ${t.raster};`,
      `  --reeks-1: ${t.kleuren.r1};`,
      `  --reeks-2: ${t.kleuren.r2};`,
      `  --reeks-3: ${t.kleuren.r3};`,
      `  --rest: ${t.kleuren.rest};`,
      `  --accent: ${t.kleuren.accent};`,
      `  --letter-kop: ${t.letterKop};`,
      `  --letter-tekst: ${t.letterTekst};`,
      `  --gewicht-kop: ${t.gewichtKop};`,
      `  --hoek-data: ${t.hoekData}px;`,
      `  --hoek-vlak: ${t.hoekVlak}px;`,
      `}`,
    ].join('\n')
  ).join('\n');
}

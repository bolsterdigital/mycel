// A tenant's theme as validated values (ADR 013 rule 1): colours per role pair, a closed font
// catalogue and bounded numbers, never CSS. Two schemas share one check: `ThemeInput` is the
// structure (shape, ranges, closed sets) that `site.theme.check` accepts so an editor can explain a
// contrast failure, and `Theme` is what every later write parses, which also refuses a theme
// whose contrast fails. The mapping to CSS custom properties belongs to the renderer (#8c,
// `apps/web/src/lib/theme`); nothing here knows CSS.
//
// Both palettes are explicit and complete: whoever changes colours sends light and dark, so no
// unrelated dark default lands on top of a brand's own light design. Rejected: deriving dark mode
// from light (a computed palette nobody chose, which then fails contrast in ways no editor can
// fix in one field), and accepting font names or URLs (fonts are a product catalogue the
// renderer self-hosts).

import { z } from 'zod';
import { FONT_KEYS, type FontKey } from './fonts.js';

export const THEME_VERSION = 1;

export const HEADING_WEIGHTS = [400, 500, 600, 700, 800] as const;

/** Where the first letter of the body is a drop cap in the accent colour (#86); a site choice. */
export const DROP_CAPS = ['articles', 'off'] as const;
export type DropCap = (typeof DROP_CAPS)[number];

/**
 * Whether a click from page to page cross-fades with the header and footer standing still (MY-269,
 * cross-document view transitions). On by default, off per site (Jaap 2026-11-22); the reader's
 * reduced-motion setting always wins. A closed choice like `dropCap`, so the admin offers On/Off.
 */
export const PAGE_TRANSITION_CHOICES = ['on', 'off'] as const;
export type PageTransitions = (typeof PAGE_TRANSITION_CHOICES)[number];

/**
 * The face of captions and credits: the body font, or the system's monospace (a house style that
 * sets its photo captions like a typewriter). A closed choice, so `body` renders exactly as before.
 * Rejected: a self-hosted monospace file (a licence and a catalogue entry for one small line of
 * text) and a free font name (ADR 013 rule 1 accepts values, never CSS).
 */
export const CAPTION_FONTS = ['body', 'mono'] as const;
export type CaptionFont = (typeof CAPTION_FONTS)[number];

/**
 * How headings, card titles and buttons are set (MY-283): as written, or in capitals with a little
 * extra letter spacing, as BIJ1's house style does. The renderer transforms the case in CSS, so the
 * text itself and its accessible name stay as the editor wrote them. A closed choice, so `normal`
 * renders exactly as before. Rejected: a free letter-spacing value (one more slider for a pairing
 * that only works one way) and uppercasing the stored text (a screen reader spells it out).
 */
export const HEADING_CASES = ['normal', 'upper'] as const;
export type HeadingCase = (typeof HEADING_CASES)[number];

/** Public buttons may use the surface radius or a pill without rounding the surfaces. */
export const BUTTON_SHAPES = ['theme', 'pill'] as const;
export type ButtonShape = (typeof BUTTON_SHAPES)[number];

/**
 * How an article card stands on the page (overview, read more, an author's articles): on the
 * surface pair, on the page with a line around it, without a frame (the image with the theme's
 * corners, the text under it), or on the primary pair. Role references, never colours, so every
 * choice keeps the contrast `checkTheme` measured. A closed choice, so `surface` renders the
 * card as before. Rejected: free card colours (a pair nobody checked) and a style per overview
 * block (a site would show two kinds of article card).
 */
export const CARD_STYLES = ['surface', 'outline', 'plain', 'primary'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

/**
 * The shape of an article card's image area. A site whose images are video stills with their
 * title drawn in (16:9) loses that text in a 3:2 crop. Closed, so every card of a site has one
 * shape. Rejected: the image's own ratio per card (a row of unequal heights) and a free ratio.
 */
export const CARD_IMAGES = ['3:2', '16:9'] as const;
export type CardImage = (typeof CARD_IMAGES)[number];

/**
 * How an article card answers the pointer and the keyboard focus. In `fill`, `line` and
 * `image` the image zooms in a little inside its frame; what else happens differs: the panel turns
 * to the primary pair, it stays and gets a line around it, or it stays and its title is marked.
 * `still` is `fill` without the zoom, for images with text up to their edges. Closed, so every
 * answer names checked pairs. The admin has no field for it: whoever makes the site sets it through
 * `site.theme.update`, a preset or a recipe.
 * Rejected: a darker or lighter image (the effect depends on the photo), zooming out (crops every
 * image all the time) and a free zoom factor.
 */
export const CARD_HOVERS = ['fill', 'line', 'image', 'still'] as const;
export type CardHover = (typeof CARD_HOVERS)[number];

/** The role pairs of a palette: each a foreground on its background. */
export const THEME_ROLES = ['body', 'surface', 'primary', 'accent', 'muted', 'warning'] as const;

/**
 * The role pair the site header and the site footer stand in (MY-266), each chosen on its own; the
 * default is `primary` for both, as on a Dreamkit site. Only roles a header can stand in: the
 * contrast check already holds their text at 4.5:1 and the focus indicator at 3:1 on their
 * background, while `muted` and `warning` are pairs meant for something else. Rejected: free
 * header and footer colours, which need a new pair per palette, its own focus check and its own
 * editor field per mode, while a role reference cannot fall below AA. A site that provably needs a
 * colour outside its roles is a later extension.
 */
export const CHROME_ROLES = ['body', 'surface', 'primary', 'accent'] as const;
export type ChromeRole = (typeof CHROME_ROLES)[number];

export const THEME_MODES = ['light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Bounded numbers: px-equivalents and factors the renderer turns into rem and ch. */
export const THEME_RANGES = {
  baseSize: { min: 16, max: 22, default: 18 },
  scaleRatio: { min: 1.125, max: 1.5, default: 1.25 },
  measure: { min: 45, max: 85, default: 65 },
  radius: { min: 0, max: 24, default: 4 },
  density: { min: 0.8, max: 1.3, default: 1 },
} as const;
type RangeName = keyof typeof THEME_RANGES;

const notAllowed = { error: 'theme.value.not-allowed' };
const unknownKey = {
  error: (issue: { code: string }) =>
    issue.code === 'unrecognized_keys' ? 'theme.key.unknown' : undefined,
};

/** An opaque sRGB colour; no alpha, names, functions or CSS expressions. */
export const ThemeColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'theme.color.invalid');

const RolePair = z.object({ foreground: ThemeColor, background: ThemeColor }, unknownKey).strict();

export const CAMPAIGN_THEME_ROLES = ['campaignForm', 'campaignProgress'] as const;

/** The optional pairs of one large panel each. */
export const PANEL_THEME_ROLES = ['leadStory', 'splitHeader'] as const;

/** At most as many accents as an action row has cards; one is a row in one colour. */
export const CARD_ACCENTS_MAX = 4;

export const Palette = z
  .object(
    {
      body: RolePair,
      surface: RolePair,
      primary: RolePair,
      accent: RolePair,
      muted: RolePair,
      warning: RolePair,
      ctaHighlight: RolePair.optional(),
      campaignForm: RolePair.optional(),
      campaignProgress: RolePair.optional(),
      campaignProgressFill: ThemeColor.optional(),
      /**
       * Headings and card titles on body and surface; absent, a heading is in the text
       * colour of whatever it stands on. On any other background it always is, like a link.
       * Rejected: a colour per heading level (nobody asked, and six pairs to check).
       */
      heading: ThemeColor.optional(),
      /**
       * The large story of an editorial opening and the panel of a split page header,
       * each as a pair of its own, so a site can set one dark while its cards stay light. Absent,
       * the story is a card like the others (`cardStyle`) and the panel is `accent`. Rejected: a
       * reference to a role, as the site header has (`chrome`): a site whose roles are all light
       * had to darken one, and everything else in that role with it.
       */
      leadStory: RolePair.optional(),
      splitHeader: RolePair.optional(),
      /** Link text on body and surface; links in running text stay underlined (#8c). */
      link: ThemeColor,
      /** The focus indicator on every role background. */
      focus: ThemeColor,
      /**
       * The colours an action row walks through, card by card (Dreamkit
       * `action_card_accents`): the background is the bar and the filled card, the foreground the
       * text on that card. Absent, a bar takes `accent` and a filled card `primary`, as before.
       * The site chooses them, never the editor of a page. Rejected: one colour per card in the
       * block (a page decision no site-wide change can reach) and deriving a walk from the roles
       * (colours nobody chose).
       */
      cardAccents: z
        .array(RolePair)
        .min(1, notAllowed)
        .max(CARD_ACCENTS_MAX, notAllowed)
        .optional(),
      /**
       * The chart block's colours (MY-324): three series, the grey for the rest and the accent,
       * each on the page. Every one is optional; an absent one is derived from the roles above
       * (`chartColours` in `chart-palette.ts`), and a chosen one must pass the palette check.
       * Rejected: one chart palette for both modes (a series that reads on white vanishes on a
       * dark page) and the colours per chart (a site's charts would not look like one family).
       */
      chart: z
        .object(
          {
            series1: ThemeColor.optional(),
            series2: ThemeColor.optional(),
            series3: ThemeColor.optional(),
            rest: ThemeColor.optional(),
            accent: ThemeColor.optional(),
          },
          unknownKey
        )
        .strict()
        .optional(),
    },
    unknownKey
  )
  .strict();
export type Palette = z.infer<typeof Palette>;

const range = (name: RangeName) =>
  z
    .number({
      error: (issue) =>
        issue.input === Infinity || issue.input === -Infinity
          ? 'theme.value.out-of-range'
          : 'theme.value.not-allowed',
    })
    .min(THEME_RANGES[name].min, 'theme.value.out-of-range')
    .max(THEME_RANGES[name].max, 'theme.value.out-of-range');

const HeadingWeight = z.union(
  HEADING_WEIGHTS.map((w) => z.literal(w)) as unknown as [
    z.ZodLiteral<400>,
    z.ZodLiteral<500>,
    z.ZodLiteral<600>,
    z.ZodLiteral<700>,
    z.ZodLiteral<800>,
  ],
  notAllowed
);

/** The structure of a theme; absent values take the defaults in `resolveTheme`. */
export const ThemeInput = z
  .object(
    {
      version: z.literal(THEME_VERSION, notAllowed).default(THEME_VERSION),
      palettes: z.object({ light: Palette, dark: Palette }, unknownKey).strict().optional(),
      /** Catalogue keys (`theme/fonts.ts`); every font has 400 and 700, so each can be the body. */
      headingFont: z.enum(FONT_KEYS, notAllowed).optional(),
      bodyFont: z.enum(FONT_KEYS, notAllowed).optional(),
      baseSize: range('baseSize').optional(),
      scaleRatio: range('scaleRatio').optional(),
      measure: range('measure').optional(),
      radius: range('radius').optional(),
      density: range('density').optional(),
      headingWeight: HeadingWeight.optional(),
      dropCap: z.enum(DROP_CAPS, notAllowed).optional(),
      pageTransitions: z.enum(PAGE_TRANSITION_CHOICES, notAllowed).optional(),
      captionFont: z.enum(CAPTION_FONTS, notAllowed).optional(),
      headingCase: z.enum(HEADING_CASES, notAllowed).optional(),
      buttonShape: z.enum(BUTTON_SHAPES, notAllowed).optional(),
      cardStyle: z.enum(CARD_STYLES, notAllowed).optional(),
      cardImage: z.enum(CARD_IMAGES, notAllowed).optional(),
      cardHover: z.enum(CARD_HOVERS, notAllowed).optional(),
      /** Header and footer each in one of `CHROME_ROLES`; an absent one is `primary`. */
      chrome: z
        .object(
          {
            header: z.enum(CHROME_ROLES, notAllowed).optional(),
            footer: z.enum(CHROME_ROLES, notAllowed).optional(),
          },
          unknownKey
        )
        .strict()
        .optional(),
    },
    unknownKey
  )
  .strict();
export type ThemeInput = z.infer<typeof ThemeInput>;

/** Every value explicit: what the renderer applies and a theme write stores. */
export interface ResolvedTheme {
  version: typeof THEME_VERSION;
  palettes: Record<ThemeMode, Palette>;
  headingFont: FontKey;
  bodyFont: FontKey;
  baseSize: number;
  scaleRatio: number;
  measure: number;
  radius: number;
  density: number;
  headingWeight: (typeof HEADING_WEIGHTS)[number];
  dropCap: DropCap;
  pageTransitions: PageTransitions;
  captionFont: CaptionFont;
  headingCase: HeadingCase;
  buttonShape: ButtonShape;
  cardStyle: CardStyle;
  cardImage: CardImage;
  cardHover: CardHover;
  chrome: { header: ChromeRole; footer: ChromeRole };
}

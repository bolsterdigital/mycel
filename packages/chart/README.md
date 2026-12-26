# @mycel/chart

Charts as SVG text, from a type, a small table, a title, a source and a site's tokens. No free chart builder: each type has a fixed shape, reads its table one fixed way, and the table always stands under the chart as its text alternative. No DOM, no Node, no framework and no dependencies, so the core can check a chart and any front can draw one.

## Source

`src/datavis/` is a copy of the chart core of **datavis commit `b232c42`** (`src/lib/`, without its tests and its gallery), the owner's shared data-visualisation layer, which he wrote and copied here under this repository's licence (AGPL-3.0-only). The copy keeps datavis' Dutch names and comments. Two mechanical differences only: a first line naming the commit and the source path, and `.js` on relative imports, which Node's ESM resolution needs.

Mycel's changes inside the copy: none. `tsconfig.json` compiles the package without `exactOptionalPropertyTypes`, which the copy does not follow.

## Layout

| Path           | What                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/check.ts` | `@mycel/chart/check`: the chart in English (`ChartSpec`), the six types, the colour slots, `CHART_SHAPES`, `seriesOf` and `checkChart`, plus `chartLanguage` and `cellText`, which word a cell as the table under the chart does (the mail shows the table without the drawing). Reaches the model, the rules and the words, never the drawing. The core imports only this (ADR 001, amendment of 2026-12-10). |
| `src/index.ts` | `@mycel/chart`: `figureHtml`, `chartSvg`, `tableHtml`, `summary`, `colourCss`, the still images' `frameSvg` and `mailSvg`, `altText`, and the site's `ChartTokens`.                                                                                                                                                                                                                                            |
| `src/datavis/` | the copy; never edited here                                                                                                                                                                                                                                                                                                                                                                                    |
| `scripts/`     | `sync-from-datavis.mjs`, which writes and checks the copy                                                                                                                                                                                                                                                                                                                                                      |

The six types: `key-figures` (kerncijfers), `bars` (staven), `balance` (balans), `line` (lijn), `ranking` (ranglijst), `waffle` (wafel). datavis models three more (stippenveld, kalender, tafel) that its core does not draw; they are not offered.

## Using it

A spec is one chart in one language. `checkChart(spec)` lists everything that does not fit, row by row, as issues with an English `code` (`columns`, `rows`, `empty`, `not-a-number`, `not-a-date`, `no-colour`, `show`, `reference`, `annotation`, `type`), the row and column as indexes from 0, and what was there. A front words an issue from its code in its own catalogue; `sentence` is datavis' Dutch message, for developers.

`figureHtml(spec, { tokens, language, colourClasses })` returns a `<figure>` with the title, the drawing twice (560 and 300 pixels wide), the table in a `<details>`, the note and the source. Which drawing shows is the site's CSS, by the width of the figure's container in `em` so that 200% text counts as narrow:

```css
.grafiek {
  container: grafiek / inline-size;
}
.kern-smal {
  display: none;
}
@container grafiek (max-width: 35em) {
  .kern-breed {
    display: none;
  }
  .kern-smal {
    display: block;
  }
}
```

With `colourClasses: true` every coloured element also carries a class by its role (`fill="#3e6fef" class="kern-vul-r1"`). `colourCss({ variable, fallback })` returns the rules that tie those classes to CSS variables (default `--chart-surface`, `--chart-series-1`, ...), so a site sets its chart colours for light, dark and forced colours in CSS, and the hex stays as the fallback. Nothing writes a `style` attribute.

`language` is `nl` or `en`: numbers (1.284 or 1,284), months, dates and the fixed phrases (the table toggle, the summary in `<desc>`, the notes under waffle and ranking). The title, source, note and table text arrive as the caller gives them: the editor translates those per locale.

`frameSvg(spec, { tokens, language, fonts, logo, wordmark })` returns the chart as a still image for a link preview: one SVG of 1200 × 630, with the title above and the note, source and logo below. `mailSvg(spec, { tokens, language, fonts })` returns the drawing alone for a mail, which words the title, note and source itself: 428 units wide (408 for a ranking and a waffle) and as high as the chart needs, so its smallest letters are at least 12 px at 552 px and 9 px at 326, the width on a phone of 390. For both, `fonts` gives an outline and a width per character, so every line is a path and a rasteriser needs no font; `packages/media-sharp` makes the PNG (`ImageProcessor.chartImage`). `altText(spec, language)` is the text beside such an image: title, the chart in one sentence, source.

## Updating

A change Mycel needs in the drawing goes to datavis first; it comes back with the next copy.

```sh
node packages/chart/scripts/sync-from-datavis.mjs <datavis checkout> <commit>   # write the copy
node packages/chart/scripts/sync-from-datavis.mjs <datavis checkout> --check    # prove it
```

Then update the commit in § Source, run the package tests (`npx vitest run --project packages packages/chart`) and say in the change what moved. A third language is a block in `WOORDEN` (`datavis/taal.ts`): add it in datavis, not here.

## Words of the copy

| datavis                 | here                   |
| ----------------------- | ---------------------- |
| grafiek, tabel          | chart, table           |
| kolommen, rijen, cel    | columns, rows, cell    |
| titel, bron, noot       | title, source, note    |
| kleuren, kleurplek      | colours, slot          |
| r1, r2, r3, rest        | series-1 to 3, rest    |
| huisstijl, tokens       | style, `ChartTokens`   |
| vlak, inkt, gedempt     | surface, ink, muted    |
| lijn, raster            | line, grid             |
| toets, melding          | `checkChart`, issue    |
| VORM                    | `CHART_SHAPES`         |
| taal                    | language               |
| toon, referentie        | show, reference        |
| aantekening, alsAandeel | annotation, share      |
| figuur, tekening, kader | figure, drawing, frame |

// Read identity from Lighthouse's own measured document. A separate Playwright probe could
// pass while Lighthouse measures a login page. This artifact adds no scoring category.
import { Gatherer as BaseGatherer, Audit } from 'lighthouse';

// A populated content list is a row per item in the admin table. The old `.content-list li`
// matched nothing once the list became a table, so every list cell failed as `empty-list`;
// gatherer.test.mjs ties this selector to the page markup so it cannot drift silently again.
export const POPULATED_ROW = '#content-table tbody tr[id^="item-"]';
/** One result of the site search, the populated size the search route declares (`minResults`). */
export const SEARCH_RESULT = '.search-results > li';

export class IdentityGatherer extends BaseGatherer {
  meta = { supportedModes: ['navigation'] };
  constructor(cookie) {
    super();
    this.cookie = cookie;
  }
  async startInstrumentation({ driver }) {
    if (this.cookie)
      await driver.defaultSession.sendCommand('Network.setCookie', {
        name: this.cookie.name,
        value: this.cookie.value,
        domain: 'localhost',
        path: '/admin',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      });
  }
  async getArtifact({ driver }) {
    return driver.executionContext.evaluate(
      async (populatedRow, searchResult) => {
        await document.fonts.ready;
        const main = document.querySelector('main');
        const has = (selector) => Boolean(main?.querySelector(selector));
        const writer = main?.querySelector('.writing-surface .ProseMirror');
        const text = (element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          const parts = [];
          while (walker.nextNode()) parts.push(walker.currentNode.textContent);
          return parts.join(' ').replace(/\s+/gu, ' ').trim();
        };
        const images = [...(main?.querySelectorAll('img') ?? [])];
        return {
          url: location.href,
          locale: document.documentElement.lang,
          title: document.querySelector('h1')?.textContent?.trim(),
          canonical: document.querySelector('link[rel="canonical"]')?.href,
          noindex: /noindex/i.test(document.querySelector('meta[name="robots"]')?.content ?? ''),
          words: main?.textContent.trim().split(/\s+/u).length ?? 0,
          images: images.length,
          // Lazy images below the viewport need not be downloaded yet. Every image's URL is
          // independently checked after the timed navigation, without altering its scores.
          imageUrls: images.map((image) => image.currentSrc || image.src),
          brokenImages: images.some((image) => image.complete && image.naturalWidth === 0),
          fonts: [...document.fonts]
            .filter((font) => font.status === 'loaded')
            .map((f) => f.family)
            .join(','),
          themeStylesheet: Boolean(
            document.querySelector('link[rel="stylesheet"][href*="/_theme/"]')
          ),
          form: has('form[method="post"]'),
          hero: has('.hero'),
          announcement: Boolean(document.querySelector('.site-announcement[data-live] a')),
          wideHeader: has('.wide-article-heading') && has('.wide-article-image img'),
          proseBlocks: main?.querySelectorAll('.rich-text').length ?? 0,
          closingProse: Boolean(
            main?.lastElementChild?.matches('.rich-text') &&
            main.lastElementChild.textContent.trim()
          ),
          h2: has('h2'),
          ul: has('ul'),
          ol: has('ol'),
          quote: has('blockquote'),
          link: has('a[href]'),
          siteName: document.querySelector('.admin-site-name')?.textContent?.trim(),
          authenticated: Boolean(document.querySelector('form[action*="logout"]')),
          populated: has(populatedRow),
          results: main?.querySelectorAll(searchResult).length ?? 0,
          writer: Boolean(writer),
          writerBlocks: [...(writer?.children ?? [])].map((block) => ({
            id: block.getAttribute('data-block-id'),
            type: block.hasAttribute('data-mycel-prose')
              ? 'rich-text'
              : block.getAttribute('data-block-type'),
            ...(block.hasAttribute('data-mycel-prose') ? { text: text(block) } : {}),
          })),
          itemText: main?.textContent.includes('De straat die ruimte maakt'),
        };
      },
      { args: [POPULATED_ROW, SEARCH_RESULT], useIsolation: true }
    );
  }
}

export class IdentityAudit extends Audit {
  static get meta() {
    return {
      id: 'mycel-identity',
      title: 'Mycel measured page identity',
      description: 'Identity is evaluated separately from Lighthouse scores.',
      scoreDisplayMode: 'informative',
      requiredArtifacts: ['MycelIdentity'],
    };
  }
  static audit() {
    return { score: null };
  }
}

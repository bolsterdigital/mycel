// A navigation from about:blank can create a renderer after tracing starts. Its first events,
// including navigationStart, are then intermittently absent. Start with an empty document in
// the measured origin's renderer. Fulfilling only that document locally keeps the target's
// connection, storage and assets cold; a request to an actual same-origin page would warm them.
import puppeteer from 'puppeteer-core';
import lighthouse from 'lighthouse';

export async function measureNavigation(url, flags, config) {
  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${flags.port}`,
    defaultViewport: null,
  });
  try {
    const page = await browser.newPage();
    try {
      const blank = new URL('/_quality/trace-start', url).href;
      await page.setRequestInterception(true);
      const respond = (request) =>
        request.url() === blank
          ? request.respond({
              status: 200,
              headers: {
                'content-type': 'text/html',
                'cross-origin-opener-policy': 'same-origin',
                'referrer-policy': 'no-referrer',
                'cache-control': 'no-store',
              },
              body: '<!doctype html><link rel="icon" href="data:,">',
            })
          : request.abort();
      page.on('request', respond);
      await page.goto(blank);
      await page.setRequestInterception(false);
      page.off('request', respond);
      return await lighthouse(url, { ...flags, skipAboutBlank: true }, config, page);
    } finally {
      await page.close();
    }
  } finally {
    await browser.disconnect();
  }
}

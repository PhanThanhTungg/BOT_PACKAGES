// Usage: STORE_PASSWORD=xxx MAX_PAGES=50 HEADLESS=false node crawler/crawler2.js > out.jsonl
import puppeteer from 'puppeteer';

const ORIGIN = 'https://tung-store-main-plus.myshopify.com';
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 50);
const SKIP = /^\/(cart|checkout|checkouts|account|customer_authentication|password|search|admin|cdn|services|apps)\b/;

const browser = await puppeteer.launch({ headless: process.env.HEADLESS !== 'false' });
const page = await browser.newPage();

try {
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname === '/password') {
    if (!process.env.STORE_PASSWORD) throw new Error('store locked — set STORE_PASSWORD');
    // input sits in a hidden modal on Dawn, so fill + submit the form directly
    await Promise.all([
      page.waitForNavigation(),
      page.$eval('input[type="password"]', (el, pw) => { el.value = pw; el.form.submit(); }, 1),
    ]);
    if (new URL(page.url()).pathname === '/password') throw new Error('login failed — wrong STORE_PASSWORD?');
  }

  const seen = new Set([`${ORIGIN}/`]);
  const queue = [`${ORIGIN}/`];
  let count = 0;
  while (queue.length && count < MAX_PAGES) {
    const url = queue.shift();
    count++;
    try {
      const res = await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
      const links = await page.$$eval('a[href]', (as) => as.map((a) => a.href));
      for (const href of links) {
        const u = new URL(href);
        u.hash = '';
        if (u.origin !== ORIGIN || SKIP.test(u.pathname) || seen.has(u.href)) continue;
        seen.add(u.href);
        queue.push(u.href);
      }
      console.log(JSON.stringify({ url, status: res?.status(), title: await page.title(), links: links.length }));
    } catch (e) {
      console.log(JSON.stringify({ url, error: e.message }));
    }
  }
  console.error(`done: ${count} pages crawled, ${queue.length} left in queue`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}

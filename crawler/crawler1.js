// Usage: node crawler/crawler1.js   (đọc STORE_PASSWORD từ crawler/.env)
import puppeteer from 'puppeteer';

try { process.loadEnvFile(new URL('.env', import.meta.url)); } catch {}

const ORIGIN = 'https://tung-store-main-plus.myshopify.com';
const browser = await puppeteer.launch({ headless: process.env.HEADLESS === 'true' });
const page = await browser.newPage();

page.on('response', async (res) => {
  if (!/tracker/i.test(res.url())) return;
  const body = await res.text().catch((e) => `<no body: ${e.message}>`); // preflight/redirect không có body
  console.log('[track:res]', res.request().method(), res.status(), res.url(), '\n ', body.slice(0, 500)); // ponytail: cắt 500 ký tự vì có file .js
});

try {
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname === '/password') {
    await Promise.all([
      page.waitForNavigation(),
      page.$eval('input[type="password"]', (el, pw) => { el.value = pw; el.form.submit(); }, process.env.STORE_PASSWORD),
    ]);
  }
  console.log(page.url(), await page.title());
  await new Promise((r) => setTimeout(r, 7000)); // ở trang home 4 giây
//   console.log(await page.content()); // HTML sau khi JS đã chạy
} finally {
  await browser.close();
}

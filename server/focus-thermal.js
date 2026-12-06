import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { failure } from './cash-gateway.js';

const focusOrigins = {
  production: 'https://api.focusnfe.com.br',
  homologation: 'https://homologacao.focusnfe.com.br'
};
const assetTypes = new Set(['stylesheet', 'font', 'image']);
const mmPerPixel = 25.4 / 96;

export async function focusThermalPdf(document, environment, width) {
  const url = URL.parse(document ?? '');
  if (!url || url.origin !== focusOrigins[environment] || url.username || url.password ||
    !/^\/arquivos(?:_[\w-]+)?\//.test(url.pathname) || !url.pathname.toLowerCase().endsWith('.html')) {
    throw failure(404, 'O DANFE térmico da Focus ainda não está disponível.');
  }
  try {
    const binary = await chromium.executablePath();
    return await renderThermalHtml(url, width, { executablePath: binary, args: chromium.args, headless: 'shell' });
  } catch {
    throw failure(503, 'Não foi possível preparar o DANFE térmico. O documento original continua disponível.');
  }
}

export async function renderThermalHtml(url, width, launchOptions) {
  const browser = await puppeteer.launch({ ...launchOptions, timeout: 10_000, protocolTimeout: 10_000 });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', request => {
      const target = URL.parse(request.url());
      const allowed = request.isNavigationRequest()
        ? request.frame() === page.mainFrame() && target?.href === url.href
        : assetTypes.has(request.resourceType()) &&
          (target?.origin === url.origin || (request.resourceType() === 'image' && target?.protocol === 'data:'));
      void (allowed ? request.continue() : request.abort()).catch(() => {});
    });
    await page.setViewport({ width: Math.floor(width / mmPerPixel), height: 1 });
    const response = await page.goto(url.href, { waitUntil: 'networkidle0', timeout: 8_000 });
    if (!response?.ok() || !response.headers()['content-type']?.includes('text/html')) throw new Error('DANFE indisponível');
    await page.emulateMediaType('screen');
    await page.addStyleTag({ content: `
      @page { size: auto !important; margin: 0 !important; }
      html, body { margin: 0 !important; min-height: 0 !important; height: auto !important; }
      body { box-sizing: border-box; padding: 2mm !important; }
    ` });
    const height = await page.evaluate(() => {
      if (!document.body.textContent.trim() || [...document.images].some(image => !image.naturalWidth)) {
        throw new Error('DANFE incompleto');
      }
      const available = document.documentElement.clientWidth;
      const content = Math.max(document.body.scrollWidth, document.body.getBoundingClientRect().width);
      if (content > available) document.body.style.setProperty('zoom', String(available / (content + 2)), 'important');
      return Math.max(document.body.getBoundingClientRect().bottom, document.body.scrollHeight * (Number(getComputedStyle(document.body).zoom) || 1));
    });
    if (height < 30 || height > 25_000) throw new Error('Altura inválida');
    return await page.pdf({
      width: `${width}mm`, height: `${Math.ceil(height * mmPerPixel + 1)}mm`,
      displayHeaderFooter: false, printBackground: true, timeout: 8_000
    });
  } finally {
    await browser.close();
  }
}

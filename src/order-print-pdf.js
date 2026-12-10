import { PDFDocument, PrintScaling, StandardFonts, rgb } from 'pdf-lib';
import { money, orderPayments, quantity, subtotal } from './store.js';

const millimeter = 72 / 25.4;
const receiptDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export async function thermalPdf(fiscalFile, order, settings, width, logo, { demo = false, handoff } = {}) {
  const document = await PDFDocument.create();
  const preferences = document.catalog.getOrCreateViewerPreferences();
  preferences.setPrintScaling(PrintScaling.None);
  preferences.setPickTrayByPDFSize(true);
  if (fiscalFile) {
    const fiscal = await PDFDocument.load(fiscalFile, { updateMetadata: false });
    for (const page of await document.copyPages(fiscal, fiscal.getPageIndices())) document.addPage(page);
  }
  if (order) await appendSlip(document, order, settings, width, logo, demo, handoff);
  return document.save();
}

async function appendSlip(combined, order, settings, width, logo, demo, handoff) {
  const regular = await combined.embedFont(StandardFonts.Courier);
  const bold = await combined.embedFont(StandardFonts.CourierBold);
  const paper = width * millimeter;
  const margin = 3 * millimeter;
  const inner = paper - 2 * margin;
  const lines = [];
  const divider = () => lines.push({ height: 7, divider: true });
  function text(value, { font = regular, size = 9, center = false, right = false, indent = 0, amount = '' } = {}) {
    const reserved = amount ? font.widthOfTextAtSize(amount, size) + 6 : 0;
    const max = Math.max(1, Math.floor((inner - indent - reserved) / font.widthOfTextAtSize('M', size)));
    for (const paragraph of String(value).split(/\r?\n/)) {
      const characters = paragraph.replace(/[\u2018\u2019]/g, "'").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, '?').trim();
      let rest = characters;
      while (rest.length > max) {
        const space = rest.lastIndexOf(' ', max);
        const end = space > 0 ? space : max;
        lines.push({ value: rest.slice(0, end), font, size, center, right, indent, height: size + 3 });
        rest = rest.slice(end).trimStart();
      }
      if (rest) lines.push({ value: rest, font, size, center, right, indent, amount, height: size + 3 });
    }
  }

  if (logo) {
    const image = await combined.embedPng(logo);
    const logoWidth = 32 * millimeter;
    const logoHeight = logoWidth * image.height / image.width;
    lines.push({ image, width: logoWidth, logoHeight, height: logoHeight + 4 });
  } else text(settings.name, { font: bold, center: true, size: 14 });
  if (settings.unit) text(settings.unit, { center: true });
  text(demo ? 'COMPROVANTE DEMONSTRATIVO' : handoff ? 'VIA DE COLETA' : 'COMANDA DE COPA', { font: bold, center: true, size: demo ? 9 : 11 });
  if (demo) text('SEM VALOR FISCAL', { font: bold, center: true, size: 11 });
  divider();
  text(`Pedido #${order.id}`, { font: bold, size: 13 });
  text(`Origem ${order.channel === 'PDV' ? 'Balcão' : order.channel}`);
  text(receiptDate.format(new Date(order.created)));
  if (handoff) {
    if (handoff.name) text('Cliente: ' + handoff.name);
    if (handoff.address) text('Entrega: ' + handoff.address);
    if (handoff.code) {
      divider();
      text('Código de coleta', { font: bold, center: true });
      text(handoff.code, { font: bold, center: true, size: 18 });
    }
  }
  for (const item of order.items) {
    divider();
    text(`${item.qty} × ${item.name}`, { font: bold, size: 10 });
    for (const choice of item.choices ?? []) text(`+ ${choice}`, { indent: 5 });
    if (!demo && item.preparation) {
      text('Preparo', { font: bold, indent: 5 });
      text(item.preparation, { indent: 5 });
    }
    text(money(item.qty * item.price), { right: true });
  }
  divider();
  text('Quantidade de itens', { amount: String(quantity(order.items)) });
  if (demo && (order.discount || order.fee)) {
    text('Subtotal', { amount: money(subtotal(order.items)) });
    if (order.discount) text('Desconto', { amount: money(-order.discount) });
    if (order.fee) text('Entrega', { amount: money(order.fee) });
  }
  text('Total do pedido', { amount: money(order.total), font: bold });
  if (demo) {
    divider();
    for (const { method, amount } of orderPayments(order)) text(method, { amount: money(amount) });
    text('Comprovante sem valor fiscal', { center: true, size: 8 });
  } else text(handoff ? 'Via operacional · Sem valor fiscal' : 'Via de preparo · Sem valor fiscal', { center: true, size: 8 });

  const maxPageHeight = 2800;
  let pageLines = [];
  let height = margin * 2;
  function drawPage() {
    const page = combined.addPage([paper, height]);
    let y = height - margin;
    for (const line of pageLines) {
      if (line.divider) page.drawLine({ start: { x: margin, y: y - 2 }, end: { x: paper - margin, y: y - 2 },
        thickness: 0.45, dashArray: [2, 2], color: rgb(0, 0, 0) });
      else if (line.image) page.drawImage(line.image, { x: (paper - line.width) / 2, y: y - line.logoHeight,
        width: line.width, height: line.logoHeight });
      else {
        const textWidth = line.font.widthOfTextAtSize(line.value, line.size);
        const x = line.center ? (paper - textWidth) / 2 : line.right ? paper - margin - textWidth : margin + line.indent;
        page.drawText(line.value, { x, y: y - line.size, font: line.font, size: line.size });
        if (line.amount) page.drawText(line.amount, { x: paper - margin - line.font.widthOfTextAtSize(line.amount, line.size),
          y: y - line.size, font: line.font, size: line.size });
      }
      y -= line.height;
    }
  }
  for (const line of lines) {
    if (height + line.height > maxPageHeight) { drawPage(); pageLines = []; height = margin * 2; }
    pageLines.push(line);
    height += line.height;
  }
  drawPage();
}

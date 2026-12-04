import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { money, quantity } from './store.js';

const millimeter = 72 / 25.4;
const receiptDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export async function fiscalSalePdf(fiscalFile, order, settings, width) {
  const fiscal = await PDFDocument.load(fiscalFile, { updateMetadata: false });
  const combined = await PDFDocument.create();
  for (const page of await combined.copyPages(fiscal, fiscal.getPageIndices())) combined.addPage(page);

  const regular = await combined.embedFont(StandardFonts.Courier);
  const bold = await combined.embedFont(StandardFonts.CourierBold);
  const paper = width * millimeter;
  const margin = 3 * millimeter;
  const inner = paper - 2 * margin;
  const lines = [];
  const divider = () => lines.push({ height: 7, divider: true });
  function text(value, { font = regular, size = 9, center = false, indent = 0 } = {}) {
    const max = Math.max(1, Math.floor((inner - indent) / font.widthOfTextAtSize('M', size)));
    for (const paragraph of String(value).split(/\r?\n/)) {
      const characters = paragraph.replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, '?').trim();
      let rest = characters;
      while (rest.length > max) {
        const space = rest.lastIndexOf(' ', max);
        const end = space > 0 ? space : max;
        lines.push({ value: rest.slice(0, end), font, size, center, indent, height: size + 3 });
        rest = rest.slice(end).trimStart();
      }
      if (rest) lines.push({ value: rest, font, size, center, indent, height: size + 3 });
    }
  }

  text(settings.name, { font: bold, center: true, size: 14 });
  if (settings.unit) text(settings.unit, { center: true });
  text('COMANDA DE COPA', { font: bold, center: true, size: 11 });
  divider();
  text(`Pedido #${order.id}`, { font: bold, size: 13 });
  text('Origem Balcão');
  text(receiptDate.format(new Date(order.created)));
  for (const item of order.items) {
    divider();
    text(`${item.qty} × ${item.name}`, { font: bold, size: 10 });
    for (const choice of item.choices ?? []) text(`+ ${choice}`, { indent: 5 });
    if (item.preparation) {
      text('Preparo', { font: bold, indent: 5 });
      text(item.preparation, { indent: 5 });
    }
    text(money(item.qty * item.price));
  }
  divider();
  text(`Quantidade de itens: ${quantity(order.items)}`);
  text(`Total do pedido: ${money(order.total)}`, { font: bold });
  text('Via de preparo · Sem valor fiscal', { center: true, size: 8 });

  const maxPageHeight = 2800;
  let pageLines = [];
  let height = margin * 2;
  function drawPage() {
    const page = combined.addPage([paper, height]);
    let y = height - margin;
    for (const line of pageLines) {
      if (line.divider) page.drawLine({ start: { x: margin, y: y - 2 }, end: { x: paper - margin, y: y - 2 },
        thickness: 0.45, dashArray: [2, 2], color: rgb(0, 0, 0) });
      else page.drawText(line.value, { x: line.center ? (paper - line.font.widthOfTextAtSize(line.value, line.size)) / 2 : margin + line.indent,
        y: y - line.size, font: line.font, size: line.size });
      y -= line.height;
    }
  }
  for (const line of lines) {
    if (height + line.height > maxPageHeight) { drawPage(); pageLines = []; height = margin * 2; }
    pageLines.push(line);
    height += line.height;
  }
  drawPage();
  return combined.save();
}

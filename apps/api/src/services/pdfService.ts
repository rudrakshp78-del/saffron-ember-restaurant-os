import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { COUNTER_PAYMENT_NOTICE, formatCurrency } from '@restaurant/shared';

export interface InvoicePdfInput {
  invoiceNumber: string;
  generatedAt: string;
  tableNumber: string;
  sessionCode: string;
  paymentStatus: string;
  currencySymbol: string;
  restaurant: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstin: string | null;
  };
  items: Array<{
    description: string;
    quantity: number;
    unitPricePaise: number;
    gstRateBps: number;
    totalPaise: number;
  }>;
  subtotalPaise: number;
  discountPaise: number;
  discountReason?: string | null;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  serviceChargePaise: number;
  grandTotalPaise: number;
  paidPaise: number;
  balancePaise: number;
  payments: Array<{
    paymentMethod: string;
    methodLabel?: string | null;
    amountPaise: number;
    receivedAt: string;
    confirmedByName?: string | null;
  }>;
}

// pdf-lib StandardFonts (WinAnsi) cannot render the ₹ Unicode glyph directly;
// normalize currency symbols cleanly for crisp ASCII/WinAnsi PDF rendering.
function pdfMoney(paise: number, symbol: string): string {
  const safeSymbol = symbol === '₹' ? 'INR ' : `${symbol} `;
  return `${safeSymbol}${(paise / 100).toFixed(2)}`;
}

function sanitizeWinAnsi(text: string): string {
  return text.replace(/₹/g, 'INR ').replace(/[^\x20-\x7E]/g, ' ');
}

export async function generateInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 44;
  const width = page.getWidth() - margin * 2;
  let y = page.getHeight() - 48;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    options: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb> } = {}
  ) => {
    page.drawText(sanitizeWinAnsi(text), {
      x,
      y: yPos,
      size: options.size ?? 10,
      font: options.bold ? fontBold : fontRegular,
      color: options.color ?? rgb(0.11, 0.1, 0.09),
    });
  };

  // Header
  drawText(input.restaurant.name, margin, y, { size: 18, bold: true });
  drawText(input.restaurant.gstin ? 'TAX INVOICE' : 'BILL OF SUPPLY', margin + width - 130, y, {
    size: 13,
    bold: true,
    color: rgb(0.75, 0.3, 0.12),
  });
  y -= 18;
  if (input.restaurant.address) {
    drawText(input.restaurant.address, margin, y, { size: 9, color: rgb(0.35, 0.35, 0.35) });
    y -= 13;
  }
  const contactLine = [
    input.restaurant.phone ? `Tel: ${input.restaurant.phone}` : null,
    input.restaurant.email ? `Email: ${input.restaurant.email}` : null,
    input.restaurant.gstin ? `GSTIN: ${input.restaurant.gstin}` : null,
  ]
    .filter(Boolean)
    .join('  |  ');
  if (contactLine) {
    drawText(contactLine, margin, y, { size: 9, color: rgb(0.35, 0.35, 0.35) });
    y -= 16;
  }

  page.drawLine({
    start: { x: margin, y },
    end: { x: margin + width, y },
    thickness: 1,
    color: rgb(0.85, 0.82, 0.78),
  });
  y -= 18;

  // Invoice metadata row
  drawText(`Invoice No: ${input.invoiceNumber}`, margin, y, { size: 10, bold: true });
  drawText(`Table: ${input.tableNumber} (${input.sessionCode})`, margin + 230, y, { size: 10, bold: true });
  drawText(`Status: ${input.paymentStatus.replace('_', ' ')}`, margin + width - 130, y, {
    size: 10,
    bold: true,
  });
  y -= 15;
  drawText(`Date: ${new Date(input.generatedAt).toLocaleString('en-IN')}`, margin, y, {
    size: 9,
    color: rgb(0.35, 0.35, 0.35),
  });
  y -= 20;

  // Table header
  page.drawRectangle({
    x: margin,
    y: y - 4,
    width,
    height: 20,
    color: rgb(0.95, 0.94, 0.91),
  });
  drawText('Item Description', margin + 6, y + 2, { size: 9, bold: true });
  drawText('Qty', margin + 275, y + 2, { size: 9, bold: true });
  drawText('Rate', margin + 320, y + 2, { size: 9, bold: true });
  drawText('GST', margin + 395, y + 2, { size: 9, bold: true });
  drawText('Line Total', margin + 445, y + 2, { size: 9, bold: true });
  y -= 22;

  for (const item of input.items) {
    if (y < 140) break;
    const desc =
      item.description.length > 46
        ? `${item.description.slice(0, 43)}...`
        : item.description;
    drawText(desc, margin + 6, y, { size: 9 });
    drawText(String(item.quantity), margin + 278, y, { size: 9 });
    drawText(pdfMoney(item.unitPricePaise, input.currencySymbol), margin + 318, y, { size: 9 });
    drawText(`${(item.gstRateBps / 100).toFixed(1)}%`, margin + 395, y, { size: 9 });
    drawText(pdfMoney(item.totalPaise, input.currencySymbol), margin + 445, y, { size: 9 });
    y -= 16;
  }

  y -= 6;
  page.drawLine({
    start: { x: margin, y },
    end: { x: margin + width, y },
    thickness: 0.75,
    color: rgb(0.85, 0.82, 0.78),
  });
  y -= 18;

  const summaryRows: Array<[string, string, boolean?]> = [
    ['Subtotal', pdfMoney(input.subtotalPaise, input.currencySymbol)],
  ];
  if (input.discountPaise > 0) {
    summaryRows.push([
      `Discount${input.discountReason ? ` (${input.discountReason})` : ''}`,
      `- ${pdfMoney(input.discountPaise, input.currencySymbol)}`,
    ]);
  }
  summaryRows.push(['Taxable Amount', pdfMoney(input.taxablePaise, input.currencySymbol)]);
  summaryRows.push(['CGST', pdfMoney(input.cgstPaise, input.currencySymbol)]);
  summaryRows.push(['SGST', pdfMoney(input.sgstPaise, input.currencySymbol)]);
  if (input.serviceChargePaise > 0) {
    summaryRows.push(['Service Charge', pdfMoney(input.serviceChargePaise, input.currencySymbol)]);
  }
  summaryRows.push(['Grand Total', pdfMoney(input.grandTotalPaise, input.currencySymbol), true]);
  summaryRows.push(['Amount Paid (Counter)', pdfMoney(input.paidPaise, input.currencySymbol)]);
  summaryRows.push(['Balance Payable', pdfMoney(input.balancePaise, input.currencySymbol), true]);

  for (const [label, val, bold] of summaryRows) {
    drawText(label, margin + 260, y, { size: bold ? 10.5 : 9.5, bold: Boolean(bold) });
    drawText(val, margin + 430, y, { size: bold ? 10.5 : 9.5, bold: Boolean(bold) });
    y -= bold ? 17 : 14;
  }

  if (input.payments.length > 0) {
    y -= 10;
    drawText('Counter Payment Receipts', margin, y, { size: 10, bold: true });
    y -= 14;
    for (const p of input.payments) {
      const line = `${new Date(p.receivedAt).toLocaleString('en-IN')}  |  ${p.methodLabel || p.paymentMethod}  |  ${pdfMoney(p.amountPaise, input.currencySymbol)}${p.confirmedByName ? `  (Confirmed by ${p.confirmedByName})` : ''}`;
      drawText(line, margin, y, { size: 8.5, color: rgb(0.25, 0.25, 0.25) });
      y -= 13;
    }
  }

  y -= 16;
  if (input.balancePaise > 0) {
    page.drawRectangle({
      x: margin,
      y: y - 6,
      width,
      height: 26,
      color: rgb(0.99, 0.94, 0.88),
    });
    drawText(COUNTER_PAYMENT_NOTICE, margin + 10, y + 3, {
      size: 10,
      bold: true,
      color: rgb(0.7, 0.24, 0.08),
    });
  } else {
    drawText('PAID IN FULL AT COUNTER - THANK YOU FOR DINING WITH US!', margin, y, {
      size: 10,
      bold: true,
      color: rgb(0.08, 0.48, 0.25),
    });
  }

  // Keep reference to formatCurrency used elsewhere cleanly
  void formatCurrency;

  return doc.save();
}

export async function generateOwnerReportPdf(params: {
  restaurantName: string;
  fromDate: string;
  toDate: string;
  currencySymbol: string;
  collectedRevenuePaise: number;
  outstandingAmountPaise: number;
  totalOrders: number;
  cancelledOrders: number;
  averageOrderValuePaise: number;
  totalTaxPaise: number;
  totalDiscountsPaise: number;
  cashCollectedPaise: number;
  upiCollectedPaise: number;
  topDishes: Array<{ name: string; quantity: number; revenuePaise: number }>;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 44;
  let y = page.getHeight() - 50;

  const draw = (text: string, x: number, yPos: number, bold = false, size = 10) => {
    page.drawText(sanitizeWinAnsi(text), {
      x,
      y: yPos,
      size,
      font: bold ? fontBold : fontRegular,
      color: rgb(0.1, 0.1, 0.1),
    });
  };

  draw(`${params.restaurantName} - Financial & Operations Report`, margin, y, true, 15);
  y -= 18;
  draw(`Period: ${params.fromDate} to ${params.toDate}`, margin, y, false, 9.5);
  y -= 24;

  const metrics: Array<[string, string]> = [
    ['Confirmed Revenue Collected (Counter)', pdfMoney(params.collectedRevenuePaise, params.currencySymbol)],
    ['Cash Collections', pdfMoney(params.cashCollectedPaise, params.currencySymbol)],
    ['UPI / GPay / PhonePe Collections', pdfMoney(params.upiCollectedPaise, params.currencySymbol)],
    ['Outstanding Unpaid / Partial Bills', pdfMoney(params.outstandingAmountPaise, params.currencySymbol)],
    ['Total Orders', String(params.totalOrders)],
    ['Cancelled Orders', String(params.cancelledOrders)],
    ['Average Order Value', pdfMoney(params.averageOrderValuePaise, params.currencySymbol)],
    ['Total GST Collected / Billed', pdfMoney(params.totalTaxPaise, params.currencySymbol)],
    ['Total Discounts Applied', pdfMoney(params.totalDiscountsPaise, params.currencySymbol)],
  ];

  for (const [k, v] of metrics) {
    draw(k, margin, y, true, 10);
    draw(v, margin + 320, y, false, 10);
    y -= 18;
  }

  y -= 14;
  draw('Best-Selling Dishes', margin, y, true, 12);
  y -= 18;
  for (const dish of params.topDishes.slice(0, 12)) {
    draw(`${dish.name} (Qty: ${dish.quantity})`, margin, y, false, 9.5);
    draw(pdfMoney(dish.revenuePaise, params.currencySymbol), margin + 320, y, false, 9.5);
    y -= 15;
  }

  return doc.save();
}

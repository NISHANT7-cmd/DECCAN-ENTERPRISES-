import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface PdfBusinessProfile {
  company_name?: string;
  business_type?: string;
  tagline?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstin?: string;
  bank_name?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  bank_branch?: string;
}

function drawBrandedHeader(doc: jsPDF, biz: PdfBusinessProfile, docTitle: string, docNumber: string, docDate: string): number {
  // Primary Blue Top Band
  doc.setFillColor(0, 94, 184);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setFillColor(0, 180, 219);
  doc.rect(0, 34, 210, 2, 'F');

  // Medical D + Cross Vector Mark on White Circle
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, 7, 19, 19, 4, 4, 'F');
  doc.setFillColor(0, 94, 184);
  doc.rect(22, 11, 3, 11, 'F');
  doc.rect(18, 15, 11, 3, 'F');

  // Brand Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(biz.company_name || 'DECCAN ENTERPRISES', 38, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${biz.business_type || 'Surgical Products Wholesaler'} · ${biz.tagline || 'Delivering Quality Healthcare Products with Trust.'}`, 38, 21);
  doc.text(`Phone: ${biz.phone || '+91 91753 59798'}  |  Email: ${biz.email || 'deccanenterprises.in@gmail.com'}`, 38, 27);

  // Document Title Box (Right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(docTitle, 196, 15, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`No: ${docNumber}`, 196, 22, { align: 'right' });
  doc.text(`Date: ${docDate}`, 196, 28, { align: 'right' });

  // Address & GSTIN Bar
  doc.setTextColor(16, 42, 67);
  doc.setFontSize(8.5);
  const addrLines = doc.splitTextToSize(`Address: ${biz.address || 'Chhatrapati Sambhajinagar, Maharashtra – 431010'}`, 130);
  doc.text(addrLines, 14, 43);
  if (biz.gstin) {
    doc.setFont('helvetica', 'bold');
    doc.text(`GSTIN: ${biz.gstin}`, 196, 43, { align: 'right' });
  }
  return 54;
}

export function generateQuotationPdf(
  quotation: Record<string, unknown>,
  items: Array<Record<string, unknown>>,
  biz: PdfBusinessProfile,
): void {
  const doc = new jsPDF();
  const yStart = drawBrandedHeader(
    doc,
    biz,
    'QUOTATION',
    String(quotation['quotation_number'] ?? ''),
    String(quotation['created_at'] ?? '').slice(0, 10),
  );

  doc.setDrawColor(226, 232, 240);
  doc.line(14, yStart - 2, 196, yStart - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Quotation Prepared For:', 14, yStart + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const custName = `${String(quotation['customer_name'] ?? '')}${quotation['organization_name'] ? ` (${String(quotation['organization_name'])})` : ''}`;
  doc.text(custName, 14, yStart + 11);
  if (quotation['billing_address']) {
    const addr = doc.splitTextToSize(String(quotation['billing_address']), 95);
    doc.text(addr, 14, yStart + 16);
  }
  doc.text(`Phone: ${String(quotation['customer_phone'] ?? '—')}`, 14, yStart + 27);
  if (quotation['customer_gstin']) {
    doc.text(`Customer GSTIN: ${String(quotation['customer_gstin'])}`, 14, yStart + 32);
  }

  doc.text(`Valid Until: ${String(quotation['valid_until'] || '15 Days from issue')}`, 196, yStart + 11, { align: 'right' });
  doc.text(`Payment Terms: ${String(quotation['payment_terms'] || 'Net 15 Days')}`, 196, yStart + 17, { align: 'right' });
  doc.text(`Status: ${String(quotation['status'] ?? 'Draft')}`, 196, yStart + 23, { align: 'right' });

  autoTable(doc, {
    startY: yStart + 38,
    head: [['#', 'Product / Description', 'HSN', 'Qty', 'Rate (INR)', 'Disc %', 'GST %', 'Amount (INR)']],
    body: items.map((it, i) => [
      i + 1,
      `${String(it['product_name'])}${it['sku'] ? `\nSKU: ${String(it['sku'])}` : ''}`,
      String(it['hsn_code'] || '—'),
      Number(it['quantity']),
      Number(it['unit_price']).toFixed(2),
      `${Number(it['discount_percent'] ?? 0)}%`,
      `${Number(it['gst_rate'] ?? 0)}%`,
      Number(it['line_total']).toFixed(2),
    ]),
    headStyles: { fillColor: [0, 94, 184], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [16, 42, 67] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 8;

  const totalsX = 132;
  doc.setFontSize(9.5);
  doc.text('Subtotal:', totalsX, finalY);
  doc.text(`INR ${Number(quotation['subtotal']).toFixed(2)}`, 196, finalY, { align: 'right' });
  doc.text('Discount:', totalsX, finalY + 6);
  doc.text(`- INR ${Number(quotation['discount_amount']).toFixed(2)}`, 196, finalY + 6, { align: 'right' });
  doc.text('Taxable Amount:', totalsX, finalY + 12);
  doc.text(`INR ${Number(quotation['taxable_amount']).toFixed(2)}`, 196, finalY + 12, { align: 'right' });
  doc.text('Applicable GST:', totalsX, finalY + 18);
  doc.text(`INR ${Number(quotation['gst_amount']).toFixed(2)}`, 196, finalY + 18, { align: 'right' });
  doc.text('Additional Charges:', totalsX, finalY + 24);
  doc.text(`INR ${Number(quotation['additional_charges']).toFixed(2)}`, 196, finalY + 24, { align: 'right' });

  doc.setFillColor(248, 251, 253);
  doc.rect(totalsX - 4, finalY + 28, 68, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Grand Total:', totalsX, finalY + 34);
  doc.text(`INR ${Number(quotation['grand_total']).toFixed(2)}`, 196, finalY + 34, { align: 'right' });

  if (quotation['terms_conditions']) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Terms & Conditions:', 14, finalY + 46);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const termsLines = doc.splitTextToSize(String(quotation['terms_conditions']), 115);
    doc.text(termsLines, 14, finalY + 51);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`For ${biz.company_name || 'DECCAN ENTERPRISES'}`, 196, finalY + 54, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Authorized Signatory', 196, finalY + 68, { align: 'right' });

  doc.save(`${String(quotation['quotation_number'] ?? 'Quotation')}.pdf`);
}

export function generateInvoicePdf(
  invoice: Record<string, unknown>,
  items: Array<Record<string, unknown>>,
  biz: PdfBusinessProfile,
): void {
  const doc = new jsPDF();
  const yStart = drawBrandedHeader(
    doc,
    biz,
    'TAX INVOICE',
    String(invoice['invoice_number'] ?? ''),
    String(invoice['issue_date'] ?? ''),
  );

  doc.setDrawColor(226, 232, 240);
  doc.line(14, yStart - 2, 196, yStart - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Billed To:', 14, yStart + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${String(invoice['customer_name'] ?? '')}${invoice['organization_name'] ? ` (${String(invoice['organization_name'])})` : ''}`,
    14,
    yStart + 11,
  );
  if (invoice['billing_address']) {
    doc.text(doc.splitTextToSize(String(invoice['billing_address']), 95), 14, yStart + 16);
  }
  doc.text(`Phone: ${String(invoice['customer_phone'] ?? '—')}`, 14, yStart + 27);
  if (invoice['customer_gstin']) {
    doc.text(`Customer GSTIN: ${String(invoice['customer_gstin'])}`, 14, yStart + 32);
  }

  doc.text(`Due Date: ${String(invoice['due_date'] || 'On Receipt')}`, 196, yStart + 11, { align: 'right' });
  doc.text(`Status: ${String(invoice['status'] ?? 'Issued')}`, 196, yStart + 17, { align: 'right' });
  if (invoice['order_number']) {
    doc.text(`Order Ref: ${String(invoice['order_number'])}`, 196, yStart + 23, { align: 'right' });
  }

  autoTable(doc, {
    startY: yStart + 38,
    head: [['#', 'Item Description', 'HSN', 'Qty', 'Rate (INR)', 'GST %', 'Tax (INR)', 'Total (INR)']],
    body: items.map((it, i) => [
      i + 1,
      String(it['product_name']),
      String(it['hsn_code'] || '—'),
      Number(it['quantity']),
      Number(it['unit_price']).toFixed(2),
      `${Number(it['gst_rate'] ?? 0)}%`,
      Number(it['tax_amount'] ?? 0).toFixed(2),
      Number(it['line_total']).toFixed(2),
    ]),
    headStyles: { fillColor: [0, 94, 184], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [16, 42, 67] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 8;

  const totalsX = 130;
  doc.setFontSize(9.5);
  doc.text('Subtotal:', totalsX, finalY);
  doc.text(`INR ${Number(invoice['subtotal']).toFixed(2)}`, 196, finalY, { align: 'right' });
  doc.text('Discount:', totalsX, finalY + 6);
  doc.text(`- INR ${Number(invoice['discount_amount']).toFixed(2)}`, 196, finalY + 6, { align: 'right' });
  doc.text('Total GST:', totalsX, finalY + 12);
  doc.text(`INR ${Number(invoice['gst_amount']).toFixed(2)}`, 196, finalY + 12, { align: 'right' });
  doc.text('Shipping:', totalsX, finalY + 18);
  doc.text(`INR ${Number(invoice['shipping_charges']).toFixed(2)}`, 196, finalY + 18, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.text('Grand Total:', totalsX, finalY + 25);
  doc.text(`INR ${Number(invoice['grand_total']).toFixed(2)}`, 196, finalY + 25, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text('Amount Paid:', totalsX, finalY + 31);
  doc.text(`INR ${Number(invoice['amount_paid']).toFixed(2)}`, 196, finalY + 31, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text('Balance Due:', totalsX, finalY + 37);
  doc.text(`INR ${Number(invoice['outstanding_amount']).toFixed(2)}`, 196, finalY + 37, { align: 'right' });

  if (biz.bank_name || biz.bank_account_no) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Bank Payment Details:', 14, finalY + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Bank: ${biz.bank_name || '—'}  |  Branch: ${biz.bank_branch || '—'}`, 14, finalY + 16);
    doc.text(`A/C No: ${biz.bank_account_no || '—'}  |  IFSC: ${biz.bank_ifsc || '—'}`, 14, finalY + 22);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`For ${biz.company_name || 'DECCAN ENTERPRISES'}`, 196, finalY + 52, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Authorized Signatory', 196, finalY + 65, { align: 'right' });

  doc.save(`${String(invoice['invoice_number'] ?? 'Invoice')}.pdf`);
}

export function generatePaymentReceiptPdf(payment: Record<string, unknown>, biz: PdfBusinessProfile): void {
  const doc = new jsPDF();
  const yStart = drawBrandedHeader(
    doc,
    biz,
    payment['is_refund'] ? 'REFUND VOUCHER' : 'PAYMENT RECEIPT',
    String(payment['payment_number'] ?? ''),
    String(payment['payment_date'] ?? ''),
  );
  doc.setFontSize(10.5);
  doc.setTextColor(16, 42, 67);
  doc.text(`Received From: ${String(payment['customer_name'] ?? '')} ${payment['organization_name'] ? `(${String(payment['organization_name'])})` : ''}`, 14, yStart + 10);
  doc.text(`Invoice Reference: ${String(payment['invoice_number'] || 'On Account')}`, 14, yStart + 18);
  doc.text(`Payment Method: ${String(payment['payment_method'] ?? '')}`, 14, yStart + 26);
  doc.text(`Transaction Reference: ${String(payment['transaction_ref'] || '—')}`, 14, yStart + 34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`Amount: INR ${Number(payment['amount']).toFixed(2)}`, 14, yStart + 46);
  if (payment['notes']) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(`Notes: ${String(payment['notes'])}`, 14, yStart + 56);
  }
  doc.save(`${String(payment['payment_number'] ?? 'Receipt')}.pdf`);
}

export function generateReportPdf(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  biz: PdfBusinessProfile,
): void {
  const doc = new jsPDF();
  const yStart = drawBrandedHeader(doc, biz, title.toUpperCase(), 'REPORT', new Date().toISOString().slice(0, 10));
  autoTable(doc, {
    startY: yStart + 4,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c))),
    headStyles: { fillColor: [0, 94, 184], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [16, 42, 67] },
  });
  doc.save(`${title.toLowerCase().replace(/\s+/g, '_')}.pdf`);
}

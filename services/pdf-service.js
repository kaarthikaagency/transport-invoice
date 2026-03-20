const { jsPDF } = require('jspdf');

/** Helpers for professional formatting */
function formatDate(dateStr) {
    if (!dateStr) return '';
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleDateString('en-GB');
    } catch { return ''; }
}

function lineH(fontSize) { return fontSize * 0.3528 + 1.2; }
function wrap(doc, text, maxWidth) { return doc.splitTextToSize(String(text ?? ''), maxWidth); }

function drawCell(doc, x, y, w, h, text, align = 'left', bold = false, fontSize = 9, fillColor) {
    if (fillColor) {
        doc.setFillColor(...fillColor);
        doc.rect(x, y, w, h, 'FD');
    } else {
        doc.rect(x, y, w, h, 'S');
    }
    doc.setFontSize(fontSize);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = wrap(doc, text, w - 4);
    const lh = lineH(fontSize);
    let ty = y + (h - (lines.length * lh)) / 2 + lh * 0.75;
    lines.forEach((line) => {
        const tx = align === 'center' ? x + w / 2 : (align === 'right' ? x + w - 2 : x + 2);
        doc.text(line, tx, ty, { align });
        ty += lh;
    });
}

/** * Updated Main PDF Generation Logic 
 * Now handles dynamic headers and side-by-side party blocks
 */
async function generateInvoicePDF(data, type = 'buyer') {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const PAD = 10, INNER = 4, pageW = 210, bx = PAD, bw = pageW - PAD * 2;
    let y = PAD + INNER;

    // --- 1. DYNAMIC HEADER (Centered) ---
    doc.setFont('helvetica', 'bold').setFontSize(22);
    // Uses the name from businessUnitDetails which is set in the frontend
    const headerName = data.businessUnitDetails.name || 'KAARTHIKA AGENCY';
    doc.text(headerName, pageW / 2, y + 10, { align: 'center' });
    
    doc.setFont('helvetica', 'normal').setFontSize(9);
    doc.text(data.businessUnitDetails.address || 'Tamil Nadu, India', pageW / 2, y + 16, { align: 'center' });
    doc.text(`GST No: ${data.businessUnitDetails.panNo || ''} | Phone: ${data.businessUnitDetails.phone || ''}`, pageW / 2, y + 21, { align: 'center' });
    
    doc.setLineWidth(0.5);
    doc.line(bx, y + 25, bx + bw, y + 25);
    y += 35;

    // --- 2. DOCUMENT TITLE ---
    doc.setFont('helvetica', 'bold').setFontSize(14);
    const title = type === 'buyer' ? 'BUYER SALE CONFIRMATION' : 'SUPPLIER SALE CONFIRMATION';
    doc.text(title, pageW / 2, y, { align: 'center' });
    y += 10;

    // --- 3. PARTY BLOCKS (Side-by-Side) ---
    doc.setFontSize(10);
    // Buyer Column (Left)
    doc.setFont('helvetica', 'bold').text("BUYER:", bx + INNER, y);
    doc.setFont('helvetica', 'normal').text(data.buyer || '-', bx + INNER, y + 5);
    doc.setFontSize(8);
    const bAddr = wrap(doc, data.buyerAddress, bw * 0.45);
    bAddr.forEach((line, i) => doc.text(line, bx + INNER, y + 10 + (i * 3.5)));

    // Supplier Column (Right)
    doc.setFont('helvetica', 'bold').setFontSize(10).text("SUPPLIER:", pageW / 2 + 5, y);
    doc.setFont('helvetica', 'normal').text(data.supplier || '-', pageW / 2 + 5, y + 5);
    doc.setFontSize(8);
    const sAddr = wrap(doc, data.supplierAddress, bw * 0.45);
    sAddr.forEach((line, i) => doc.text(line, pageW / 2 + 5, y + 10 + (i * 3.5)));
    
    y += 30;

    // Metadata
    doc.setFont('helvetica', 'bold').setFontSize(10);
    doc.text(`Ref No: ${data.invoiceNumber}`, bx + INNER, y);
    doc.text(`Date: ${formatDate(data.date)}`, bx + bw - INNER, y, { align: 'right' });
    y += 5;

    // --- 4. TABLE --- [cite: 70-73]
    const colPct = [0.07, 0.17, 0.27, 0.14, 0.12, 0.11, 0.12];
    const cols = colPct.map((p, i) => ({
        w: Math.round(bw * p),
        x: bx + colPct.slice(0, i).reduce((a, b) => a + b, 0) * bw,
    }));
    const HDR_LABELS = ['SNo', 'Mill/Party', 'Description', 'Ref No', 'Date', 'Quantity', 'Amount'];
    const tableHeaderFill = type === 'buyer' ? [78, 68, 231] : [46, 125, 50];
    
    cols.forEach((col, i) => {
        drawCell(doc, col.x, y, col.w, 10, HDR_LABELS[i], 'center', true, 8, tableHeaderFill);
    });
    y += 10;

    data.items.forEach((item) => {
        const texts = [item.sNo, item.party, item.count, item.invoiceNo, item.invoiceDate, item.quantity, item.amount];
        texts.forEach((txt, i) => {
            drawCell(doc, cols[i].x, y, cols[i].w, 10, String(txt || ''), 'center', false, 8);
        });
        y += 10;
    });

    return Buffer.from(doc.output('arraybuffer'));
}

module.exports = { generateInvoicePDF };
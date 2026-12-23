import { jsPDF } from 'jspdf';
import autoTable, { CellHookData, UserOptions } from 'jspdf-autotable';
import {
  AuditRecord,
  AuditSection,
  ChecklistItem,
  FactorySettings,
} from '../types/audit';
import { ScoreSummary } from './scoringEngine';
import {
  buildActionPlanRows,
  buildCapaTrackerRows,
  buildDetailedChecklistRows,
  buildIsoMappingRows,
  buildNonComplianceRows,
  buildPhotoEvidenceRows,
  buildScorecardRows,
  buildSignOffEntries,
  cleanText,
  getFactoryMeta,
  getGeneratedTimestampBst,
  getOpenCapaCount,
  getOverdueCapaCount,
  getStandardAuditFilename,
  getStatusLabel,
  getTodayIsoDate,
} from './reportData';

type RGB = [number, number, number];

const PALETTE = {
  navy: [15, 23, 42] as RGB,
  navyLight: [30, 41, 59] as RGB,
  blue: [30, 64, 175] as RGB,
  teal: [15, 118, 110] as RGB,
  crimson: [153, 27, 27] as RGB,
  sky: [3, 105, 161] as RGB,
  amber: [146, 64, 14] as RGB,
  indigo: [67, 56, 202] as RGB,
  slateHeader: [30, 41, 59] as RGB,
  white: [255, 255, 255] as RGB,
  textDark: [15, 23, 42] as RGB,
  textBody: [51, 65, 85] as RGB,
  textMuted: [100, 116, 139] as RGB,
  border: [203, 213, 225] as RGB,
  borderLight: [226, 232, 240] as RGB,
  zebra: [248, 250, 252] as RGB,
  panelBg: [241, 245, 249] as RGB,
  subBanner: [239, 246, 255] as RGB,
  // Semantic fills & texts
  greenBg: [220, 252, 231] as RGB,
  greenText: [22, 101, 52] as RGB,
  greenBorder: [134, 239, 172] as RGB,
  yellowBg: [254, 243, 199] as RGB,
  yellowText: [146, 64, 14] as RGB,
  yellowBorder: [252, 211, 77] as RGB,
  redBg: [254, 226, 226] as RGB,
  redText: [153, 27, 27] as RGB,
  redBorder: [252, 165, 165] as RGB,
  redSolid: [185, 28, 28] as RGB,
  blueBg: [219, 234, 254] as RGB,
  blueText: [30, 64, 175] as RGB,
  orangeBg: [255, 237, 213] as RGB,
  orangeText: [154, 52, 18] as RGB,
};

const MARGIN = 10; // mm
const PORTRAIT_CONTENT_W = 210 - MARGIN * 2; // 190 mm
const LANDSCAPE_CONTENT_W = 297 - MARGIN * 2; // 277 mm
const CONTINUATION_TOP = 16; // mm (leaves space for running header)
const FOOTER_BOTTOM = 13; // mm (leaves space for running footer)

/**
 * Normalizes text so jsPDF built-in Helvetica renders cleanly without mojibake.
 * Replaces typographic punctuation and strips unsupported Unicode scripts (e.g. Bengali),
 * keeping English audit records, IDs, dates, and symbols 100% accurate.
 */
function pdfText(value?: string | number | null, fallback = 'N/A'): string {
  if (value === null || value === undefined) return fallback;
  let str = String(value)
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    // Strip Bengali Unicode block (U+0980..U+09FF) which Helvetica cannot encode
    .replace(/[\u0980-\u09FF]+/g, '')
    // Strip emoji / astral glyphs outside BMP
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    // Clean excess horizontal whitespace while preserving intentional line breaks
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Remove empty parentheses left behind if a parenthetical was purely non-Latin
  str = str.replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').trim();
  return str.length > 0 ? str : fallback;
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const auto = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof auto?.finalY === 'number' ? auto.finalY : fallbackY;
}

/**
 * Extracts supported image format (PNG / JPEG) from a Base64 data URL.
 * Safely returns null for SVG, WebP, or invalid URLs.
 */
function parseSupportedDataUrl(dataUrl?: string): { format: 'PNG' | 'JPEG'; dataUrl: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpe?g);base64,/i.exec(dataUrl.trim());
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return {
    format: ext === 'png' ? 'PNG' : 'JPEG',
    dataUrl: dataUrl.trim(),
  };
}

function addSafeImage(
  doc: jsPDF,
  dataUrl: string | undefined,
  x: number,
  y: number,
  maxW: number,
  maxH: number
): boolean {
  const parsed = parseSupportedDataUrl(dataUrl);
  if (!parsed) return false;
  try {
    const props = doc.getImageProperties(parsed.dataUrl);
    if (!props.width || !props.height) return false;
    const ratio = Math.min(maxW / props.width, maxH / props.height);
    const drawW = props.width * ratio;
    const drawH = props.height * ratio;
    const offsetX = x + (maxW - drawW) / 2;
    const offsetY = y + (maxH - drawH) / 2;
    doc.addImage(parsed.dataUrl, parsed.format, offsetX, offsetY, drawW, drawH, undefined, 'FAST');
    return true;
  } catch {
    return false;
  }
}

function drawSectionBanner(
  doc: jsPDF,
  title: string,
  subtitle: string,
  accent: RGB,
  contentW: number,
  startY: number
): number {
  const bannerH = 14;
  doc.setFillColor(...accent);
  doc.roundedRect(MARGIN, startY, contentW, bannerH, 1.5, 1.5, 'F');

  doc.setTextColor(...PALETTE.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(pdfText(title), MARGIN + 4, startY + 6.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(226, 232, 240);
  doc.text(pdfText(subtitle), MARGIN + 4, startY + 11.2, { maxWidth: contentW - 8 });

  return startY + bannerH + 3.5;
}

function drawStatusStyle(
  value: string,
  data: CellHookData,
  mode: 'status' | 'result' | 'severity' | 'priority' | 'capa' | 'overdue'
) {
  const upper = (value || '').toUpperCase();

  if (mode === 'status') {
    if (upper.includes('GREEN')) {
      data.cell.styles.fillColor = PALETTE.greenBg;
      data.cell.styles.textColor = PALETTE.greenText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('YELLOW')) {
      data.cell.styles.fillColor = PALETTE.yellowBg;
      data.cell.styles.textColor = PALETTE.yellowText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('RED')) {
      data.cell.styles.fillColor = PALETTE.redBg;
      data.cell.styles.textColor = PALETTE.redText;
      data.cell.styles.fontStyle = 'bold';
    } else {
      data.cell.styles.fillColor = PALETTE.panelBg;
      data.cell.styles.textColor = PALETTE.textMuted;
    }
  } else if (mode === 'result') {
    if (upper === 'COMPLIANT') {
      data.cell.styles.fillColor = PALETTE.greenBg;
      data.cell.styles.textColor = PALETTE.greenText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('PARTIAL')) {
      data.cell.styles.fillColor = PALETTE.yellowBg;
      data.cell.styles.textColor = PALETTE.yellowText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('NON-COMPLIANT')) {
      data.cell.styles.fillColor = PALETTE.redBg;
      data.cell.styles.textColor = PALETTE.redText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('NOT APPLICABLE')) {
      data.cell.styles.fillColor = PALETTE.panelBg;
      data.cell.styles.textColor = PALETTE.textMuted;
    }
  } else if (mode === 'severity') {
    if (upper.includes('CRITICAL')) {
      data.cell.styles.fillColor = PALETTE.redSolid;
      data.cell.styles.textColor = PALETTE.white;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('MAJOR')) {
      data.cell.styles.fillColor = PALETTE.orangeBg;
      data.cell.styles.textColor = PALETTE.orangeText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('MINOR')) {
      data.cell.styles.fillColor = PALETTE.yellowBg;
      data.cell.styles.textColor = PALETTE.yellowText;
      data.cell.styles.fontStyle = 'bold';
    }
  } else if (mode === 'priority') {
    if (upper.includes('PRIORITY 1')) {
      data.cell.styles.fillColor = PALETTE.redSolid;
      data.cell.styles.textColor = PALETTE.white;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('PRIORITY 2')) {
      data.cell.styles.fillColor = PALETTE.orangeBg;
      data.cell.styles.textColor = PALETTE.orangeText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('PRIORITY 3')) {
      data.cell.styles.fillColor = PALETTE.yellowBg;
      data.cell.styles.textColor = PALETTE.yellowText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('CONFORMING')) {
      data.cell.styles.fillColor = PALETTE.greenBg;
      data.cell.styles.textColor = PALETTE.greenText;
      data.cell.styles.fontStyle = 'bold';
    }
  } else if (mode === 'capa') {
    if (upper.includes('VERIFIED') || upper.includes('CLOSED') || upper === 'COMPLETED') {
      data.cell.styles.fillColor = PALETTE.greenBg;
      data.cell.styles.textColor = PALETTE.greenText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('SUBMITTED') || upper.includes('UNDER REVIEW') || upper.includes('PROGRESS')) {
      data.cell.styles.fillColor = PALETTE.blueBg;
      data.cell.styles.textColor = PALETTE.blueText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper.includes('OPEN') || upper.includes('PENDING')) {
      data.cell.styles.fillColor = PALETTE.yellowBg;
      data.cell.styles.textColor = PALETTE.yellowText;
      data.cell.styles.fontStyle = 'bold';
    }
  } else if (mode === 'overdue') {
    if (upper.includes('OVERDUE')) {
      data.cell.styles.fillColor = PALETTE.redBg;
      data.cell.styles.textColor = PALETTE.redText;
      data.cell.styles.fontStyle = 'bold';
    } else if (upper === 'CLOSED') {
      data.cell.styles.fillColor = PALETTE.greenBg;
      data.cell.styles.textColor = PALETTE.greenText;
      data.cell.styles.fontStyle = 'bold';
    }
  }
}

function baseTableOptions(headFill: RGB, startY: number): Partial<UserOptions> {
  return {
    startY,
    margin: { top: CONTINUATION_TOP, right: MARGIN, bottom: FOOTER_BOTTOM, left: MARGIN },
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontSize: 6.4,
      cellPadding: 1.6,
      textColor: PALETTE.textDark,
      lineColor: PALETTE.border,
      lineWidth: 0.15,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: headFill,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: 6.5,
      cellPadding: 1.9,
      halign: 'center',
      valign: 'middle',
      lineColor: headFill,
      lineWidth: 0.2,
    },
    alternateRowStyles: {
      fillColor: PALETTE.zebra,
    },
  };
}

/**
 * Builds the complete official corporate multi-page A4 PDF document (mixed portrait & landscape).
 * Shares 100% of its data builders with excelExport.ts via reportData.ts.
 */
export function generateAuditPdfDocument(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): jsPDF {
  const meta = getFactoryMeta(audit, factorySettings);
  const generatedTimestamp = getGeneratedTimestampBst();
  const todayIso = getTodayIsoDate();
  const openCapa = getOpenCapaCount(audit);
  const overdueCapa = getOverdueCapaCount(audit);

  const scorecardRows = buildScorecardRows(audit, sections, checklistItems, scoreSummary);
  const detailedRows = buildDetailedChecklistRows(audit, checklistItems);
  const ncRows = buildNonComplianceRows(audit, checklistItems);
  const photoRows = buildPhotoEvidenceRows(audit, checklistItems);
  const capaRows = buildCapaTrackerRows(audit, checklistItems);
  const isoRows = buildIsoMappingRows(audit, checklistItems);
  const actionPlanRows = buildActionPlanRows(audit, checklistItems);
  const signOffEntries = buildSignOffEntries(audit, factorySettings);

  // ========================================================================
  // PAGE 1: EXECUTIVE SUMMARY & COVER (A4 PORTRAIT)
  // ========================================================================
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: `${meta.factoryName} - Audit Report ${audit.id}`,
    subject: `${meta.appName} | ${audit.auditType} | ${audit.auditDate}`,
    author: audit.leadAuditor || meta.contactPerson || meta.appName,
    creator: meta.appName,
  });

  let y = MARGIN;

  // Deep Navy Corporate Header Banner
  const headerH = 23;
  doc.setFillColor(...PALETTE.navy);
  doc.roundedRect(MARGIN, y, PORTRAIT_CONTENT_W, headerH, 2, 2, 'F');

  const logoBoxX = MARGIN + 4;
  const logoBoxY = y + 3;
  let textStartX = MARGIN + 5;
  if (parseSupportedDataUrl(meta.factoryLogo)) {
    doc.setFillColor(...PALETTE.white);
    doc.roundedRect(logoBoxX, logoBoxY, 17, 17, 1.5, 1.5, 'F');
    const drew = addSafeImage(doc, meta.factoryLogo, logoBoxX + 1, logoBoxY + 1, 15, 15);
    if (drew) {
      textStartX = MARGIN + 25;
    }
  }

  doc.setTextColor(...PALETTE.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(pdfText(meta.factoryName).toUpperCase(), textStartX, y + 7.6, {
    maxWidth: PORTRAIT_CONTENT_W - (textStartX - MARGIN) - 48,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfText(meta.companyName !== 'N/A' ? `${meta.companyName} | ${meta.appName}` : meta.appName),
    textStartX,
    y + 12.2,
    { maxWidth: PORTRAIT_CONTENT_W - (textStartX - MARGIN) - 48 }
  );
  doc.setFontSize(6.5);
  doc.text(
    pdfText(`Contact: ${meta.contactPerson} | Dept: ${meta.department}`),
    textStartX,
    y + 16.2,
    { maxWidth: PORTRAIT_CONTENT_W - (textStartX - MARGIN) - 48 }
  );
  doc.text(
    pdfText(`Tel: ${meta.contactPhone} | Email: ${meta.contactEmail}`),
    textStartX,
    y + 19.9,
    { maxWidth: PORTRAIT_CONTENT_W - (textStartX - MARGIN) - 48 }
  );

  // Right Audit Ref Badge
  const badgeW = 43;
  const badgeX = MARGIN + PORTRAIT_CONTENT_W - badgeW - 3.5;
  doc.setFillColor(30, 58, 138);
  doc.roundedRect(badgeX, y + 3, badgeW, 17, 1.5, 1.5, 'F');
  doc.setTextColor(191, 219, 254);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.text('OFFICIAL AUDIT REPORT', badgeX + badgeW / 2, y + 7.4, { align: 'center' });
  doc.setTextColor(...PALETTE.white);
  doc.setFontSize(9.2);
  doc.text(pdfText(audit.id), badgeX + badgeW / 2, y + 12.4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  doc.setTextColor(219, 234, 254);
  doc.text(pdfText(`Date: ${audit.auditDate}`), badgeX + badgeW / 2, y + 16.9, { align: 'center' });

  y += headerH + 2.8;

  // Report Subtitle Strip
  doc.setFillColor(...PALETTE.subBanner);
  doc.setDrawColor(191, 219, 254);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN, y, PORTRAIT_CONTENT_W, 7.5, 1, 1, 'FD');
  doc.setTextColor(...PALETTE.blue);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(
    pdfText(`1. EXECUTIVE AUDIT SUMMARY & DASHBOARD  |  ${audit.title}`),
    MARGIN + 3.5,
    y + 5
  );
  y += 9.8;

  // Overall Score Callout + KPI Strip
  const statusBg =
    scoreSummary.overallStatus === 'GREEN'
      ? PALETTE.greenBg
      : scoreSummary.overallStatus === 'YELLOW'
      ? PALETTE.yellowBg
      : scoreSummary.overallStatus === 'RED'
      ? PALETTE.redBg
      : PALETTE.panelBg;
  const statusText =
    scoreSummary.overallStatus === 'GREEN'
      ? PALETTE.greenText
      : scoreSummary.overallStatus === 'YELLOW'
      ? PALETTE.yellowText
      : scoreSummary.overallStatus === 'RED'
      ? PALETTE.redText
      : PALETTE.textMuted;
  const statusBorder =
    scoreSummary.overallStatus === 'GREEN'
      ? PALETTE.greenBorder
      : scoreSummary.overallStatus === 'YELLOW'
      ? PALETTE.yellowBorder
      : scoreSummary.overallStatus === 'RED'
      ? PALETTE.redBorder
      : PALETTE.border;

  const scoreBoxW = 58;
  const kpiGap = 2.5;
  const kpiCardW = (PORTRAIT_CONTENT_W - scoreBoxW - kpiGap * 4) / 4;
  const stripH = 19.5;

  doc.setFillColor(...statusBg);
  doc.setDrawColor(...statusBorder);
  doc.setLineWidth(0.5);
  doc.roundedRect(MARGIN, y, scoreBoxW, stripH, 1.5, 1.5, 'FD');
  doc.setTextColor(...statusText);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.text('OVERALL COMPLIANCE SCORE', MARGIN + scoreBoxW / 2, y + 4.7, { align: 'center' });
  doc.setFontSize(17.5);
  doc.text(
    scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'N/A',
    MARGIN + scoreBoxW / 2,
    y + 12,
    { align: 'center' }
  );
  doc.setFontSize(6.8);
  doc.text(pdfText(getStatusLabel(scoreSummary.overallStatus)), MARGIN + scoreBoxW / 2, y + 16.8, {
    align: 'center',
  });

  const kpis: Array<{ label: string; value: string; sub: string; color: RGB }> = [
    {
      label: 'SECTIONS AUDITED',
      value: `${sections.length}`,
      sub: `${scoreSummary.totalQuestions} total items`,
      color: PALETTE.navy,
    },
    {
      label: 'ASSESSED ITEMS',
      value: `${scoreSummary.totalAssessed}`,
      sub: `${scoreSummary.naCount} N/A | ${scoreSummary.notVerifiedCount} pending`,
      color: PALETTE.blue,
    },
    {
      label: 'CRITICAL FINDINGS',
      value: `${scoreSummary.criticalCount}`,
      sub: scoreSummary.criticalCount > 0 ? '24h CAPA required' : 'Zero critical issues',
      color: scoreSummary.criticalCount > 0 ? PALETTE.redSolid : PALETTE.greenText,
    },
    {
      label: 'OPEN CAPAs',
      value: `${openCapa}`,
      sub: overdueCapa > 0 ? `${overdueCapa} overdue` : 'All on track',
      color: overdueCapa > 0 ? PALETTE.redText : PALETTE.amber,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const kx = MARGIN + scoreBoxW + kpiGap * (idx + 1) + kpiCardW * idx;
    doc.setFillColor(...PALETTE.zebra);
    doc.setDrawColor(...PALETTE.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(kx, y, kpiCardW, stripH, 1.5, 1.5, 'FD');

    doc.setTextColor(...PALETTE.textMuted);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.text(kpi.label, kx + kpiCardW / 2, y + 4.7, { align: 'center' });

    doc.setTextColor(...kpi.color);
    doc.setFontSize(13.5);
    doc.text(kpi.value, kx + kpiCardW / 2, y + 12, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.4);
    doc.setTextColor(...PALETTE.textMuted);
    doc.text(pdfText(kpi.sub), kx + kpiCardW / 2, y + 16.6, { align: 'center', maxWidth: kpiCardW - 2 });
  });

  y += stripH + 2.8;

  // Critical Safety Warning Banner (when applicable)
  if (scoreSummary.criticalCount > 0) {
    doc.setFillColor(...PALETTE.redBg);
    doc.setDrawColor(...PALETTE.redSolid);
    doc.setLineWidth(0.45);
    doc.roundedRect(MARGIN, y, PORTRAIT_CONTENT_W, 11.2, 1.2, 1.2, 'FD');
    doc.setTextColor(...PALETTE.redText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text(
      `CRITICAL SAFETY FINDING WARNING: ${scoreSummary.criticalCount} Critical Finding(s) Detected`,
      MARGIN + 3.5,
      y + 4.4
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(
      'A high overall audit score does NOT override mandatory product safety non-compliances. Immediate senior management containment and verified 24-hour CAPA closure are mandatory.',
      MARGIN + 3.5,
      y + 8.4,
      { maxWidth: PORTRAIT_CONTENT_W - 7 }
    );
    y += 13.8;
  }

  // Factory & Audit Identification Grid
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.navy);
  doc.text('FACTORY & AUDIT IDENTIFICATION', MARGIN, y + 2.8);

  autoTable(doc, {
    startY: y + 4.2,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.5,
      cellPadding: 1.35,
      lineColor: PALETTE.border,
      lineWidth: 0.15,
      textColor: PALETTE.textDark,
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 34, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      1: { cellWidth: 61 },
      2: { cellWidth: 34, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      3: { cellWidth: 61 },
    },
    body: [
      ['Factory Name', pdfText(meta.factoryName), 'Company Name', pdfText(meta.companyName)],
      ['Factory Address', pdfText(meta.factoryAddress), 'Audit Reference ID', pdfText(audit.id)],
      ['Contact Person', pdfText(meta.contactPerson), 'Department', pdfText(meta.department)],
      ['Contact (Tel / Email)', pdfText(`${meta.contactPhone} | ${meta.contactEmail}`), 'Buyer / Brand', pdfText(audit.buyerName)],
      ['Registration No.', pdfText(meta.registrationNumber), 'Audit Type & Version', pdfText(`${audit.auditType} | ${audit.checklistVersion}`)],
      ['Audit Date & Time', pdfText(`${audit.auditDate} | ${audit.auditTime || '09:00 BST'}`), 'Report Generated', generatedTimestamp],
      ['Floor / Line / Unit', pdfText(`${audit.floor} / ${audit.line}`), 'Style & PO Number', pdfText(`${cleanText(audit.styleNumber)} (PO: ${cleanText(audit.orderOrPoNumber)})`)],
      ['Lead Auditor', pdfText(audit.leadAuditor, 'N/A'), 'Co-Auditor', pdfText(audit.coAuditor, 'N/A')],
      ['Approval Status', pdfText(audit.status), 'Approved By / Date', pdfText(`${cleanText(audit.approvedBy, 'Pending')} (${cleanText(audit.approvalDate, 'Pending')})`)],
      ['ISO Certifications', pdfText(meta.isoCertifications), 'Additional Info', pdfText(meta.additionalInfo)],
    ],
  });

  y = getLastTableY(doc, y + 56) + 3.2;

  // Performance Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.navy);
  doc.text('KEY PERFORMANCE METRICS BREAKDOWN', MARGIN, y + 2.8);

  autoTable(doc, {
    startY: y + 4.2,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.5,
      cellPadding: 1.35,
      lineColor: PALETTE.border,
      lineWidth: 0.15,
      textColor: PALETTE.textDark,
    },
    columnStyles: {
      0: { cellWidth: 48, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      1: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      2: { cellWidth: 48, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      3: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 32, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      5: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
    },
    body: [
      ['Total Sections', `${sections.length}`, 'Total Checklist Items', `${scoreSummary.totalQuestions}`, 'Assessed Items', `${scoreSummary.totalAssessed}`],
      ['Compliant Items (100 pts)', `${scoreSummary.compliantCount}`, 'Partially Compliant (50 pts)', `${scoreSummary.partialCount}`, 'Non-Compliant (0 pts)', `${scoreSummary.nonCompliantCount}`],
      ['Not Applicable (Excluded)', `${scoreSummary.naCount}`, 'Not Verified (Pending)', `${scoreSummary.notVerifiedCount}`, 'Photo Evidence', `${photoRows.length}`],
      ['Points Earned / Max Points', `${scoreSummary.totalPointsEarned.toLocaleString()} / ${scoreSummary.maxApplicablePoints.toLocaleString()}`, 'Open CAPA Actions', `${openCapa}`, 'Overdue CAPAs', `${overdueCapa}`],
    ],
  });

  y = getLastTableY(doc, y + 30) + 3.2;

  // General Executive Remarks
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.navy);
  doc.text('GENERAL EXECUTIVE REMARKS', MARGIN, y + 2.8);

  const remarksText = pdfText(
    audit.generalRemarks,
    'Audit executed according to standard Bangladesh sweater manufacturing QMS guidelines and buyer technical protocols. High scores never override critical product safety findings.'
  );
  autoTable(doc, {
    startY: y + 4.2,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.6,
      cellPadding: 2,
      lineColor: PALETTE.border,
      lineWidth: 0.2,
      fillColor: PALETTE.zebra,
      textColor: PALETTE.textDark,
      overflow: 'linebreak',
    },
    body: [[remarksText]],
  });

  y = getLastTableY(doc, y + 18) + 3.2;

  // Document Contents / Section Index
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.navy);
  doc.text('REPORT STRUCTURE & CONTENTS (9 OFFICIAL SECTIONS)', MARGIN, y + 2.8);

  autoTable(doc, {
    startY: y + 4.2,
    margin: { left: MARGIN, right: MARGIN, bottom: FOOTER_BOTTOM },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.3,
      cellPadding: 1.2,
      lineColor: PALETTE.border,
      lineWidth: 0.15,
      textColor: PALETTE.textDark,
    },
    headStyles: {
      fillColor: PALETTE.navyLight,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: 6.4,
      cellPadding: 1.35,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 56, fontStyle: 'bold' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: 24, halign: 'center' },
      4: { cellWidth: 74 },
    },
    head: [['#', 'Report Section', 'Orientation', 'Records', 'Scope & Contents']],
    body: [
      ['1', 'Executive Summary & Cover', 'Portrait', '1 Audit', 'Factory profile, overall score, KPI summary & remarks'],
      ['2', 'Section-wise Scorecard', 'Landscape', `${scorecardRows.length} Sections`, 'Full 17-column compliance scorecard & totals row'],
      ['3', 'Detailed Audit Checklist', 'Landscape', `${detailedRows.length} Items`, 'Complete checklist, clauses, findings, CAPA & remarks'],
      ['4', 'Non-Compliance Findings', 'Landscape', `${ncRows.length} Findings`, 'Deficiency register with severity & corrective plans'],
      ['5', 'Photo Evidence Register', 'Landscape', `${photoRows.length} Photos`, 'Evidence metadata register & embedded image gallery'],
      ['6', 'CAPA Master Tracker', 'Landscape', `${capaRows.length} CAPAs`, '5-Why root cause, due dates, overdue days & verification'],
      ['7', 'ISO 9001:2015 Mapping', 'Landscape', `${isoRows.length} Items`, 'Requirement clause traceability & finding references'],
      ['8', 'Management Action Plan', 'Landscape', `${actionPlanRows.length} Actions`, 'Executive action priorities ranked P1 Critical to P3'],
      ['9', 'Approval & Sign-Off Record', 'Portrait', `${signOffEntries.length} Sign-Offs`, 'Official verification chain, remarks & authorization'],
    ],
  });

  // ========================================================================
  // SECTION 2: SECTION-WISE SCORECARD (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '2. SECTION-WISE COMPLIANCE SCORECARD',
    `Factory: ${meta.factoryName} | Buyer: ${audit.buyerName} | Audit Date: ${audit.auditDate} | Overall Score: ${scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'N/A'} (${getStatusLabel(scoreSummary.overallStatus)})`,
    PALETTE.blue,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  const scorecardBody = scorecardRows.map((r) => [
    r.serial,
    pdfText(r.sectionName),
    r.totalQuestions,
    r.applicableQuestions,
    r.compliantCount,
    r.partialCount,
    r.nonCompliantCount,
    r.naCount,
    r.notVerifiedCount,
    r.pointsEarned,
    r.maxPoints,
    r.scorePercentage !== null ? `${r.scorePercentage.toFixed(1)}%` : 'N/A',
    pdfText(getStatusLabel(r.status)),
    r.criticalCount,
    r.openCapa,
    r.overdueCapa,
    pdfText(r.remarks),
  ]);

  const totalNotVer = sections.reduce(
    (sum, s) => sum + (scoreSummary.sectionScores[s.id]?.notVerifiedCount || 0),
    0
  );
  scorecardBody.push([
    '',
    'TOTAL / OVERALL SUMMARY',
    scoreSummary.totalQuestions,
    scoreSummary.totalApplicable,
    scoreSummary.compliantCount,
    scoreSummary.partialCount,
    scoreSummary.nonCompliantCount,
    scoreSummary.naCount,
    totalNotVer,
    scoreSummary.totalPointsEarned,
    scoreSummary.maxApplicablePoints,
    scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'N/A',
    pdfText(getStatusLabel(scoreSummary.overallStatus)),
    scoreSummary.criticalCount,
    openCapa,
    overdueCapa,
    scoreSummary.criticalCount > 0
      ? 'CRITICAL FINDINGS REQUIRE IMMEDIATE ATTENTION'
      : 'Overall audit summary calculated from active data',
  ]);

  // Column widths sum to exactly 277 mm
  autoTable(doc, {
    ...baseTableOptions(PALETTE.blue, y),
    head: [[
      '#', 'Audit Section', 'Total\nItems', 'App.', 'Comp.', 'Part.', 'NC', 'N/A', 'Not\nVer.',
      'Pts\nEarned', 'Max\nPts', 'Score %', 'Status', 'Crit.', 'Open\nCAPA', 'Over\ndue', 'Remarks / Recommendation',
    ]],
    body: scorecardBody,
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 48, fontStyle: 'bold' },
      2: { cellWidth: 10, halign: 'right' },
      3: { cellWidth: 10, halign: 'right' },
      4: { cellWidth: 10, halign: 'right' },
      5: { cellWidth: 10, halign: 'right' },
      6: { cellWidth: 9, halign: 'right' },
      7: { cellWidth: 9, halign: 'right' },
      8: { cellWidth: 10, halign: 'right' },
      9: { cellWidth: 12, halign: 'right' },
      10: { cellWidth: 12, halign: 'right' },
      11: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      12: { cellWidth: 26, halign: 'center' },
      13: { cellWidth: 9, halign: 'right' },
      14: { cellWidth: 11, halign: 'right' },
      15: { cellWidth: 10, halign: 'right' },
      16: { cellWidth: 60 },
    },
    didParseCell(data) {
      if (data.section === 'body') {
        const isTotalRow = data.row.index === scorecardBody.length - 1;
        if (isTotalRow) {
          data.cell.styles.fillColor = PALETTE.panelBg;
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.lineColor = PALETTE.navy;
          data.cell.styles.lineWidth = 0.25;
        }
        if (data.column.index === 12) {
          drawStatusStyle(String(data.cell.raw || ''), data, 'status');
        }
        if (data.column.index === 13 && Number(data.cell.raw) > 0) {
          data.cell.styles.fillColor = PALETTE.redBg;
          data.cell.styles.textColor = PALETTE.redText;
          data.cell.styles.fontStyle = 'bold';
        }
        if (data.column.index === 15 && Number(data.cell.raw) > 0) {
          data.cell.styles.fillColor = PALETTE.redBg;
          data.cell.styles.textColor = PALETTE.redText;
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  // ========================================================================
  // SECTION 3: DETAILED AUDIT CHECKLIST (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '3. DETAILED AUDIT CHECKLIST & FINDINGS LOG',
    `Total Checklist Items: ${detailedRows.length} | Buyer: ${audit.buyerName} | Location: ${audit.floor} / ${audit.line} | Standard: ${audit.checklistVersion}`,
    PALETTE.teal,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  // Every single Excel column field preserved cleanly across 12 readable columns summing to 277 mm
  autoTable(doc, {
    ...baseTableOptions(PALETTE.teal, y),
    styles: {
      font: 'helvetica',
      fontSize: 5.5,
      cellPadding: 1.25,
      textColor: PALETTE.textDark,
      lineColor: PALETTE.border,
      lineWidth: 0.12,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: PALETTE.teal,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: 5.8,
      cellPadding: 1.5,
      halign: 'center',
      valign: 'middle',
      lineColor: PALETTE.teal,
    },
    head: [[
      '#',
      'ID / Buyer / Section /\nLocation',
      'Audit Question &\nAcceptance Criteria',
      'Source / Clauses /\nSOP Ref',
      'Result',
      'Pts',
      'Risk',
      'Detailed Finding\nDescription',
      'Root Cause / Corrective /\nPreventive Action',
      'Responsible &\nTarget Date',
      'CAPA Status &\nPhotos',
      'Auditor\nRemarks',
    ]],
    body: detailedRows.map((r) => [
      r.serial,
      pdfText(`${r.itemId}\nBuyer: ${r.buyer}\n${r.sectionName}\nLoc: ${r.location}`),
      pdfText(`${r.question}\nCriteria: ${r.acceptanceCriteria}`),
      pdfText(`Src: ${r.source}\nBuyer: ${r.buyerClause}\n${r.isoClause}\nSOP: ${r.sopRef}`),
      pdfText(r.result),
      r.scorePoints !== null ? r.scorePoints : '-',
      pdfText(r.riskLevel),
      pdfText(r.findingDescription),
      pdfText(
        `CA: ${r.correctiveAction}\nRC: ${r.rootCause}\nPA: ${r.preventiveAction}`
      ),
      pdfText(`Owner: ${r.responsiblePerson}\nDue: ${r.targetCompletionDate}`),
      pdfText(`Status: ${r.capaStatus}\nPhotos: ${r.photoRefs}`),
      pdfText(r.auditorRemarks),
    ]),
    columnStyles: {
      0: { cellWidth: 6, halign: 'center' },
      1: { cellWidth: 26 },
      2: { cellWidth: 44 },
      3: { cellWidth: 23 },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 7, halign: 'center', fontStyle: 'bold' },
      6: { cellWidth: 12, halign: 'center' },
      7: { cellWidth: 32 },
      8: { cellWidth: 43 },
      9: { cellWidth: 22 },
      10: { cellWidth: 22 },
      11: { cellWidth: 24 },
    },
    didParseCell(data) {
      if (data.section === 'body') {
        if (data.column.index === 4) {
          drawStatusStyle(String(data.cell.raw || ''), data, 'result');
        } else if (data.column.index === 6) {
          drawStatusStyle(String(data.cell.raw || ''), data, 'severity');
        } else if (data.column.index === 10) {
          const raw = String(data.cell.raw || '');
          const statusLine = raw.split('\n')[0] || '';
          drawStatusStyle(statusLine, data, 'capa');
        }
      }
    },
  });

  // ========================================================================
  // SECTION 4: NON-COMPLIANCE FINDINGS REGISTER (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '4. NON-COMPLIANCE & PARTIAL COMPLIANCE FINDINGS REGISTER',
    `Total Actionable Findings: ${ncRows.length} | Critical Deficiencies: ${scoreSummary.criticalCount} | Factory: ${meta.factoryName} | Ref: ${audit.id}`,
    PALETTE.crimson,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  if (ncRows.length === 0) {
    autoTable(doc, {
      ...baseTableOptions(PALETTE.greenText, y),
      body: [['All assessed checklist items are fully compliant. Zero non-compliant or partially compliant findings were recorded during this audit.']],
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 8,
        halign: 'center',
        fillColor: PALETTE.greenBg,
        textColor: PALETTE.greenText,
        fontStyle: 'bold',
      },
    });
  } else {
    // 11 readable columns preserving all 20 Excel fields, summing to 277 mm
    autoTable(doc, {
      ...baseTableOptions(PALETTE.crimson, y),
      styles: {
        font: 'helvetica',
        fontSize: 5.7,
        cellPadding: 1.35,
        textColor: PALETTE.textDark,
        lineColor: PALETTE.border,
        lineWidth: 0.14,
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: PALETTE.crimson,
        textColor: PALETTE.white,
        fontStyle: 'bold',
        fontSize: 5.9,
        cellPadding: 1.6,
        halign: 'center',
        valign: 'middle',
        lineColor: PALETTE.crimson,
      },
      head: [[
        'Finding ID /\nItem & Date',
        'Buyer / Section /\nLocation',
        'Question &\nRequirement Ref',
        'Detailed Finding /\nDeficiency Description',
        'Severity',
        'Immediate\nCorrection',
        'Root Cause\nAnalysis',
        'Corrective &\nPreventive Action',
        'Dept & Responsible\nPerson',
        'Target Date &\nStatus',
        'Photos &\nVerification Remarks',
      ]],
      body: ncRows.map((r) => [
        pdfText(`${r.findingId}\n${r.itemId}\n${r.findingDate}`),
        pdfText(`${r.buyer}\n${r.sectionName}\n${r.location}`),
        pdfText(`${r.question}\nRef: ${r.requirementRef}`),
        pdfText(r.detailedFinding),
        pdfText(r.severity),
        pdfText(r.immediateCorrection),
        pdfText(r.rootCause),
        pdfText(`CA: ${r.correctiveAction}\nPA: ${r.preventiveAction}`),
        pdfText(`${r.responsibleDepartment}\n${r.responsiblePerson}`),
        pdfText(`Due: ${r.targetDate}\n${r.currentStatus}`),
        pdfText(`Photos: ${r.photoRefs}\n${r.verificationRemarks}`),
      ]),
      columnStyles: {
        0: { cellWidth: 16, fontStyle: 'bold' },
        1: { cellWidth: 23 },
        2: { cellWidth: 32 },
        3: { cellWidth: 33 },
        4: { cellWidth: 14, halign: 'center' },
        5: { cellWidth: 26 },
        6: { cellWidth: 26 },
        7: { cellWidth: 37 },
        8: { cellWidth: 24 },
        9: { cellWidth: 19, halign: 'center' },
        10: { cellWidth: 27 },
      },
      didParseCell(data) {
        if (data.section === 'body') {
          if (data.column.index === 4) {
            drawStatusStyle(String(data.cell.raw || ''), data, 'severity');
          } else if (data.column.index === 9) {
            const lines = String(data.cell.raw || '').split('\n');
            drawStatusStyle(lines[1] || '', data, 'capa');
          }
        }
      },
    });
  }

  // ========================================================================
  // SECTION 5: PHOTO EVIDENCE REGISTER & GALLERY (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '5. PHOTO EVIDENCE REGISTER & VISUAL LOG',
    `Total Attached Evidence Photos: ${photoRows.length} | Buyer: ${audit.buyerName} | Location: ${audit.floor} / ${audit.line}`,
    PALETTE.sky,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  if (photoRows.length === 0) {
    autoTable(doc, {
      ...baseTableOptions(PALETTE.sky, y),
      body: [['No photographic evidence files are attached to this audit report.']],
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 8,
        halign: 'center',
        fillColor: PALETTE.zebra,
        textColor: PALETTE.textMuted,
        fontStyle: 'italic',
      },
    });
  } else {
    autoTable(doc, {
      ...baseTableOptions(PALETTE.sky, y),
      head: [[
        'Evidence ID', 'Finding Ref', 'Section', 'Location', 'Caption / Description',
        'Classification', 'Uploaded By', 'Upload Date', 'File Reference',
      ]],
      body: photoRows.map((p) => [
        pdfText(p.evidenceId),
        pdfText(p.findingId),
        pdfText(p.sectionName),
        pdfText(p.location),
        pdfText(p.caption),
        pdfText(p.classification),
        pdfText(p.uploadedBy),
        pdfText(p.uploadDate),
        pdfText(p.fileReference),
      ]),
      columnStyles: {
        0: { cellWidth: 24, fontStyle: 'bold' },
        1: { cellWidth: 20 },
        2: { cellWidth: 34 },
        3: { cellWidth: 26 },
        4: { cellWidth: 55 },
        5: { cellWidth: 22, halign: 'center' },
        6: { cellWidth: 28 },
        7: { cellWidth: 24, halign: 'center' },
        8: { cellWidth: 44 },
      },
      didParseCell(data) {
        if (data.section === 'body' && data.column.index === 5) {
          const v = String(data.cell.raw || '').toUpperCase();
          if (v === 'AFTER') {
            data.cell.styles.fillColor = PALETTE.greenBg;
            data.cell.styles.textColor = PALETTE.greenText;
            data.cell.styles.fontStyle = 'bold';
          } else if (v === 'BEFORE') {
            data.cell.styles.fillColor = PALETTE.redBg;
            data.cell.styles.textColor = PALETTE.redText;
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });

    // Embed Base64 thumbnail grid for PNG/JPEG evidence photos
    const embeddable = photoRows.filter((p) => Boolean(parseSupportedDataUrl(p.dataUrl)));
    if (embeddable.length > 0) {
      let gx = MARGIN;
      let gy = getLastTableY(doc, y + 30) + 6;
      const cols = 4;
      const gap = 4;
      const cardW = (LANDSCAPE_CONTENT_W - gap * (cols - 1)) / cols;
      const cardH = 44;
      const pageMaxY = doc.internal.pageSize.getHeight() - FOOTER_BOTTOM;

      if (gy + 12 + cardH > pageMaxY) {
        doc.addPage('a4', 'landscape');
        gy = CONTINUATION_TOP;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...PALETTE.navy);
      doc.text('ATTACHED PHOTOGRAPHIC EVIDENCE GALLERY', MARGIN, gy + 3.5);
      gy += 6.5;

      embeddable.forEach((p, idx) => {
        if (idx > 0 && idx % cols === 0) {
          gx = MARGIN;
          gy += cardH + gap;
        }
        if (gy + cardH > pageMaxY) {
          doc.addPage('a4', 'landscape');
          gx = MARGIN;
          gy = CONTINUATION_TOP;
        }

        doc.setFillColor(...PALETTE.zebra);
        doc.setDrawColor(...PALETTE.border);
        doc.setLineWidth(0.2);
        doc.roundedRect(gx, gy, cardW, cardH, 1.2, 1.2, 'FD');

        doc.setFillColor(...PALETTE.white);
        doc.rect(gx + 2, gy + 2, cardW - 4, 29, 'F');
        addSafeImage(doc, p.dataUrl, gx + 2, gy + 2, cardW - 4, 29);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.8);
        doc.setTextColor(...PALETTE.navy);
        doc.text(pdfText(`${p.evidenceId} (${p.classification})`), gx + 2.2, gy + 34.2, {
          maxWidth: cardW - 4.4,
        });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.3);
        doc.setTextColor(...PALETTE.textMuted);
        doc.text(pdfText(`${p.caption} | ${p.sectionName}`), gx + 2.2, gy + 37.8, {
          maxWidth: cardW - 4.4,
        });
        doc.text(pdfText(`${p.findingId} | ${p.uploadDate}`), gx + 2.2, gy + 41.3, {
          maxWidth: cardW - 4.4,
        });

        gx += cardW + gap;
      });
    }
  }

  // ========================================================================
  // SECTION 6: CAPA MASTER TRACKER (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '6. CAPA (CORRECTIVE & PREVENTIVE ACTION) MASTER TRACKER',
    `Total CAPAs: ${capaRows.length} | Open: ${openCapa} | Overdue: ${overdueCapa} | Tracking Date: ${todayIso}`,
    PALETTE.amber,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  if (capaRows.length === 0) {
    autoTable(doc, {
      ...baseTableOptions(PALETTE.greenText, y),
      body: [['No CAPA actions are currently open or assigned. All evaluated items are compliant.']],
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 8,
        halign: 'center',
        fillColor: PALETTE.greenBg,
        textColor: PALETTE.greenText,
        fontStyle: 'bold',
      },
    });
  } else {
    // 10 readable columns preserving all 21 Excel columns, summing to 277 mm
    autoTable(doc, {
      ...baseTableOptions(PALETTE.amber, y),
      styles: {
        font: 'helvetica',
        fontSize: 5.6,
        cellPadding: 1.3,
        textColor: PALETTE.textDark,
        lineColor: PALETTE.border,
        lineWidth: 0.13,
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: PALETTE.amber,
        textColor: PALETTE.white,
        fontStyle: 'bold',
        fontSize: 5.8,
        cellPadding: 1.55,
        halign: 'center',
        valign: 'middle',
        lineColor: PALETTE.amber,
      },
      head: [[
        'CAPA ID /\nFinding & Sec.',
        'Finding\nDescription',
        '5-Why Root\nCause Summary',
        'Immediate Corr. /\nCorrective Action',
        'Preventive\nAction Plan',
        'Assignee &\nDepartment',
        'Dates (Open /\nTarget / Actual / Close)',
        'Impl. / Verif. &\nEffectiveness',
        'Overdue\nStatus',
        'QMS Verifier &\nFinal Remarks',
      ]],
      body: capaRows.map((c) => [
        pdfText(`${c.capaId}\n${c.findingId}\n${c.sectionName}`),
        pdfText(c.findingDescription),
        pdfText(c.fiveWhysSummary),
        pdfText(`Imm: ${c.immediateCorrection}\nCA: ${c.correctiveAction}`),
        pdfText(c.preventiveAction),
        pdfText(`${c.responsiblePerson}\n${c.assignedDepartment}`),
        pdfText(`Open: ${c.openingDate}\nTarget: ${c.targetDate}\nActual: ${c.actualCompletionDate}\nClosed: ${c.closureDate}`),
        pdfText(`Impl: ${c.implementationStatus}\nVerif: ${c.verificationStatus}\nEff: ${c.effectivenessReview}`),
        pdfText(c.overdueLabel),
        pdfText(`Verifier: ${c.qmsVerifier}\n${c.finalRemarks}`),
      ]),
      columnStyles: {
        0: { cellWidth: 22, fontStyle: 'bold' },
        1: { cellWidth: 32 },
        2: { cellWidth: 30 },
        3: { cellWidth: 34 },
        4: { cellWidth: 27 },
        5: { cellWidth: 24 },
        6: { cellWidth: 28 },
        7: { cellWidth: 30 },
        8: { cellWidth: 18, halign: 'center' },
        9: { cellWidth: 32 },
      },
      didParseCell(data) {
        if (data.section === 'body') {
          if (data.column.index === 7) {
            const raw = String(data.cell.raw || '');
            drawStatusStyle(raw, data, 'capa');
          } else if (data.column.index === 8) {
            drawStatusStyle(String(data.cell.raw || ''), data, 'overdue');
          }
        }
      },
    });
  }

  // ========================================================================
  // SECTION 7: ISO 9001:2015 CLAUSE MAPPING (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '7. ISO 9001:2015 CLAUSE TRACEABILITY & ALIGNMENT',
    `Mapped Items: ${isoRows.length} | Buyer Standard: ${audit.buyerName} | Reference: ISO 9001:2015 Quality Management System`,
    PALETTE.indigo,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  // 8 columns summing to exactly 277 mm
  autoTable(doc, {
    ...baseTableOptions(PALETTE.indigo, y),
    head: [[
      'Item ID', 'Section', 'Checklist Audit Question', 'ISO 9001\nClause',
      'ISO Requirement Summary', 'Compliance\nResult', 'Finding ID', 'CAPA Reference',
    ]],
    body: isoRows.map((r) => [
      pdfText(r.itemId),
      pdfText(r.sectionName),
      pdfText(r.question),
      pdfText(r.isoClause),
      pdfText(r.requirementSummary),
      pdfText(r.complianceResult),
      pdfText(r.findingId),
      pdfText(r.capaReference),
    ]),
    columnStyles: {
      0: { cellWidth: 20, fontStyle: 'bold' },
      1: { cellWidth: 34 },
      2: { cellWidth: 66 },
      3: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 65 },
      5: { cellWidth: 24, halign: 'center' },
      6: { cellWidth: 22, halign: 'center' },
      7: { cellWidth: 24, halign: 'center' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 5) {
        drawStatusStyle(String(data.cell.raw || ''), data, 'result');
      }
    },
  });

  // ========================================================================
  // SECTION 8: MANAGEMENT ACTION PLAN (A4 LANDSCAPE)
  // ========================================================================
  doc.addPage('a4', 'landscape');
  y = drawSectionBanner(
    doc,
    '8. PRIORITIZED MANAGEMENT ACTION PLAN',
    `Executive Escalation Queue | Total Actions: ${actionPlanRows.length} | Sorted: Priority 1 (Critical) -> Priority 2 (High) -> Priority 3 (Medium)`,
    PALETTE.slateHeader,
    LANDSCAPE_CONTENT_W,
    CONTINUATION_TOP
  );

  // 11 columns summing to exactly 277 mm
  autoTable(doc, {
    ...baseTableOptions(PALETTE.slateHeader, y),
    styles: {
      font: 'helvetica',
      fontSize: 5.7,
      cellPadding: 1.35,
      textColor: PALETTE.textDark,
      lineColor: PALETTE.border,
      lineWidth: 0.14,
      overflow: 'linebreak',
      valign: 'top',
    },
    head: [[
      'Priority', 'ID', 'Department', 'Problem Observed', 'Business Impact',
      'Required Executive Action', 'Responsible\nManager', 'Target\nDate',
      'Resources Needed', 'Status', 'Follow-Up\nRemarks',
    ]],
    body: actionPlanRows.map((a) => [
      pdfText(a.priority),
      pdfText(a.findingId),
      pdfText(a.department),
      pdfText(a.problem),
      pdfText(a.businessImpact),
      pdfText(a.requiredAction),
      pdfText(a.responsibleManager),
      pdfText(a.targetDate),
      pdfText(a.resources),
      pdfText(a.currentStatus),
      pdfText(a.followUpRemarks),
    ]),
    columnStyles: {
      0: { cellWidth: 25, halign: 'center' },
      1: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 24 },
      3: { cellWidth: 36 },
      4: { cellWidth: 30 },
      5: { cellWidth: 42 },
      6: { cellWidth: 22 },
      7: { cellWidth: 18, halign: 'center' },
      8: { cellWidth: 26 },
      9: { cellWidth: 17, halign: 'center' },
      10: { cellWidth: 21 },
    },
    didParseCell(data) {
      if (data.section === 'body') {
        if (data.column.index === 0) {
          drawStatusStyle(String(data.cell.raw || ''), data, 'priority');
        } else if (data.column.index === 9) {
          drawStatusStyle(String(data.cell.raw || ''), data, 'capa');
        }
      }
    },
  });

  // ========================================================================
  // SECTION 9: AUDIT APPROVAL & SIGN-OFF RECORD (A4 PORTRAIT)
  // ========================================================================
  doc.addPage('a4', 'portrait');
  y = drawSectionBanner(
    doc,
    '9. FORMAL AUDIT APPROVAL & SIGN-OFF RECORD',
    `Document Control per ISO 9001:2015 Clause 7.5 | Audit Ref: ${audit.id} | Factory: ${meta.factoryName}`,
    PALETTE.navy,
    PORTRAIT_CONTENT_W,
    CONTINUATION_TOP
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...PALETTE.navy);
  doc.text('A. REPORT PREPARATION & AUDIT SNAPSHOT', MARGIN, y + 3.5);

  autoTable(doc, {
    startY: y + 5.5,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.2,
      cellPadding: 2.1,
      lineColor: PALETTE.border,
      lineWidth: 0.15,
      textColor: PALETTE.textDark,
    },
    columnStyles: {
      0: { cellWidth: 42, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      1: { cellWidth: 53 },
      2: { cellWidth: 42, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      3: { cellWidth: 53 },
    },
    body: [
      ['Prepared By', pdfText(audit.leadAuditor), 'Report Reference No.', pdfText(audit.id)],
      ['Audit Execution Date', pdfText(audit.auditDate), 'Report Generation Time', generatedTimestamp],
      ['Buyer / Brand', pdfText(audit.buyerName), 'Audit Scope', pdfText(`${audit.floor} / ${audit.line}`)],
      ['Overall Score & Status', pdfText(`${scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'N/A'} (${getStatusLabel(scoreSummary.overallStatus)})`), 'Publication Status', pdfText(audit.status)],
      ['Critical Findings', `${scoreSummary.criticalCount}`, 'Open / Overdue CAPAs', `${openCapa} open (${overdueCapa} overdue)`],
    ],
  });

  y = getLastTableY(doc, y + 40) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...PALETTE.navy);
  doc.text('B. OFFICIAL APPROVAL & AUTHORIZATION CHAIN', MARGIN, y + 3.5);

  autoTable(doc, {
    startY: y + 5.5,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7,
      cellPadding: 2.5,
      lineColor: PALETTE.border,
      lineWidth: 0.2,
      textColor: PALETTE.textDark,
      valign: 'middle',
      minCellHeight: 19,
    },
    headStyles: {
      fillColor: PALETTE.navyLight,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: 7,
      halign: 'center',
      minCellHeight: 8,
    },
    head: [['Role / Authority', 'Name of Official', 'Title / Department', 'Status', 'Date', 'Signature / Official Stamp']],
    body: signOffEntries.map((s) => [
      pdfText(s.role),
      pdfText(s.officialName),
      pdfText(s.titleDept),
      pdfText(s.approvalStatus),
      pdfText(s.signOffDate),
      pdfText(s.signatureText),
    ]),
    columnStyles: {
      0: { cellWidth: 28, fontStyle: 'bold' },
      1: { cellWidth: 30, fontStyle: 'bold' },
      2: { cellWidth: 36 },
      3: { cellWidth: 28, halign: 'center' },
      4: { cellWidth: 21, halign: 'center' },
      5: { cellWidth: 47, halign: 'center', textColor: PALETTE.textMuted, fontStyle: 'italic' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 3) {
        const val = String(data.cell.raw || '').toUpperCase();
        if (val.includes('APPROVED') || val.includes('COMPLETED') || val.includes('GRANTED')) {
          data.cell.styles.fillColor = PALETTE.greenBg;
          data.cell.styles.textColor = PALETTE.greenText;
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.fillColor = PALETTE.yellowBg;
          data.cell.styles.textColor = PALETTE.yellowText;
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  y = getLastTableY(doc, y + 90) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...PALETTE.navy);
  doc.text('C. MANDATORY ACTION SUMMARY & FINAL REMARKS', MARGIN, y + 3.5);

  autoTable(doc, {
    startY: y + 5.5,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.2,
      cellPadding: 3,
      lineColor: PALETTE.border,
      lineWidth: 0.2,
      textColor: PALETTE.textDark,
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 48, fillColor: PALETTE.panelBg, fontStyle: 'bold', textColor: PALETTE.textBody },
      1: { cellWidth: 142 },
    },
    body: [
      [
        'Mandatory Safety Policy',
        'A high overall compliance score does NOT override critical product safety findings. Any open critical deficiency requires immediate containment, 100% affected-lot screening, and verified CAPA closure within 24 hours.',
      ],
      [
        'Corrective Action Status',
        `${ncRows.length} actionable finding(s) recorded | ${openCapa} CAPA item(s) currently open | ${overdueCapa} overdue CAPA item(s). Follow-up verification shall be reviewed in the weekly QMS management meeting.`,
      ],
      [
        'Final Management Remarks',
        pdfText(
          audit.generalRemarks,
          'Pending final executive review and management sign-off upon closure of critical and major CAPAs.'
        ),
      ],
    ],
  });

  y = getLastTableY(doc, y + 40) + 9;

  // Official Verification Footer Box
  doc.setFillColor(...PALETTE.panelBg);
  doc.setDrawColor(...PALETTE.navy);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN, y, PORTRAIT_CONTENT_W, 20, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PALETTE.navy);
  doc.text('OFFICIAL QUALITY MANAGEMENT SYSTEM VERIFICATION', MARGIN + PORTRAIT_CONTENT_W / 2, y + 6.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...PALETTE.textBody);
  doc.text(
    pdfText(`${meta.factoryName}  |  ${meta.registrationNumber}  |  ${meta.isoCertifications}`),
    MARGIN + PORTRAIT_CONTENT_W / 2,
    y + 11.4,
    { align: 'center' }
  );
  doc.setFontSize(6.2);
  doc.setTextColor(...PALETTE.textMuted);
  doc.text(
    `Controlled Document ID: ${pdfText(audit.id)}  |  Generated: ${generatedTimestamp}  |  Authorized Digital Export (PDF)`,
    MARGIN + PORTRAIT_CONTENT_W / 2,
    y + 16,
    { align: 'center' }
  );

  // ========================================================================
  // FINAL PASS: RUNNING HEADERS & FOOTERS (PORTRAIT & LANDSCAPE AWARE)
  // ========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // Running Header (pages 2+ so Cover Page stays bold and uncluttered)
    if (p > 1) {
      doc.setDrawColor(...PALETTE.border);
      doc.setLineWidth(0.2);
      doc.line(MARGIN, 11.5, pageW - MARGIN, 11.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...PALETTE.navy);
      doc.text(pdfText(`${meta.factoryName}  |  Official Audit Report`), MARGIN, 9.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...PALETTE.textMuted);
      doc.text(
        pdfText(`Audit Ref: ${audit.id}  |  Buyer: ${audit.buyerName}  |  Date: ${audit.auditDate}`),
        pageW - MARGIN,
        9.2,
        { align: 'right' }
      );
    }

    // Running Footer (every page)
    const footerLineY = pageH - 9.5;
    doc.setDrawColor(...PALETTE.border);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, footerLineY, pageW - MARGIN, footerLineY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(...PALETTE.textMuted);
    doc.text(
      `Confidential - Official Audit Record  |  Generated: ${generatedTimestamp}`,
      MARGIN,
      pageH - 5.5
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...PALETTE.navyLight);
    doc.text(`Page ${p} of ${totalPages}`, pageW - MARGIN, pageH - 5.5, { align: 'right' });
  }

  return doc;
}

/**
 * Generates and downloads the complete official multi-page corporate PDF audit report.
 * Returns the standardized filename downloaded.
 */
export async function exportAuditToPdf(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<string> {
  const doc = generateAuditPdfDocument(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    factorySettings
  );
  const filename = getStandardAuditFilename(audit, 'Official_Report', 'pdf');
  doc.save(filename);
  return filename;
}

import ExcelJS from 'exceljs';
import {
  AuditRecord,
  ChecklistItem,
  AuditSection,
  FactorySettings,
} from '../types/audit';
import { ScoreSummary } from './scoringEngine';
import {
  getStandardAuditFilename,
  getGeneratedTimestampBst,
  getFactoryMeta,
  getOpenCapaCount,
  getOverdueCapaCount,
  calculateOverdueDays,
  parseDateForExcel,
  buildScorecardRows,
  buildDetailedChecklistRows,
  buildNonComplianceRows,
  buildPhotoEvidenceRows,
  buildCapaTrackerRows,
  buildIsoMappingRows,
  buildActionPlanRows,
  buildSignOffEntries,
} from './reportData';

// Re-export helpers so existing callers keep working seamlessly
export { getStandardAuditFilename, calculateOverdueDays };

// -------------------------------------------------------------
// CORPORATE COLOR PALETTE & STYLE CONSTANTS
// -------------------------------------------------------------
const COLORS = {
  navy: 'FF0F172A',
  navyLight: 'FF1E3A5F',
  slateHeader: 'FF1E293B',
  crimsonHeader: 'FF7F1D1D',
  amberHeader: 'FF92400E',
  indigoHeader: 'FF3730A3',
  tealHeader: 'FF0F766E',
  metaBg: 'FFF1F5F9',
  metaLabelText: 'FF334155',
  zebraBg: 'FFF8FAFC',
  white: 'FFFFFFFF',
  totalsBg: 'FFE2E8F0',
  borderLight: 'FFCBD5E1',
  borderDark: 'FF0F172A',
  textDark: 'FF0F172A',
  textBody: 'FF1E293B',
  textMuted: 'FF64748B',
  greenBg: 'FFDCFCE7',
  greenText: 'FF166534',
  yellowBg: 'FFFEF3C7',
  yellowText: 'FF92400E',
  redBg: 'FFFEE2E2',
  redText: 'FF991B1B',
  blueBg: 'FFDBEAFE',
  blueText: 'FF1E40AF',
  grayBg: 'FFF1F5F9',
  grayText: 'FF475569',
};

const FONT_NAME = 'Calibri';

const THIN_BORDER: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: COLORS.borderLight },
};

const MEDIUM_DARK_BORDER: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: COLORS.borderDark },
};

const CELL_BORDERS: Partial<ExcelJS.Borders> = {
  top: THIN_BORDER,
  left: THIN_BORDER,
  bottom: THIN_BORDER,
  right: THIN_BORDER,
};

const HEADER_BORDERS: Partial<ExcelJS.Borders> = {
  top: MEDIUM_DARK_BORDER,
  left: { style: 'thin', color: { argb: 'FF475569' } },
  bottom: MEDIUM_DARK_BORDER,
  right: { style: 'thin', color: { argb: 'FF475569' } },
};

const TOTALS_BORDERS: Partial<ExcelJS.Borders> = {
  top: MEDIUM_DARK_BORDER,
  left: THIN_BORDER,
  bottom: { style: 'double', color: { argb: COLORS.borderDark } },
  right: THIN_BORDER,
};

function solidFill(argb: string): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb },
  };
}

/**
 * Estimates a generous Excel row height (in points) for wrapped text across multiple columns,
 * accounting for explicit line breaks and wider Unicode scripts (e.g. Bengali).
 */
function estimateRowHeight(
  values: unknown[],
  colWidths: number[],
  fontSize = 9.5,
  isHeader = false
): number {
  const lineHeightPt = fontSize * 1.48;
  const paddingPt = isHeader ? 14 : 10;
  const minHeight = isHeader ? 34 : 22;

  let maxLines = 1;

  for (let i = 0; i < values.length; i++) {
    const raw = values[i];
    if (raw === null || raw === undefined || raw === '') continue;
    const text = raw instanceof Date ? '2026-10-14' : String(raw);
    const colWidth = Math.max(8, colWidths[i] || 14);
    // Conservative effective characters per Excel column width unit for Calibri 9.5pt
    const hasBengali = /[\u0980-\u09FF]/.test(text);
    const widthScale = hasBengali ? 0.78 : isHeader ? 0.92 : 1.02;
    const charsPerLine = Math.max(5, Math.floor((colWidth - 2.0) * widthScale * (9.5 / fontSize)));

    let lines = 0;
    const paragraphs = text.split('\n');
    for (const p of paragraphs) {
      if (!p.trim()) {
        lines += 1;
        continue;
      }
      // Word-wrap aware line counting
      const words = p.split(/\s+/);
      let currentLen = 0;
      let pLines = 1;
      for (const word of words) {
        const wLen = word.length;
        if (currentLen === 0) {
          if (wLen > charsPerLine) {
            pLines += Math.ceil(wLen / charsPerLine) - 1;
            currentLen = wLen % charsPerLine || charsPerLine;
          } else {
            currentLen = wLen;
          }
        } else if (currentLen + 1 + wLen <= charsPerLine) {
          currentLen += 1 + wLen;
        } else {
          pLines += 1;
          if (wLen > charsPerLine) {
            pLines += Math.ceil(wLen / charsPerLine) - 1;
            currentLen = wLen % charsPerLine || charsPerLine;
          } else {
            currentLen = wLen;
          }
        }
      }
      lines += pLines;
    }

    if (lines > maxLines) maxLines = lines;
  }

  return Math.min(409, Math.max(minHeight, Math.ceil(maxLines * lineHeightPt + paddingPt)));
}

/**
 * Returns semantic fill + font color for audit/CAPA/priority status badges
 */
function getStatusColors(value: unknown): { bg: string; text: string; italic?: boolean } | null {
  const s = String(value || '').trim().toUpperCase();
  if (!s) return null;

  if (
    s === 'GREEN' ||
    s === 'COMPLIANT' ||
    s === 'VERIFIED & CLOSED' ||
    s === 'COMPLETED' ||
    s === 'APPROVED & PUBLISHED' ||
    s === 'APPROVED & VERIFIED' ||
    s === 'COMPLETED & SUBMITTED' ||
    s === 'EXECUTIVE APPROVAL GRANTED' ||
    s === 'CONFORMING' ||
    s === 'CLOSED'
  ) {
    return { bg: COLORS.greenBg, text: COLORS.greenText };
  }

  if (
    s === 'YELLOW' ||
    s === 'PARTIALLY COMPLIANT' ||
    s === 'IN PROGRESS' ||
    s === 'UNDER REVIEW' ||
    s === 'UNDER QMS REVIEW' ||
    s === 'SUBMITTED FOR VERIFICATION' ||
    s === 'MAJOR' ||
    s.startsWith('PRIORITY 2') ||
    s === 'PENDING FINAL SIGN-OFF' ||
    s === 'BEFORE'
  ) {
    return { bg: COLORS.yellowBg, text: COLORS.yellowText };
  }

  if (
    s === 'RED' ||
    s === 'NON-COMPLIANT' ||
    s === 'CRITICAL' ||
    s.startsWith('PRIORITY 1') ||
    s === 'REJECTED' ||
    s.includes('OVERDUE') ||
    s === 'CRITICAL ATTENTION REQUIRED'
  ) {
    return { bg: COLORS.redBg, text: COLORS.redText };
  }

  if (s === 'OPEN' || s.startsWith('PRIORITY 3') || s === 'AFTER' || s === 'CAPA ASSIGNED') {
    return { bg: COLORS.blueBg, text: COLORS.blueText };
  }

  if (
    s === 'NOT_ASSESSED' ||
    s === 'NOT ASSESSED' ||
    s === 'NOT APPLICABLE' ||
    s === 'NOT VERIFIED' ||
    s === 'N/A' ||
    s === 'MINOR'
  ) {
    return { bg: COLORS.grayBg, text: COLORS.grayText, italic: true };
  }

  return null;
}

/**
 * Applies Excel print setup, margins, running header & footer, and optional repeating header rows
 */
function configureSheetPrint(
  ws: ExcelJS.Worksheet,
  opts: {
    orientation: 'portrait' | 'landscape';
    colCount: number;
    rowCount: number;
    companyName: string;
    auditRef: string;
    auditDate: string;
    generatedAt: string;
    repeatHeaderRow?: number;
    showGridLines?: boolean;
  }
) {
  ws.views = [
    {
      ...ws.views[0],
      showGridLines: opts.showGridLines ?? false,
    },
  ];

  const lastCol = ws.getColumn(opts.colCount).letter;
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: opts.orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.62,
      bottom: 0.62,
      header: 0.25,
      footer: 0.25,
    },
    printArea: `A1:${lastCol}${opts.rowCount}`,
    printTitlesRow: opts.repeatHeaderRow
      ? `${opts.repeatHeaderRow}:${opts.repeatHeaderRow}`
      : undefined,
  };

  const safeCompany = opts.companyName.replace(/&/g, '&&');
  const safeSheet = ws.name.replace(/&/g, '&&');

  ws.headerFooter = {
    oddHeader: `&L&"Calibri,Bold"&9${safeCompany}&R&"Calibri,Regular"&8Audit Ref: ${opts.auditRef}  |  Date: ${opts.auditDate}`,
    oddFooter: `&L&"Calibri,Regular"&8Confidential — Generated: ${opts.generatedAt}&C&"Calibri,Regular"&8${safeSheet}&R&"Calibri,Bold"&8Page &P of &N`,
  };
}

/**
 * Writes a unified deep-navy corporate title banner across the full width of a worksheet
 */
function addBanner(
  ws: ExcelJS.Worksheet,
  colCount: number,
  title: string,
  subtitle: string,
  metaLine: string,
  accentColor: string = COLORS.navy
): number {
  const r1 = ws.addRow([title]);
  ws.mergeCells(r1.number, 1, r1.number, colCount);
  r1.height = 30;
  const c1 = ws.getCell(r1.number, 1);
  c1.font = { name: FONT_NAME, size: 14, bold: true, color: { argb: COLORS.white } };
  c1.fill = solidFill(accentColor);
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

  const r2 = ws.addRow([subtitle]);
  ws.mergeCells(r2.number, 1, r2.number, colCount);
  r2.height = 20;
  const c2 = ws.getCell(r2.number, 1);
  c2.font = { name: FONT_NAME, size: 10, bold: false, color: { argb: 'FFE2E8F0' } };
  c2.fill = solidFill(COLORS.navyLight);
  c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

  const r3 = ws.addRow([metaLine]);
  ws.mergeCells(r3.number, 1, r3.number, colCount);
  r3.height = 20;
  const c3 = ws.getCell(r3.number, 1);
  c3.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: COLORS.metaLabelText } };
  c3.fill = solidFill(COLORS.metaBg);
  c3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  for (let col = 1; col <= colCount; col++) {
    ws.getCell(r3.number, col).border = {
      bottom: { style: 'thin', color: { argb: COLORS.borderDark } },
    };
  }

  const spacer = ws.addRow([]);
  spacer.height = 8;
  return spacer.number;
}

/**
 * Adds a full-width section heading bar
 */
function addSectionBar(
  ws: ExcelJS.Worksheet,
  colCount: number,
  label: string,
  fillArgb: string = COLORS.navyLight
): number {
  const row = ws.addRow([label]);
  ws.mergeCells(row.number, 1, row.number, colCount);
  row.height = 24;
  const cell = ws.getCell(row.number, 1);
  cell.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: COLORS.white } };
  cell.fill = solidFill(fillArgb);
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  for (let col = 1; col <= colCount; col++) {
    ws.getCell(row.number, col).border = {
      top: THIN_BORDER,
      bottom: THIN_BORDER,
      left: col === 1 ? THIN_BORDER : undefined,
      right: col === colCount ? THIN_BORDER : undefined,
    };
  }
  return row.number;
}

/**
 * Adds a styled data table with bold headers, freeze panes, AutoFilter, zebra rows,
 * conditional status colors, dynamic row heights, and typed Excel numbers/dates.
 */
function addStyledTable(
  ws: ExcelJS.Worksheet,
  opts: {
    headers: string[];
    colWidths: number[];
    alignments: Array<'left' | 'center' | 'right'>;
    rows: unknown[][];
    headerFill?: string;
    numFmts?: Record<number, string>; // 0-indexed column -> numFmt
    statusCols?: number[]; // 0-indexed columns to apply semantic color badges
    freezeHeader?: boolean;
    autoFilter?: boolean;
    totalsRow?: unknown[];
  }
): { headerRowNum: number; lastRowNum: number } {
  const headerFill = opts.headerFill || COLORS.slateHeader;

  const hRow = ws.addRow(opts.headers);
  const headerRowNum = hRow.number;
  hRow.height = estimateRowHeight(opts.headers, opts.colWidths, 9.5, true);

  opts.headers.forEach((_, idx) => {
    const cell = hRow.getCell(idx + 1);
    cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: COLORS.white } };
    cell.fill = solidFill(headerFill);
    cell.alignment = {
      vertical: 'middle',
      horizontal: opts.alignments[idx] === 'right' ? 'right' : opts.alignments[idx] === 'center' ? 'center' : 'left',
      wrapText: true,
    };
    cell.border = HEADER_BORDERS;
  });

  opts.rows.forEach((rowData, rIdx) => {
    const row = ws.addRow(rowData);
    row.height = estimateRowHeight(rowData, opts.colWidths, 9.2, false);
    const isEven = rIdx % 2 === 1;

    rowData.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      const isStatus = opts.statusCols?.includes(cIdx);
      const statusStyle = isStatus ? getStatusColors(val) : null;

      cell.font = {
        name: FONT_NAME,
        size: 9.2,
        bold: Boolean(statusStyle && !statusStyle.italic),
        italic: Boolean(statusStyle?.italic),
        color: { argb: statusStyle ? statusStyle.text : COLORS.textBody },
      };
      cell.fill = solidFill(
        statusStyle ? statusStyle.bg : isEven ? COLORS.zebraBg : COLORS.white
      );
      cell.alignment = {
        vertical: 'middle',
        horizontal: opts.alignments[cIdx] || 'left',
        wrapText: true,
      };
      cell.border = CELL_BORDERS;

      const fmt = opts.numFmts?.[cIdx];
      if (fmt && (typeof val === 'number' || val instanceof Date)) {
        cell.numFmt = fmt;
      } else if (val instanceof Date) {
        cell.numFmt = 'yyyy-mm-dd';
      }
    });
  });

  let lastRowNum = headerRowNum + opts.rows.length;

  if (opts.totalsRow) {
    const tRow = ws.addRow(opts.totalsRow);
    tRow.height = 25;
    opts.totalsRow.forEach((val, cIdx) => {
      const cell = tRow.getCell(cIdx + 1);
      const statusStyle = opts.statusCols?.includes(cIdx) ? getStatusColors(val) : null;
      cell.font = {
        name: FONT_NAME,
        size: 9.5,
        bold: true,
        color: { argb: statusStyle ? statusStyle.text : COLORS.textDark },
      };
      cell.fill = solidFill(statusStyle ? statusStyle.bg : COLORS.totalsBg);
      cell.alignment = {
        vertical: 'middle',
        horizontal: opts.alignments[cIdx] || 'left',
        wrapText: true,
      };
      cell.border = TOTALS_BORDERS;
      const fmt = opts.numFmts?.[cIdx];
      if (fmt && typeof val === 'number') {
        cell.numFmt = fmt;
      }
    });
    lastRowNum = tRow.number;
  }

  if (opts.freezeHeader !== false) {
    ws.views = [
      {
        state: 'frozen',
        ySplit: headerRowNum,
        xSplit: 0,
        showGridLines: true,
      },
    ];
  }

  if (opts.autoFilter !== false && opts.rows.length > 0) {
    const lastColLetter = ws.getColumn(opts.headers.length).letter;
    ws.autoFilter = `A${headerRowNum}:${lastColLetter}${headerRowNum + opts.rows.length}`;
  }

  return { headerRowNum, lastRowNum };
}

/**
 * Safely embeds a base64 PNG/JPEG logo into the top-right corner of the executive summary sheet
 */
function tryAddLogoImage(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, dataUrl?: string) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  const match = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(dataUrl);
  if (!match) return; // Skip SVG/WebP that ExcelJS cannot embed natively
  try {
    const ext = match[1].toLowerCase() === 'jpg' ? 'jpeg' : (match[1].toLowerCase() as 'png' | 'jpeg');
    const imageId = wb.addImage({
      base64: dataUrl,
      extension: ext,
    });
    ws.addImage(imageId, {
      tl: { col: 5.5, row: 0.12 },
      ext: { width: 132, height: 34 },
    });
  } catch {
    // Never fail workbook generation due to an unsupported logo image
  }
}

/**
 * Helper to trigger a clean browser file download from an ExcelJS Workbook
 */
async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// -------------------------------------------------------------
// BUILD COMPLETE 9-WORKSHEET CORPORATE EXCEL WORKBOOK
// -------------------------------------------------------------
export async function generateCompleteAuditWorkbook(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<{ workbook: ExcelJS.Workbook; filename: string }> {
  const wb = new ExcelJS.Workbook();
  const meta = getFactoryMeta(audit, factorySettings);
  const generatedAt = getGeneratedTimestampBst();
  const openCapas = getOpenCapaCount(audit);
  const overdueCapas = getOverdueCapaCount(audit);

  wb.creator = meta.appName;
  wb.lastModifiedBy = audit.leadAuditor || meta.contactPerson || meta.appName;
  wb.created = new Date();
  wb.modified = new Date();
  wb.company = meta.companyName !== 'N/A' ? meta.companyName : meta.factoryName;
  wb.title = `${meta.factoryName} — ${audit.auditType} (${audit.id})`;
  wb.subject = `${meta.appName} — Compliance & QMS Audit Report`;

  const scorecardData = buildScorecardRows(audit, sections, checklistItems, scoreSummary);
  const checklistData = buildDetailedChecklistRows(audit, checklistItems);
  const ncData = buildNonComplianceRows(audit, checklistItems);
  const photoData = buildPhotoEvidenceRows(audit, checklistItems);
  const capaData = buildCapaTrackerRows(audit, checklistItems);
  const isoData = buildIsoMappingRows(audit, checklistItems);
  const actionPlanData = buildActionPlanRows(audit, checklistItems);
  const signOffData = buildSignOffEntries(audit, factorySettings);

  // =============================================================
  // SHEET 1: EXECUTIVE SUMMARY (Portrait A4 Presentation Layout)
  // =============================================================
  const wsExec = wb.addWorksheet('1. Executive Summary', {
    properties: { tabColor: { argb: COLORS.navy } },
  });
  const execWidths = [28, 30, 14, 15, 19, 17, 30];
  wsExec.columns = execWidths.map((w) => ({ width: w }));

  addBanner(
    wsExec,
    7,
    `${meta.factoryName.toUpperCase()}`,
    'BUYER COMPLIANCE & QUALITY MANAGEMENT SYSTEM (QMS) AUDIT REPORT — EXECUTIVE SUMMARY',
    `Audit Ref: ${audit.id}   |   Buyer: ${audit.buyerName}   |   Audit Date: ${audit.auditDate} ${audit.auditTime}   |   Generated: ${generatedAt}   |   STRICTLY CONFIDENTIAL`,
    COLORS.navy
  );
  tryAddLogoImage(wb, wsExec, meta.factoryLogo);

  // Overall Score Highlight Strip
  const kpiHeaderRow = wsExec.addRow([
    'OVERALL AUDIT SCORE',
    'RATING STATUS',
    'SECTIONS',
    'ASSESSED',
    'CRITICAL FINDINGS',
    'OPEN CAPA',
    'OVERDUE CAPA / APPROVAL',
  ]);
  kpiHeaderRow.height = 20;
  kpiHeaderRow.eachCell((cell) => {
    cell.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: COLORS.metaLabelText } };
    cell.fill = solidFill(COLORS.metaBg);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = CELL_BORDERS;
  });

  const overallColor = getStatusColors(scoreSummary.overallStatus) || {
    bg: COLORS.grayBg,
    text: COLORS.grayText,
  };
  const kpiValRow = wsExec.addRow([
    scoreSummary.overallScore !== null ? scoreSummary.overallScore / 100 : 'Not Assessed',
    scoreSummary.overallStatus,
    sections.length,
    `${scoreSummary.totalAssessed} / ${scoreSummary.totalQuestions}`,
    scoreSummary.criticalCount,
    openCapas,
    `${overdueCapas} Overdue | ${audit.status}`,
  ]);
  kpiValRow.height = 30;
  kpiValRow.eachCell((cell, colNum) => {
    let bg = COLORS.white;
    let text = COLORS.textDark;
    if (colNum === 1 || colNum === 2) {
      bg = overallColor.bg;
      text = overallColor.text;
    } else if (colNum === 5 && scoreSummary.criticalCount > 0) {
      bg = COLORS.redBg;
      text = COLORS.redText;
    } else if (colNum === 6 && openCapas > 0) {
      bg = COLORS.yellowBg;
      text = COLORS.yellowText;
    }
    cell.font = { name: FONT_NAME, size: colNum === 1 ? 13 : 10, bold: true, color: { argb: text } };
    cell.fill = solidFill(bg);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = HEADER_BORDERS;
    if (colNum === 1 && typeof cell.value === 'number') {
      cell.numFmt = '0.00%';
    }
  });

  if (scoreSummary.criticalCount > 0) {
    const warnRow = wsExec.addRow([
      `CRITICAL SAFETY WARNING (${scoreSummary.criticalCount} Detected): A high overall score NEVER overrides mandatory product safety, broken needle accountability, or child safety non-compliances. Immediate 24-hour management containment is mandatory.`,
    ]);
    wsExec.mergeCells(warnRow.number, 1, warnRow.number, 7);
    warnRow.height = 28;
    const wc = wsExec.getCell(warnRow.number, 1);
    wc.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.redText } };
    wc.fill = solidFill(COLORS.redBg);
    wc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    for (let col = 1; col <= 7; col++) {
      wsExec.getCell(warnRow.number, col).border = {
        top: { style: 'thin', color: { argb: COLORS.redText } },
        bottom: { style: 'thin', color: { argb: COLORS.redText } },
        left: col === 1 ? { style: 'medium', color: { argb: COLORS.redText } } : undefined,
        right: col === 7 ? { style: 'thin', color: { argb: COLORS.redText } } : undefined,
      };
    }
  }

  wsExec.addRow([]).height = 8;

  // Factory & Audit Identification Block (clean 2-column merged grid)
  addSectionBar(wsExec, 7, '1. FACTORY & AUDIT IDENTIFICATION');

  const idPairs: Array<[string, unknown, string, unknown]> = [
    ['Factory Name', meta.factoryName, 'Buyer Name', audit.buyerName],
    ['Company Name', meta.companyName, 'Audit Reference No.', audit.id],
    ['Factory Address', meta.factoryAddress, 'Audit Date & Time', `${audit.auditDate} ${audit.auditTime}`],
    ['Contact Person / Dept.', `${meta.contactPerson} • ${meta.department}`, 'Audit Type', audit.auditType],
    ['Contact Phone / Email', `${meta.contactPhone} • ${meta.contactEmail}`, 'Checklist Standard', audit.checklistVersion],
    ['Registration No.', meta.registrationNumber, 'Inspection Scope', `${audit.floor} • ${audit.module} • ${audit.line}`],
    ['Official Website', meta.website, 'Order / PO Number', audit.orderOrPoNumber || 'N/A'],
    ['Head of Quality & QMS', meta.headOfQMS, 'Style Number', audit.styleNumber || 'N/A'],
    ['Active Certifications', meta.isoCertifications, 'Yarn Lot Number', audit.yarnLotNumber || 'N/A'],
    ['Additional Information', meta.additionalInfo, 'Approval Status', audit.status],
    ['Lead Auditor', audit.leadAuditor || 'N/A', 'Co-Auditor', audit.coAuditor || 'N/A'],
  ];

  idPairs.forEach(([l1, v1, l2, v2], idx) => {
    const r = wsExec.addRow([l1, v1, '', '', l2, v2, '']);
    wsExec.mergeCells(r.number, 2, r.number, 4);
    wsExec.mergeCells(r.number, 6, r.number, 7);
    r.height = estimateRowHeight([l1, v1, '', '', l2, v2, ''], [28, 59, 0, 0, 19, 47, 0], 9.2, false);

    const bg = idx % 2 === 1 ? COLORS.zebraBg : COLORS.white;
    const lc1 = r.getCell(1);
    lc1.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    lc1.fill = solidFill(COLORS.metaBg);
    lc1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

    const vc1 = r.getCell(2);
    vc1.font = { name: FONT_NAME, size: 9.2, bold: idx === 0, color: { argb: COLORS.textDark } };
    vc1.fill = solidFill(bg);
    vc1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

    const lc2 = r.getCell(5);
    lc2.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    lc2.fill = solidFill(COLORS.metaBg);
    lc2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

    const vc2 = r.getCell(6);
    const v2Status = idx === 9 ? getStatusColors(v2) : null;
    vc2.font = {
      name: FONT_NAME,
      size: 9.2,
      bold: idx === 1 || Boolean(v2Status),
      color: { argb: v2Status ? v2Status.text : COLORS.textDark },
    };
    vc2.fill = solidFill(v2Status ? v2Status.bg : bg);
    vc2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };

    for (let col = 1; col <= 7; col++) {
      r.getCell(col).border = CELL_BORDERS;
    }
  });

  wsExec.addRow([]).height = 8;

  // Performance Metrics Breakdown Block
  addSectionBar(wsExec, 7, '2. EXECUTIVE PERFORMANCE & COMPLIANCE METRICS');
  const metricPairs: Array<[string, number | string, string, number | string, string?]> = [
    ['Total Checklist Questions', scoreSummary.totalQuestions, 'Green Sections (>80%)', scoreSummary.greenSectionsCount, '#,##0'],
    ['Total Applicable Questions', scoreSummary.totalApplicable, 'Yellow Sections (50%–80%)', scoreSummary.yellowSectionsCount, '#,##0'],
    ['Total Questions Assessed', scoreSummary.totalAssessed, 'Red Sections (<50%)', scoreSummary.redSectionsCount, '#,##0'],
    ['Compliant Checkpoints (100 pts)', scoreSummary.compliantCount, 'Not Assessed Sections', scoreSummary.notAssessedSectionsCount, '#,##0'],
    ['Partially Compliant (50 pts)', scoreSummary.partialCount, 'Critical Safety Findings', scoreSummary.criticalCount, '#,##0'],
    ['Non-Compliant Findings (0 pts)', scoreSummary.nonCompliantCount, 'Open CAPA Actions', openCapas, '#,##0'],
    ['Not Applicable (Excluded)', scoreSummary.naCount, 'Overdue CAPA Actions', overdueCapas, '#,##0'],
    ['Pending / Not Verified Items', scoreSummary.notVerifiedCount, 'Rating Banding Standard', 'GREEN >80% | YELLOW 50–80% | RED <50%'],
  ];

  metricPairs.forEach(([l1, v1, l2, v2, fmt], idx) => {
    const r = wsExec.addRow([l1, v1, '', '', l2, v2, '']);
    wsExec.mergeCells(r.number, 2, r.number, 4);
    wsExec.mergeCells(r.number, 6, r.number, 7);
    r.height = 22;
    const bg = idx % 2 === 1 ? COLORS.zebraBg : COLORS.white;

    const lc1 = r.getCell(1);
    lc1.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    lc1.fill = solidFill(COLORS.metaBg);
    lc1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const vc1 = r.getCell(2);
    vc1.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: COLORS.textDark } };
    vc1.fill = solidFill(bg);
    vc1.alignment = { vertical: 'middle', horizontal: 'center' };
    if (typeof v1 === 'number') vc1.numFmt = '#,##0';

    const lc2 = r.getCell(5);
    lc2.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    lc2.fill = solidFill(COLORS.metaBg);
    lc2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const vc2 = r.getCell(6);
    vc2.font = {
      name: FONT_NAME,
      size: typeof v2 === 'number' ? 9.5 : 8.5,
      bold: true,
      color: {
        argb:
          (l2 === 'Critical Safety Findings' || l2 === 'Overdue CAPA Actions' || l2 === 'Red Sections (<50%)') &&
          typeof v2 === 'number' &&
          v2 > 0
            ? COLORS.redText
            : COLORS.textDark,
      },
    };
    vc2.fill = solidFill(bg);
    vc2.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    if (fmt && typeof v2 === 'number') vc2.numFmt = fmt;

    for (let col = 1; col <= 7; col++) {
      r.getCell(col).border = CELL_BORDERS;
    }
  });

  wsExec.addRow([]).height = 8;

  // Section-wise Scorecard Preview inside Executive Summary
  addSectionBar(wsExec, 7, '3. SECTION-WISE SCORECARD PREVIEW');
  addStyledTable(wsExec, {
    headers: ['#', 'Audit Section Name', 'Questions', 'Score %', 'Rating Status', 'Critical Findings', 'Remarks'],
    colWidths: execWidths,
    alignments: ['center', 'left', 'center', 'center', 'center', 'center', 'left'],
    rows: scorecardData.map((s) => [
      s.serial,
      s.sectionName,
      s.totalQuestions,
      s.scorePercentage !== null ? s.scorePercentage / 100 : 'Not Assessed',
      s.status,
      s.criticalCount,
      s.criticalCount > 0
        ? 'CRITICAL ATTENTION REQUIRED'
        : s.status === 'GREEN'
        ? 'Conforming'
        : s.status === 'NOT_ASSESSED'
        ? 'Not yet evaluated'
        : 'Requires CAPA',
    ]),
    numFmts: { 0: '0', 2: '#,##0', 3: '0.0%', 5: '#,##0' },
    statusCols: [4, 6],
    freezeHeader: false,
    autoFilter: false,
    totalsRow: [
      '',
      'OVERALL AUDIT TOTAL / SCORE',
      scoreSummary.totalQuestions,
      scoreSummary.overallScore !== null ? scoreSummary.overallScore / 100 : 'Not Assessed',
      scoreSummary.overallStatus,
      scoreSummary.criticalCount,
      `${openCapas} Open CAPA | ${overdueCapas} Overdue`,
    ],
  });

  wsExec.addRow([]).height = 8;
  addSectionBar(wsExec, 7, '4. EXECUTIVE MANAGEMENT REMARKS');
  const remarksText =
    audit.generalRemarks ||
    'Audit completed per export garment compliance standards. Management review required for open CAPA findings.';
  const remRow = wsExec.addRow([remarksText]);
  wsExec.mergeCells(remRow.number, 1, remRow.number, 7);
  remRow.height = estimateRowHeight([remarksText], [execWidths.reduce((a, b) => a + b, 0)], 9.5, false) + 6;
  const rc = remRow.getCell(1);
  rc.font = { name: FONT_NAME, size: 9.5, color: { argb: COLORS.textBody } };
  rc.fill = solidFill(COLORS.zebraBg);
  rc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  for (let col = 1; col <= 7; col++) {
    remRow.getCell(col).border = CELL_BORDERS;
  }

  configureSheetPrint(wsExec, {
    orientation: 'portrait',
    colCount: 7,
    rowCount: wsExec.rowCount,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    showGridLines: false,
  });

  // =============================================================
  // SHEET 2: SECTION-WISE SCORECARD (Landscape A4)
  // =============================================================
  const wsScore = wb.addWorksheet('2. Section-wise Scorecard', {
    properties: { tabColor: { argb: 'FF2563EB' } },
  });
  const scoreWidths = [8, 34, 11, 11, 11, 12, 12, 10, 10, 12, 11, 14, 15, 11, 10, 11, 38];
  wsScore.columns = scoreWidths.map((w) => ({ width: w }));

  addBanner(
    wsScore,
    17,
    `SECTION-WISE PERFORMANCE SCORECARD (${sections.length} SECTIONS)`,
    `${meta.factoryName}  •  Buyer: ${audit.buyerName}  •  Audit Ref: ${audit.id}  •  Date: ${audit.auditDate}`,
    'Formula: Section Score (%) = (Points Earned / Max Applicable Points) × 100   |   Thresholds: GREEN >80%  •  YELLOW 50%–80%  •  RED <50%  •  GRAY Not Assessed',
    COLORS.navyLight
  );

  const scTotals = scorecardData.reduce(
    (acc, r) => ({
      totalQ: acc.totalQ + r.totalQuestions,
      appQ: acc.appQ + r.applicableQuestions,
      comp: acc.comp + r.compliantCount,
      part: acc.part + r.partialCount,
      nc: acc.nc + r.nonCompliantCount,
      na: acc.na + r.naCount,
      nv: acc.nv + r.notVerifiedCount,
      earned: acc.earned + r.pointsEarned,
      maxPts: acc.maxPts + r.maxPoints,
      crit: acc.crit + r.criticalCount,
      openC: acc.openC + r.openCapa,
      overC: acc.overC + r.overdueCapa,
    }),
    { totalQ: 0, appQ: 0, comp: 0, part: 0, nc: 0, na: 0, nv: 0, earned: 0, maxPts: 0, crit: 0, openC: 0, overC: 0 }
  );

  const scoreTable = addStyledTable(wsScore, {
    headers: [
      '#',
      'Audit Section',
      'Total Items',
      'Applicable',
      'Compliant (100)',
      'Partial (50)',
      'Non-Compliant (0)',
      'N/A',
      'Not Verified',
      'Points Earned',
      'Max Points',
      'Score (%)',
      'Performance Status',
      'Critical Findings',
      'Open CAPA',
      'Overdue CAPA',
      'Auditor Remarks',
    ],
    colWidths: scoreWidths,
    alignments: ['center', 'left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'right', 'right', 'center', 'center', 'center', 'center', 'center', 'left'],
    rows: scorecardData.map((r) => [
      r.serial,
      r.sectionName,
      r.totalQuestions,
      r.applicableQuestions,
      r.compliantCount,
      r.partialCount,
      r.nonCompliantCount,
      r.naCount,
      r.notVerifiedCount,
      r.pointsEarned,
      r.maxPoints,
      r.scorePercentage !== null ? r.scorePercentage / 100 : 'Not Assessed',
      r.status,
      r.criticalCount,
      r.openCapa,
      r.overdueCapa,
      r.remarks,
    ]),
    headerFill: COLORS.navyLight,
    numFmts: {
      0: '0',
      2: '#,##0',
      3: '#,##0',
      4: '#,##0',
      5: '#,##0',
      6: '#,##0',
      7: '#,##0',
      8: '#,##0',
      9: '#,##0',
      10: '#,##0',
      11: '0.00%',
      13: '#,##0',
      14: '#,##0',
      15: '#,##0',
    },
    statusCols: [12],
    totalsRow: [
      '',
      'TOTAL / OVERALL SUMMARY',
      scTotals.totalQ,
      scTotals.appQ,
      scTotals.comp,
      scTotals.part,
      scTotals.nc,
      scTotals.na,
      scTotals.nv,
      scTotals.earned,
      scTotals.maxPts,
      scoreSummary.overallScore !== null ? scoreSummary.overallScore / 100 : 'Not Assessed',
      scoreSummary.overallStatus,
      scTotals.crit,
      scTotals.openC,
      scTotals.overC,
      scTotals.crit > 0 ? 'CRITICAL ITEMS PRESENT' : 'Audit calculation verified',
    ],
  });

  configureSheetPrint(wsScore, {
    orientation: 'landscape',
    colCount: 17,
    rowCount: scoreTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: scoreTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 3: DETAILED AUDIT CHECKLIST (Landscape A4)
  // =============================================================
  const wsCheck = wb.addWorksheet('3. Detailed Checklist', {
    properties: { tabColor: { argb: COLORS.tealHeader } },
  });
  const checkWidths = [13, 7, 12, 26, 20, 42, 30, 14, 17, 14, 20, 36, 15, 10, 38, 13, 18, 28, 24, 24, 18, 14, 16, 28];
  wsCheck.columns = checkWidths.map((w) => ({ width: w }));

  addBanner(
    wsCheck,
    24,
    'DETAILED AUDIT CHECKLIST & OBSERVATION LOG',
    `${meta.factoryName}  •  Buyer: ${audit.buyerName}  •  Audit Ref: ${audit.id}  •  Date: ${audit.auditDate}`,
    `Total Checkpoints: ${checklistData.length}   |   Assessed: ${scoreSummary.totalAssessed}   |   Compliant: ${scoreSummary.compliantCount}   |   Partial: ${scoreSummary.partialCount}   |   Non-Compliant: ${scoreSummary.nonCompliantCount}   |   N/A: ${scoreSummary.naCount}`,
    COLORS.tealHeader
  );

  const checkTable = addStyledTable(wsCheck, {
    headers: [
      'Audit Item ID',
      'Sl.',
      'Buyer',
      'Section',
      'Floor / Line',
      'Audit Question',
      'Requirement Description (BN/EN)',
      'Source',
      'Buyer Clause',
      'ISO 9001 Clause',
      'SOP Reference',
      'Acceptance Criteria',
      'Audit Result',
      'Score',
      'Finding Description',
      'Risk Level',
      'Photo Refs',
      'Corrective Action',
      'Root Cause',
      'Preventive Action',
      'Responsible Person',
      'Target Date',
      'CAPA Status',
      'Auditor Remarks',
    ],
    colWidths: checkWidths,
    alignments: [
      'center', 'center', 'center', 'left', 'left', 'left', 'left', 'center',
      'center', 'center', 'left', 'left', 'center', 'center', 'left', 'center',
      'center', 'left', 'left', 'left', 'left', 'center', 'center', 'left',
    ],
    rows: checklistData.map((r) => [
      r.itemId,
      r.serial,
      r.buyer,
      r.sectionName,
      r.location,
      r.question,
      r.questionBn,
      r.source,
      r.buyerClause,
      r.isoClause,
      r.sopRef,
      r.acceptanceCriteria,
      r.result,
      r.scorePoints !== null ? r.scorePoints : 'N/A',
      r.findingDescription,
      r.riskLevel,
      r.photoRefs,
      r.correctiveAction,
      r.rootCause,
      r.preventiveAction,
      r.responsiblePerson,
      parseDateForExcel(r.targetCompletionDate) || r.targetCompletionDate,
      r.capaStatus,
      r.auditorRemarks,
    ]),
    headerFill: COLORS.slateHeader,
    numFmts: { 1: '0', 13: '#,##0', 21: 'yyyy-mm-dd' },
    statusCols: [12, 15, 22],
  });

  configureSheetPrint(wsCheck, {
    orientation: 'landscape',
    colCount: 24,
    rowCount: checkTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: checkTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 4: NON-COMPLIANCE FINDINGS REGISTER (Landscape A4)
  // =============================================================
  const wsNC = wb.addWorksheet('4. Non-Compliance Register', {
    properties: { tabColor: { argb: COLORS.crimsonHeader } },
  });
  const ncWidths = [12, 12, 12, 26, 18, 36, 40, 20, 13, 28, 26, 28, 28, 19, 18, 13, 16, 20, 28];
  wsNC.columns = ncWidths.map((w) => ({ width: w }));

  addBanner(
    wsNC,
    19,
    'NON-COMPLIANCE FINDINGS & DEFICIENCY REGISTER',
    `${meta.factoryName}  •  Buyer: ${audit.buyerName}  •  Audit Ref: ${audit.id}  •  Total Findings: ${ncData.length}`,
    'Rule: Critical findings must be prioritized and contained within 24 hours regardless of overall audit score.',
    COLORS.crimsonHeader
  );

  const ncRowsMatrix =
    ncData.length > 0
      ? ncData.map((r) => [
          r.findingId,
          parseDateForExcel(r.findingDate) || r.findingDate,
          r.buyer,
          r.sectionName,
          r.location,
          r.question,
          r.detailedFinding,
          r.requirementRef,
          r.severity,
          r.immediateCorrection,
          r.rootCause,
          r.correctiveAction,
          r.preventiveAction,
          r.responsibleDepartment,
          r.responsiblePerson,
          parseDateForExcel(r.targetDate) || r.targetDate,
          r.currentStatus,
          r.photoRefs,
          r.verificationRemarks,
        ])
      : [['—', '', '', 'All Sections', '', 'No non-compliance findings recorded in this audit.', '', '', 'CONFORMING', '', '', '', '', '', '', '', 'Closed', '', '']];

  const ncTable = addStyledTable(wsNC, {
    headers: [
      'Finding ID',
      'Finding Date',
      'Buyer',
      'Section',
      'Floor / Line',
      'Audit Question',
      'Detailed Finding',
      'Requirement Ref.',
      'Severity / Risk',
      'Immediate Correction',
      'Root Cause',
      'Corrective Action',
      'Preventive Action',
      'Responsible Dept.',
      'Responsible Person',
      'Target Date',
      'Current Status',
      'Photo Evidence Refs',
      'Verification Remarks',
    ],
    colWidths: ncWidths,
    alignments: [
      'center', 'center', 'center', 'left', 'left', 'left', 'left', 'center',
      'center', 'left', 'left', 'left', 'left', 'left', 'left', 'center',
      'center', 'center', 'left',
    ],
    rows: ncRowsMatrix,
    headerFill: COLORS.crimsonHeader,
    numFmts: { 1: 'yyyy-mm-dd', 15: 'yyyy-mm-dd' },
    statusCols: [8, 16],
  });

  configureSheetPrint(wsNC, {
    orientation: 'landscape',
    colCount: 19,
    rowCount: ncTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: ncTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 5: PHOTO EVIDENCE REGISTER (Landscape A4)
  // =============================================================
  const wsPhotos = wb.addWorksheet('5. Photo Evidence Register', {
    properties: { tabColor: { argb: 'FF0284C7' } },
  });
  const photoWidths = [18, 16, 26, 20, 36, 18, 22, 18, 42];
  wsPhotos.columns = photoWidths.map((w) => ({ width: w }));

  addBanner(
    wsPhotos,
    9,
    'AUDIT PHOTO EVIDENCE & INSPECTION PHOTOGRAPH REGISTER',
    `${meta.factoryName}  •  Buyer: ${audit.buyerName}  •  Audit Ref: ${audit.id}  •  Total Attached Photos: ${photoData.length}`,
    'Policy: Supports before-action non-compliance observations and after-action corrective implementation proof.',
    'FF0369A1'
  );

  const photoMatrix =
    photoData.length > 0
      ? photoData.map((r) => [
          r.evidenceId,
          r.findingId,
          r.sectionName,
          r.location,
          r.caption,
          r.classification,
          r.uploadedBy,
          parseDateForExcel(r.uploadDate) || r.uploadDate,
          r.fileReference,
        ])
      : [['—', '—', '—', '—', 'No photo attachments recorded in this audit.', 'N/A', '—', '—', '—']];

  const photoTable = addStyledTable(wsPhotos, {
    headers: [
      'Evidence ID',
      'Finding ID',
      'Audit Section',
      'Location',
      'Photo Caption',
      'Classification',
      'Uploaded By',
      'Upload Date',
      'Evidence File Reference / Status',
    ],
    colWidths: photoWidths,
    alignments: ['center', 'center', 'left', 'left', 'left', 'center', 'left', 'center', 'left'],
    rows: photoMatrix,
    headerFill: 'FF0369A1',
    numFmts: { 7: 'yyyy-mm-dd' },
    statusCols: [5],
  });

  configureSheetPrint(wsPhotos, {
    orientation: 'landscape',
    colCount: 9,
    rowCount: photoTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: photoTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 6: CAPA MASTER TRACKER (Landscape A4)
  // =============================================================
  const wsCapa = wb.addWorksheet('6. CAPA Tracker', {
    properties: { tabColor: { argb: COLORS.amberHeader } },
  });
  const capaWidths = [12, 13, 25, 36, 32, 26, 28, 28, 18, 20, 12, 13, 13, 15, 16, 22, 13, 14, 18, 26];
  wsCapa.columns = capaWidths.map((w) => ({ width: w }));

  addBanner(
    wsCapa,
    20,
    'CORRECTIVE AND PREVENTIVE ACTION (CAPA) MASTER TRACKER',
    `${meta.factoryName}  •  ISO 9001:2015 Clause 10.2 & Buyer Compliance  •  Audit Ref: ${audit.id}`,
    `Total CAPAs: ${capaData.length}   |   Open: ${openCapas}   |   Overdue: ${overdueCapas}   |   Generated: ${generatedAt}`,
    COLORS.amberHeader
  );

  const capaMatrix =
    capaData.length > 0
      ? capaData.map((r) => [
          r.capaId,
          r.findingId,
          r.sectionName,
          r.findingDescription,
          r.fiveWhysSummary,
          r.immediateCorrection,
          r.correctiveAction,
          r.preventiveAction,
          r.responsiblePerson,
          r.assignedDepartment,
          parseDateForExcel(r.openingDate) || r.openingDate,
          parseDateForExcel(r.targetDate) || r.targetDate,
          parseDateForExcel(r.actualCompletionDate) || r.actualCompletionDate,
          r.implementationStatus,
          r.verificationStatus,
          r.effectivenessReview,
          parseDateForExcel(r.closureDate) || r.closureDate,
          r.isOverdue ? `${r.overdueDays} Overdue` : r.isClosed ? 0 : 'On Track',
          r.qmsVerifier,
          r.finalRemarks,
        ])
      : [['—', '—', 'All Sections', 'No open CAPA records required for this audit.', 'N/A', '—', '—', '—', '—', '—', '—', '—', '—', 'Completed', 'Verified & Closed', 'Conforming', '—', 0, '—', '—']];

  const capaTable = addStyledTable(wsCapa, {
    headers: [
      'CAPA ID',
      'Finding ID',
      'Section',
      'Finding Description',
      'Root Cause Analysis (5-Why)',
      'Immediate Correction',
      'Corrective Action',
      'Preventive Action',
      'Responsible Person',
      'Assigned Dept.',
      'Opening Date',
      'Target Date',
      'Actual Date',
      'Impl. Status',
      'Verification Status',
      'Effectiveness Review',
      'Closure Date',
      'Overdue Days',
      'QMS Verifier',
      'Final Remarks',
    ],
    colWidths: capaWidths,
    alignments: [
      'center', 'center', 'left', 'left', 'left', 'left', 'left', 'left',
      'left', 'left', 'center', 'center', 'center', 'center', 'center', 'left',
      'center', 'center', 'left', 'left',
    ],
    rows: capaMatrix,
    headerFill: COLORS.amberHeader,
    numFmts: { 10: 'yyyy-mm-dd', 11: 'yyyy-mm-dd', 12: 'yyyy-mm-dd', 16: 'yyyy-mm-dd', 17: '#,##0' },
    statusCols: [13, 14, 17],
  });

  configureSheetPrint(wsCapa, {
    orientation: 'landscape',
    colCount: 20,
    rowCount: capaTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: capaTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 7: ISO 9001:2015 CLAUSE MAPPING (Landscape A4)
  // =============================================================
  const wsIso = wb.addWorksheet('7. ISO Clause Mapping', {
    properties: { tabColor: { argb: COLORS.indigoHeader } },
  });
  const isoWidths = [14, 28, 42, 16, 46, 16, 15, 22];
  wsIso.columns = isoWidths.map((w) => ({ width: w }));

  addBanner(
    wsIso,
    8,
    'ISO 9001:2015 CLAUSE ALIGNMENT & COMPLIANCE MATRIX',
    `${meta.factoryName}  •  Scope: Quality Management System for Sweater Manufacturing  •  Audit Ref: ${audit.id}`,
    'Key Clauses: 7.1.5 (Resources) • 7.2 (Competence) • 7.5 (Documented Info) • 8.5.1 (Production) • 8.5.2 (Traceability) • 8.5.4 (Preservation) • 8.6 (Release) • 8.7 (Nonconformity) • 10.2 (CAPA)',
    COLORS.indigoHeader
  );

  const isoTable = addStyledTable(wsIso, {
    headers: [
      'Audit Item ID',
      'Audit Section',
      'Audit Requirement / Checkpoint',
      'ISO 9001 Clause',
      'Relevant Requirement Summary',
      'Compliance Result',
      'Finding ID',
      'CAPA Reference',
    ],
    colWidths: isoWidths,
    alignments: ['center', 'left', 'left', 'center', 'left', 'center', 'center', 'center'],
    rows: isoData.map((r) => [
      r.itemId,
      r.sectionName,
      r.question,
      r.isoClause,
      r.requirementSummary,
      r.complianceResult,
      r.findingId,
      r.capaReference,
    ]),
    headerFill: COLORS.indigoHeader,
    statusCols: [5, 7],
  });

  configureSheetPrint(wsIso, {
    orientation: 'landscape',
    colCount: 8,
    rowCount: isoTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: isoTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 8: MANAGEMENT ACTION PLAN (Landscape A4)
  // =============================================================
  const wsPlan = wb.addWorksheet('8. Management Action Plan', {
    properties: { tabColor: { argb: 'FF334155' } },
  });
  const planWidths = [22, 12, 22, 36, 32, 42, 20, 14, 28, 16, 26];
  wsPlan.columns = planWidths.map((w) => ({ width: w }));

  addBanner(
    wsPlan,
    11,
    'MANAGEMENT ACTION PLAN & EXECUTIVE ESCALATION REGISTER',
    `${meta.factoryName}  •  Audience: General Manager, QA Head, Production Director  •  Audit Ref: ${audit.id}`,
    'Prioritization: PRIORITY 1 (Critical Safety & Integrity)  ->  PRIORITY 2 (Major Quality & Buyer Specs)  ->  PRIORITY 3 (SOP & Housekeeping)',
    COLORS.navy
  );

  const planTable = addStyledTable(wsPlan, {
    headers: [
      'Priority',
      'Plan ID',
      'Department',
      'Main Problem / Deficiency',
      'Risk / Business Impact',
      'Required Management Action',
      'Responsible Manager',
      'Target Date',
      'Resource Requirements',
      'Current Status',
      'Follow-up Remarks',
    ],
    colWidths: planWidths,
    alignments: ['center', 'center', 'left', 'left', 'left', 'left', 'left', 'center', 'left', 'center', 'left'],
    rows: actionPlanData.map((r) => [
      r.priority,
      r.findingId,
      r.department,
      r.problem,
      r.businessImpact,
      r.requiredAction,
      r.responsibleManager,
      parseDateForExcel(r.targetDate) || r.targetDate,
      r.resources,
      r.currentStatus,
      r.followUpRemarks,
    ]),
    headerFill: COLORS.navy,
    numFmts: { 7: 'yyyy-mm-dd' },
    statusCols: [0, 9],
  });

  configureSheetPrint(wsPlan, {
    orientation: 'landscape',
    colCount: 11,
    rowCount: planTable.lastRowNum,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    repeatHeaderRow: planTable.headerRowNum,
    showGridLines: true,
  });

  // =============================================================
  // SHEET 9: AUDIT APPROVAL & SIGN-OFF (Portrait A4)
  // =============================================================
  const wsSign = wb.addWorksheet('9. Audit Sign-off', {
    properties: { tabColor: { argb: 'FF059669' } },
  });
  const signWidths = [24, 26, 28, 25, 16, 36];
  wsSign.columns = signWidths.map((w) => ({ width: w }));

  addBanner(
    wsSign,
    6,
    'AUDIT APPROVAL & FORMAL SIGN-OFF RECORD',
    `${meta.factoryName}  •  ${audit.title}`,
    `Audit Ref: ${audit.id}   |   Overall Score: ${scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'Not Assessed'} (${scoreSummary.overallStatus})   |   Status: ${audit.status}`,
    COLORS.navy
  );

  const noticeRow = wsSign.addRow([
    'Mandatory Notice: This document serves as an official audit record for buyer compliance submission. Signatures verify accuracy of observations and commitment to agreed CAPA timelines.',
  ]);
  wsSign.mergeCells(noticeRow.number, 1, noticeRow.number, 6);
  noticeRow.height = 28;
  const nc = noticeRow.getCell(1);
  nc.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: COLORS.metaLabelText } };
  nc.fill = solidFill(COLORS.metaBg);
  nc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  for (let col = 1; col <= 6; col++) noticeRow.getCell(col).border = CELL_BORDERS;

  wsSign.addRow([]).height = 8;
  addSectionBar(wsSign, 6, '1. AUDIT PREPARATION & CONDUCT');

  const prepPairs: Array<[string, string, string, string]> = [
    ['Prepared By (Lead Auditor)', audit.leadAuditor, 'Designation', 'Lead QMS Auditor'],
    ['Co-Auditor / QA Manager', audit.coAuditor || 'N/A', 'Designation', 'Quality Executive / Manager'],
    ['Audit Completion Date', audit.auditDate, 'Audit Time', audit.auditTime],
    ['Buyer Name', audit.buyerName, 'Inspection Scope', `${audit.floor} / ${audit.line}`],
  ];
  prepPairs.forEach(([l1, v1, l2, v2]) => {
    const r = wsSign.addRow([l1, v1, '', l2, v2, '']);
    wsSign.mergeCells(r.number, 2, r.number, 3);
    wsSign.mergeCells(r.number, 5, r.number, 6);
    r.height = 22;
    r.getCell(1).font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    r.getCell(1).fill = solidFill(COLORS.metaBg);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    r.getCell(2).font = { name: FONT_NAME, size: 9.2, color: { argb: COLORS.textDark } };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    r.getCell(4).font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    r.getCell(4).fill = solidFill(COLORS.metaBg);
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    r.getCell(5).font = { name: FONT_NAME, size: 9.2, color: { argb: COLORS.textDark } };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    for (let col = 1; col <= 6; col++) r.getCell(col).border = CELL_BORDERS;
  });

  wsSign.addRow([]).height = 8;
  addSectionBar(wsSign, 6, '2. THREE-TIER FORMAL APPROVAL & SIGNATURE CHAIN');

  addStyledTable(wsSign, {
    headers: ['Role', 'Designated Official', 'Title / Department', 'Approval Status', 'Sign-Off Date', 'Signature & Official Stamp'],
    colWidths: signWidths,
    alignments: ['left', 'left', 'left', 'center', 'center', 'center'],
    rows: signOffData.map((s) => [
      s.role,
      s.officialName,
      s.titleDept,
      s.approvalStatus,
      parseDateForExcel(s.signOffDate) || s.signOffDate,
      s.signatureText,
    ]),
    headerFill: COLORS.navyLight,
    numFmts: { 4: 'yyyy-mm-dd' },
    statusCols: [3],
    freezeHeader: false,
    autoFilter: false,
  });

  // Give signature rows extra vertical space for physical signatures/stamps when printed
  const signStart = wsSign.rowCount - signOffData.length + 1;
  for (let i = signStart; i <= wsSign.rowCount; i++) {
    wsSign.getRow(i).height = 42;
  }

  wsSign.addRow([]).height = 8;
  addSectionBar(wsSign, 6, '3. EXECUTIVE SUMMARY OF MANDATORY ACTIONS');
  const summaryRows: Array<[string, string | number]> = [
    ['Total Non-Compliances & Partial Findings', scoreSummary.nonCompliantCount + scoreSummary.partialCount],
    ['Critical Deficiencies (24h Containment)', scoreSummary.criticalCount],
    ['Open CAPA Actions / Overdue CAPA', `${openCapas} Open  |  ${overdueCapas} Overdue`],
    ['Target CAPA Verification Window', 'All high-priority items must be verified effective within 14 calendar days.'],
    ['Final Auditor Remarks', audit.generalRemarks || 'Audit executed with high technical rigor. Verification follow-up scheduled for next week.'],
    ['Report Generated On', generatedAt],
    ['Official System Seal', `${meta.factoryName} — Certified Export QMS Audit Record`],
  ];
  summaryRows.forEach(([label, val], idx) => {
    const r = wsSign.addRow([label, val, '', '', '', '']);
    wsSign.mergeCells(r.number, 2, r.number, 6);
    r.height = estimateRowHeight([label, val], [24, 131], 9.2, false);
    r.getCell(1).font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.metaLabelText } };
    r.getCell(1).fill = solidFill(COLORS.metaBg);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    r.getCell(2).font = {
      name: FONT_NAME,
      size: 9.2,
      bold: idx === 1 && scoreSummary.criticalCount > 0,
      color: { argb: idx === 1 && scoreSummary.criticalCount > 0 ? COLORS.redText : COLORS.textDark },
    };
    r.getCell(2).fill = solidFill(idx % 2 === 1 ? COLORS.zebraBg : COLORS.white);
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    for (let col = 1; col <= 6; col++) r.getCell(col).border = CELL_BORDERS;
  });

  configureSheetPrint(wsSign, {
    orientation: 'portrait',
    colCount: 6,
    rowCount: wsSign.rowCount,
    companyName: meta.factoryName,
    auditRef: audit.id,
    auditDate: audit.auditDate,
    generatedAt,
    showGridLines: false,
  });

  const filename = getStandardAuditFilename(audit, undefined, 'xlsx');
  return { workbook: wb, filename };
}

/**
 * Downloads the complete styled 9-worksheet corporate Excel workbook
 */
export async function exportAuditToExcel(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<string> {
  const { workbook, filename } = await generateCompleteAuditWorkbook(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    factorySettings
  );
  await downloadWorkbook(workbook, filename);
  return filename;
}

/**
 * Exports a single worksheet cleanly while preserving all styling, print setup, AutoFilter, and freeze panes
 */
async function exportSingleSheet(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  targetSheetName: string,
  suffix: string,
  factorySettings?: FactorySettings
): Promise<string> {
  const { workbook } = await generateCompleteAuditWorkbook(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    factorySettings
  );
  // Remove all other sheets so ExcelJS preserves 100% of styles, merges, print areas, headers/footers & freeze panes
  const toRemove = workbook.worksheets
    .filter((ws) => ws.name !== targetSheetName)
    .map((ws) => ws.id);
  toRemove.forEach((id) => workbook.removeWorksheet(id));

  const filename = getStandardAuditFilename(audit, suffix, 'xlsx');
  await downloadWorkbook(workbook, filename);
  return filename;
}

/**
 * Exports single styled worksheet: Section-wise Scorecard
 */
export async function exportScorecardOnly(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<string> {
  return exportSingleSheet(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    '2. Section-wise Scorecard',
    'Section_Scorecard',
    factorySettings
  );
}

/**
 * Exports single styled worksheet: Non-Compliance Findings Register
 */
export async function exportFindingsOnly(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<string> {
  return exportSingleSheet(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    '4. Non-Compliance Register',
    'Findings_Register',
    factorySettings
  );
}

/**
 * Exports single styled worksheet: CAPA Master Tracker
 */
export async function exportCapaTrackerOnly(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary,
  factorySettings?: FactorySettings
): Promise<string> {
  return exportSingleSheet(
    audit,
    sections,
    checklistItems,
    scoreSummary,
    '6. CAPA Tracker',
    'CAPA_Tracker',
    factorySettings
  );
}

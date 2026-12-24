import {
  AuditRecord,
  AuditSection,
  ChecklistItem,
  FactorySettings,
} from '../types/audit';
import { ScoreSummary } from './scoringEngine';
import { ISO_9001_CLAUSES } from '../data/isoClauses';
import { APP_NAME } from '../data/defaultSettings';

/**
 * Generates a standardized corporate filename:
 * FactoryName_Buyer_AuditType_AuditDate_AuditRef[_Suffix].(xlsx|pdf)
 */
export function getStandardAuditFilename(
  audit: AuditRecord,
  suffix?: string,
  ext: 'xlsx' | 'pdf' = 'xlsx'
): string {
  const sanitize = (str: string) =>
    (str || '')
      .replace(/[^a-zA-Z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60);

  const factory = sanitize(audit.factoryName || 'QMS_Report');
  const buyer = sanitize(audit.buyerName || 'Audit');
  const type = sanitize(audit.auditType || 'QMS_Audit');
  const date = sanitize(audit.auditDate || new Date().toISOString().slice(0, 10));
  const ref = sanitize(audit.id || 'AUD');
  const part = suffix ? `_${sanitize(suffix)}` : '';
  return `${factory}_${buyer}_${type}_${date}_${ref}${part}.${ext}`;
}

/**
 * Returns YYYY-MM-DD in local/BST timezone
 */
export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Returns human-readable BST generation timestamp
 */
export function getGeneratedTimestampBst(): string {
  try {
    const now = new Date();
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
    // en-GB returns DD/MM/YYYY, HH:MM -> normalize to YYYY-MM-DD HH:MM BST
    const [datePart, timePart] = formatted.split(', ');
    if (datePart && datePart.includes('/')) {
      const [dd, mm, yyyy] = datePart.split('/');
      return `${yyyy}-${mm}-${dd} ${timePart || ''} BST`.trim();
    }
    return `${formatted} BST`;
  } catch {
    return `${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  }
}

/**
 * Safely parses YYYY-MM-DD strings into a UTC Date (no timezone drift) for Excel native date cells.
 * Returns null if missing or non-date placeholder text.
 */
export function parseDateForExcel(value?: string): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

/**
 * Calculates overdue calendar days between targetDate (YYYY-MM-DD) and today.
 */
export function calculateOverdueDays(targetDate?: string, isClosed?: boolean): number {
  if (isClosed || !targetDate) return 0;
  const target = parseDateForExcel(targetDate);
  if (!target) return 0;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((todayUtc - target.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
}

/**
 * Normalizes a nullable text value to clean string with consistent fallback
 */
export function cleanText(value?: string | null, fallback = 'N/A'): string {
  if (value === null || value === undefined) return fallback;
  const trimmed = String(value).replace(/\r\n/g, '\n').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Returns normalized company/factory branding metadata used identically in Excel & PDF
 */
export function getFactoryMeta(audit: AuditRecord, factorySettings?: FactorySettings) {
  return {
    appName: APP_NAME,
    factoryName: cleanText(factorySettings?.factoryName || audit.factoryName, 'N/A'),
    companyName: cleanText(factorySettings?.companyName, 'N/A'),
    factoryAddress: cleanText(factorySettings?.factoryAddress || audit.factoryLocation, 'N/A'),
    registrationNumber: cleanText(factorySettings?.registrationNumber, 'N/A'),
    contactPerson: cleanText(factorySettings?.contactPerson, 'N/A'),
    contactPhone: cleanText(factorySettings?.contactPhone, 'N/A'),
    contactEmail: cleanText(factorySettings?.contactEmail, 'N/A'),
    department: cleanText(factorySettings?.department, 'N/A'),
    additionalInfo: cleanText(factorySettings?.additionalInfo, 'N/A'),
    website: cleanText(factorySettings?.website, 'N/A'),
    headOfQMS: cleanText(factorySettings?.headOfQMS || factorySettings?.contactPerson || audit.approvedBy, 'N/A'),
    generalManager: cleanText(factorySettings?.generalManager, 'N/A'),
    tagline: cleanText(
      factorySettings?.tagline,
      APP_NAME
    ),
    isoCertifications: cleanText(
      factorySettings?.isoCertifications,
      'ISO 9001:2015'
    ),
    factoryLogo: factorySettings?.factoryLogo || '',
  };
}

export function getOpenCapaCount(audit: AuditRecord): number {
  return Object.values(audit.findings).filter(
    (f) =>
      (f.result === 'Non-Compliant' || f.result === 'Partially Compliant') &&
      f.capaStatus !== 'Verified & Closed'
  ).length;
}

export function getOverdueCapaCount(audit: AuditRecord): number {
  return Object.values(audit.findings).filter(
    (f) =>
      (f.result === 'Non-Compliant' || f.result === 'Partially Compliant') &&
      f.capaStatus !== 'Verified & Closed' &&
      calculateOverdueDays(f.targetCompletionDate, false) > 0
  ).length;
}

export function getStatusLabel(status: string): string {
  switch (status) {
    case 'GREEN':
      return 'GREEN (>80%)';
    case 'YELLOW':
      return 'YELLOW (50%–80%)';
    case 'RED':
      return 'RED (<50%)';
    case 'NOT_ASSESSED':
      return 'Not Assessed';
    default:
      return status;
  }
}

export interface ScorecardRowData {
  serial: number;
  sectionId: string;
  sectionName: string;
  totalQuestions: number;
  applicableQuestions: number;
  compliantCount: number;
  partialCount: number;
  nonCompliantCount: number;
  naCount: number;
  notVerifiedCount: number;
  pointsEarned: number;
  maxPoints: number;
  scorePercentage: number | null; // 0..100
  status: 'RED' | 'YELLOW' | 'GREEN' | 'NOT_ASSESSED';
  criticalCount: number;
  openCapa: number;
  overdueCapa: number;
  remarks: string;
}

export function buildScorecardRows(
  audit: AuditRecord,
  sections: AuditSection[],
  checklistItems: ChecklistItem[],
  scoreSummary: ScoreSummary
): ScorecardRowData[] {
  return sections.map((sec, idx) => {
    const s = scoreSummary.sectionScores[sec.id];
    const secItems = checklistItems.filter((i) => i.sectionId === sec.id);
    const openCapa = secItems.filter((i) => {
      const f = audit.findings[i.id];
      return (
        f &&
        (f.result === 'Non-Compliant' || f.result === 'Partially Compliant') &&
        f.capaStatus !== 'Verified & Closed'
      );
    }).length;
    const overdueCapa = secItems.filter((i) => {
      const f = audit.findings[i.id];
      return (
        f &&
        (f.result === 'Non-Compliant' || f.result === 'Partially Compliant') &&
        f.capaStatus !== 'Verified & Closed' &&
        calculateOverdueDays(f.targetCompletionDate, false) > 0
      );
    }).length;

    const status = s ? s.status : 'NOT_ASSESSED';
    const criticalCount = s ? s.criticalCount : 0;

    return {
      serial: idx + 1,
      sectionId: sec.id,
      sectionName: sec.name,
      totalQuestions: s ? s.totalQuestions : 0,
      applicableQuestions: s ? s.applicableQuestions : 0,
      compliantCount: s ? s.compliantCount : 0,
      partialCount: s ? s.partialCount : 0,
      nonCompliantCount: s ? s.nonCompliantCount : 0,
      naCount: s ? s.naCount : 0,
      notVerifiedCount: s ? s.notVerifiedCount : 0,
      pointsEarned: s ? s.totalPointsEarned : 0,
      maxPoints: s ? s.maxApplicablePoints : 0,
      scorePercentage: s ? s.scorePercentage : null,
      status,
      criticalCount,
      openCapa,
      overdueCapa,
      remarks:
        criticalCount > 0
          ? 'CRITICAL SAFETY DEFICIENCY: Mandatory 24h CAPA'
          : status === 'GREEN'
          ? 'Meets technical operating requirements'
          : status === 'YELLOW'
          ? 'Process improvement & CAPA required'
          : status === 'RED'
          ? 'Unacceptable performance: Escalated to GM'
          : 'Pending evaluation',
    };
  });
}

export interface DetailedChecklistRowData {
  itemId: string;
  serial: number;
  buyer: string;
  sectionName: string;
  location: string;
  question: string;
  questionBn: string;
  source: string;
  buyerClause: string;
  isoClause: string;
  sopRef: string;
  acceptanceCriteria: string;
  result: string;
  scorePoints: number | null;
  findingDescription: string;
  riskLevel: string;
  photoRefs: string;
  correctiveAction: string;
  rootCause: string;
  preventiveAction: string;
  responsiblePerson: string;
  targetCompletionDate: string;
  capaStatus: string;
  auditorRemarks: string;
  isCritical: boolean;
}

export function buildDetailedChecklistRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): DetailedChecklistRowData[] {
  return checklistItems.map((item, idx) => {
    const f = audit.findings[item.id];
    const result = f?.result || 'Not Verified';
    const scorePoints =
      result === 'Compliant'
        ? 100
        : result === 'Partially Compliant'
        ? 50
        : result === 'Non-Compliant'
        ? 0
        : null;
    const photoRefs =
      f?.photos && f.photos.length > 0
        ? f.photos.map((p) => p.id).join(', ')
        : 'None';

    return {
      itemId: item.id,
      serial: idx + 1,
      buyer: cleanText(item.buyer),
      sectionName: cleanText(item.sectionName),
      location: `${cleanText(audit.floor)} / ${cleanText(audit.line)}`,
      question: cleanText(item.question),
      questionBn: cleanText(item.questionBn || item.question),
      source: cleanText(item.source),
      buyerClause: cleanText(item.buyerClause),
      isoClause: item.isoClause ? `ISO ${item.isoClause}` : 'N/A',
      sopRef: cleanText(item.sourceDocument, 'SOP-QMS-01'),
      acceptanceCriteria: cleanText(item.acceptanceCriteria),
      result,
      scorePoints,
      findingDescription:
        f?.findingDescription?.trim() ||
        (result === 'Compliant'
          ? 'Compliant with standard'
          : result === 'Not Applicable'
          ? `N/A: ${f?.naJustification || 'Not applicable'}`
          : 'Pending review'),
      riskLevel: f?.riskLevel || (item.isCritical ? 'Critical' : 'Minor'),
      photoRefs,
      correctiveAction: cleanText(f?.correctiveAction),
      rootCause: cleanText(f?.rootCause),
      preventiveAction: cleanText(f?.preventiveAction),
      responsiblePerson: cleanText(f?.responsiblePerson),
      targetCompletionDate: cleanText(f?.targetCompletionDate),
      capaStatus:
        result === 'Compliant' || result === 'Not Applicable'
          ? 'N/A'
          : cleanText(f?.capaStatus, 'Open'),
      auditorRemarks: cleanText(f?.auditorRemarks, result === 'Not Verified' ? 'Not yet verified' : 'Verified during floor audit'),
      isCritical: item.isCritical || f?.riskLevel === 'Critical',
    };
  });
}

export interface NonComplianceRowData {
  findingId: string;
  itemId: string;
  findingDate: string;
  buyer: string;
  sectionName: string;
  location: string;
  question: string;
  detailedFinding: string;
  requirementRef: string;
  severity: string;
  isCritical: boolean;
  immediateCorrection: string;
  rootCause: string;
  correctiveAction: string;
  preventiveAction: string;
  responsibleDepartment: string;
  responsiblePerson: string;
  targetDate: string;
  currentStatus: string;
  photoRefs: string;
  verificationRemarks: string;
}

export function buildNonComplianceRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): NonComplianceRowData[] {
  const rows: NonComplianceRowData[] = [];
  let ncIndex = 1;

  checklistItems.forEach((item) => {
    const f = audit.findings[item.id];
    if (f && (f.result === 'Non-Compliant' || f.result === 'Partially Compliant')) {
      const isCritical = item.isCritical || f.riskLevel === 'Critical';
      const photos =
        f.photos && f.photos.length > 0
          ? f.photos.map((p) => p.id).join(', ')
          : 'No photos attached';
      const reqRef = `${item.buyerClause || ''}${
        item.isoClause ? ` (ISO ${item.isoClause})` : ''
      }`.trim();

      rows.push({
        findingId: `NC-${ncIndex.toString().padStart(3, '0')}`,
        itemId: item.id,
        findingDate: audit.auditDate,
        buyer: cleanText(item.buyer),
        sectionName: cleanText(item.sectionName),
        location: `${cleanText(audit.floor)} / ${cleanText(audit.line)}`,
        question: cleanText(item.question),
        detailedFinding: cleanText(
          f.findingDescription,
          'Non-compliance observed during factory audit.'
        ),
        requirementRef: cleanText(reqRef),
        severity: isCritical ? 'CRITICAL' : (f.riskLevel || 'Minor').toUpperCase(),
        isCritical,
        immediateCorrection: cleanText(
          f.correctiveAction,
          'Pending immediate containment plan'
        ),
        rootCause: cleanText(f.rootCause, 'Under 5-Why investigation'),
        correctiveAction: cleanText(f.correctiveAction, 'Pending corrective action'),
        preventiveAction: cleanText(
          f.preventiveAction,
          'Pending long-term prevention controls'
        ),
        responsibleDepartment: cleanText(f.responsibleDepartment, 'Production / QC'),
        responsiblePerson: cleanText(f.responsiblePerson, 'Unassigned'),
        targetDate: cleanText(f.targetCompletionDate, 'TBD'),
        currentStatus: cleanText(f.capaStatus, 'Open'),
        photoRefs: photos,
        verificationRemarks: cleanText(
          f.verificationNotes || f.auditorRemarks,
          'Pending QMS verification'
        ),
      });
      ncIndex++;
    }
  });

  return rows;
}

export interface PhotoEvidenceRowData {
  evidenceId: string;
  findingId: string;
  sectionName: string;
  location: string;
  caption: string;
  classification: string;
  uploadedBy: string;
  uploadDate: string;
  fileReference: string;
  dataUrl?: string;
}

export function buildPhotoEvidenceRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): PhotoEvidenceRowData[] {
  const todayStr = getTodayIsoDate();
  const rows: PhotoEvidenceRowData[] = [];

  checklistItems.forEach((item) => {
    const f = audit.findings[item.id];
    if (f?.photos && f.photos.length > 0) {
      f.photos.forEach((photo) => {
        const isDataUrl = Boolean(photo.url && photo.url.startsWith('data:'));
        rows.push({
          evidenceId: photo.id,
          findingId: item.id,
          sectionName: cleanText(photo.sectionName || item.sectionName),
          location: `${cleanText(audit.floor)} / ${cleanText(audit.line)}`,
          caption: cleanText(photo.caption, 'Inspection photograph'),
          classification: cleanText(photo.type, 'Observation'),
          uploadedBy: cleanText(photo.auditorName || audit.leadAuditor),
          uploadDate: cleanText(photo.timestamp, todayStr),
          fileReference: photo.url
            ? isDataUrl
              ? `Embedded Image (${Math.max(1, Math.round(photo.url.length / 1024))} KB)`
              : photo.url
            : 'Stored in QMS Evidence Vault',
          dataUrl: isDataUrl ? photo.url : undefined,
        });
      });
    }
  });

  return rows;
}

export interface CapaTrackerRowData {
  capaId: string;
  findingId: string;
  sectionName: string;
  findingDescription: string;
  fiveWhysSummary: string;
  immediateCorrection: string;
  correctiveAction: string;
  preventiveAction: string;
  responsiblePerson: string;
  assignedDepartment: string;
  openingDate: string;
  targetDate: string;
  actualCompletionDate: string;
  implementationStatus: string;
  verificationStatus: string;
  effectivenessReview: string;
  closureDate: string;
  overdueDays: number | null; // null = On Track (display nicely)
  overdueLabel: string;
  qmsVerifier: string;
  finalRemarks: string;
  isClosed: boolean;
  isOverdue: boolean;
}

export function buildCapaTrackerRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): CapaTrackerRowData[] {
  const todayStr = getTodayIsoDate();
  const rows: CapaTrackerRowData[] = [];
  let capaIndex = 1;

  checklistItems.forEach((item) => {
    const f = audit.findings[item.id];
    if (
      f &&
      (f.result === 'Non-Compliant' ||
        f.result === 'Partially Compliant' ||
        f.correctiveAction)
    ) {
      const isClosed = f.capaStatus === 'Verified & Closed';
      const overdue = calculateOverdueDays(f.targetCompletionDate, isClosed);
      const fiveWhysSummary =
        f.fiveWhys?.filter(Boolean).join(' -> ') || f.rootCause || 'Under review';

      rows.push({
        capaId: `CAPA-${capaIndex.toString().padStart(3, '0')}`,
        findingId: item.id,
        sectionName: cleanText(item.sectionName),
        findingDescription: cleanText(f.findingDescription || item.question),
        fiveWhysSummary,
        immediateCorrection: cleanText(
          f.correctiveAction,
          'Immediate containment initiated'
        ),
        correctiveAction: cleanText(
          f.correctiveAction,
          'Corrective action plan assigned'
        ),
        preventiveAction: cleanText(
          f.preventiveAction,
          'Preventive systemic control assigned'
        ),
        responsiblePerson: cleanText(f.responsiblePerson, 'Unassigned'),
        assignedDepartment: cleanText(
          f.responsibleDepartment,
          'Knitting / Linking / Finishing'
        ),
        openingDate: audit.auditDate,
        targetDate: cleanText(f.targetCompletionDate, 'TBD'),
        actualCompletionDate:
          f.verificationDate || (isClosed ? todayStr : 'Pending'),
        implementationStatus:
          f.capaStatus === 'Verified & Closed'
            ? 'Completed'
            : f.capaStatus === 'Submitted for Verification'
            ? 'Under Review'
            : 'In Progress',
        verificationStatus: cleanText(f.capaStatus, 'Open'),
        effectivenessReview: isClosed
          ? 'Verified Effective by QMS Lead'
          : 'Pending Verification',
        closureDate: f.verificationDate || (isClosed ? todayStr : 'Open'),
        overdueDays: isClosed ? 0 : overdue > 0 ? overdue : null,
        overdueLabel: isClosed
          ? 'Closed'
          : overdue > 0
          ? `${overdue} day(s) overdue`
          : 'On Track',
        qmsVerifier:
          f.verifiedBy || (isClosed ? audit.leadAuditor : 'Pending Verification'),
        finalRemarks:
          f.verificationNotes ||
          f.auditorRemarks ||
          (isClosed ? 'Closed with objective evidence' : 'Active tracking'),
        isClosed,
        isOverdue: !isClosed && overdue > 0,
      });
      capaIndex++;
    }
  });

  return rows;
}

export interface IsoMappingRowData {
  itemId: string;
  sectionName: string;
  question: string;
  isoClause: string;
  requirementSummary: string;
  complianceResult: string;
  findingId: string;
  capaReference: string;
}

export function buildIsoMappingRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): IsoMappingRowData[] {
  return checklistItems.map((item) => {
    const f = audit.findings[item.id];
    const isoRef = item.isoClause || '8.5.1';
    const matchedClause = ISO_9001_CLAUSES.find(
      (c) => c.clauseNumber === isoRef || isoRef.includes(c.clauseNumber)
    );
    const isNC =
      f?.result === 'Non-Compliant' || f?.result === 'Partially Compliant';

    return {
      itemId: item.id,
      sectionName: cleanText(item.sectionName),
      question: cleanText(item.question),
      isoClause: `Clause ${isoRef}`,
      requirementSummary: matchedClause
        ? `${matchedClause.title}: ${matchedClause.sweaterIndustryApplication}`
        : 'Operational Control of Production Provision',
      complianceResult: f?.result || 'Not Verified',
      findingId: isNC ? `NC-${item.id}` : 'N/A',
      capaReference: f?.correctiveAction ? 'CAPA Assigned' : 'No Action Required',
    };
  });
}

export interface ActionPlanRowData {
  priority: string;
  priorityRank: 1 | 2 | 3 | 0;
  findingId: string;
  department: string;
  problem: string;
  businessImpact: string;
  requiredAction: string;
  responsibleManager: string;
  targetDate: string;
  resources: string;
  currentStatus: string;
  followUpRemarks: string;
}

export function buildActionPlanRows(
  audit: AuditRecord,
  checklistItems: ChecklistItem[]
): ActionPlanRowData[] {
  const rows: ActionPlanRowData[] = [];
  let planIdx = 1;

  checklistItems.forEach((item) => {
    const f = audit.findings[item.id];
    if (f && (f.result === 'Non-Compliant' || f.result === 'Partially Compliant')) {
      const isCritical = item.isCritical || f.riskLevel === 'Critical';
      const isMajor = f.riskLevel === 'Major';
      const priorityRank: 1 | 2 | 3 = isCritical ? 1 : isMajor ? 2 : 3;
      const priority = isCritical
        ? 'PRIORITY 1 — CRITICAL'
        : isMajor
        ? 'PRIORITY 2 — HIGH'
        : 'PRIORITY 3 — MEDIUM';

      rows.push({
        priority,
        priorityRank,
        findingId: `MAP-${planIdx.toString().padStart(3, '0')}`,
        department: cleanText(f.responsibleDepartment || item.sectionName),
        problem: cleanText(f.findingDescription || item.question),
        businessImpact: isCritical
          ? 'Immediate shipment rejection risk, buyer compliance escalation, product safety recall hazard'
          : 'Buyer audit penalty score, rework cost, customer dissatisfaction',
        requiredAction: f.correctiveAction
          ? `${f.correctiveAction} | Enforce: ${f.preventiveAction || 'SOP compliance'}`
          : 'Initiate mandatory engineering review and re-calibration',
        responsibleManager: cleanText(
          f.responsiblePerson,
          'Department Head / QMS Manager'
        ),
        targetDate: cleanText(f.targetCompletionDate, 'Within 7 Days'),
        resources: isCritical
          ? 'Dedicated QC inspector, 100% metal detector re-scan, new tool tethering'
          : 'Refresher training, calibration stickers',
        currentStatus: cleanText(f.capaStatus, 'Open'),
        followUpRemarks: 'Escalated to GM weekly QMS review meeting',
      });
      planIdx++;
    }
  });

  // Sort Priority 1 -> Priority 2 -> Priority 3
  rows.sort((a, b) => a.priorityRank - b.priorityRank);

  if (rows.length === 0) {
    rows.push({
      priority: 'CONFORMING',
      priorityRank: 0,
      findingId: 'MAP-000',
      department: 'All Departments',
      problem: 'No non-compliant findings detected in current audit.',
      businessImpact: 'None',
      requiredAction: 'Maintain standard operating discipline per ISO 9001:2015.',
      responsibleManager: 'QMS Lead',
      targetDate: getTodayIsoDate(),
      resources: 'Standard operational resources',
      currentStatus: 'Closed',
      followUpRemarks: 'All sections conforming',
    });
  }

  return rows;
}

export interface SignOffEntry {
  role: string;
  officialName: string;
  titleDept: string;
  approvalStatus: string;
  signOffDate: string;
  signatureText: string;
}

export function buildSignOffEntries(
  audit: AuditRecord,
  factorySettings?: FactorySettings
): SignOffEntry[] {
  const meta = getFactoryMeta(audit, factorySettings);
  const todayStr = getTodayIsoDate();
  const isApproved = audit.status === 'Approved & Published';

  return [
    {
      role: 'Lead Auditor',
      officialName: cleanText(audit.leadAuditor),
      titleDept: 'Lead Quality Auditor',
      approvalStatus: 'Completed & Submitted',
      signOffDate: audit.auditDate,
      signatureText: 'Digitally Submitted / Signed by Auditor',
    },
    {
      role: 'Quality Assurance Manager',
      officialName: audit.approvedBy || meta.headOfQMS,
      titleDept: 'Head of Quality Assurance & QMS',
      approvalStatus: isApproved ? 'Approved & Verified' : 'Under QMS Review',
      signOffDate: audit.approvalDate || todayStr,
      signatureText: isApproved ? 'Approved & Verified' : 'Signature / Stamp Pending',
    },
    {
      role: 'Department Head',
      officialName: meta.department !== 'N/A' ? `${meta.department} Head` : 'Department Head',
      titleDept: meta.department !== 'N/A' ? meta.department : 'Production & Operations',
      approvalStatus: 'CAPA Commitments Acknowledged',
      signOffDate: todayStr,
      signatureText: 'Signature / Stamp Pending',
    },
    {
      role: 'Factory General Manager',
      officialName: meta.generalManager,
      titleDept: 'General Manager (Operations & Compliance)',
      approvalStatus: isApproved
        ? 'Executive Approval Granted'
        : 'Pending Final Sign-Off',
      signOffDate: audit.approvalDate || todayStr,
      signatureText: isApproved ? 'Executive Counter-Sign Verified' : 'Signature / Stamp Pending',
    },
  ];
}

import React, { useState } from 'react';
import { X, Printer, FileText, AlertTriangle, FileSpreadsheet, RefreshCw, CheckCircle2 } from 'lucide-react';
import { AuditRecord, AuditSection, ChecklistItem, FactorySettings } from '../types/audit';
import { ScoreSummary } from '../services/scoringEngine';
import { exportAuditToPdf } from '../services/pdfExport';
import { buildSignOffEntries, getFactoryMeta } from '../services/reportData';

interface ReportPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  audit: AuditRecord;
  sections: AuditSection[];
  checklistItems: ChecklistItem[];
  scoreSummary: ScoreSummary;
  onExportExcel: () => void | Promise<unknown>;
  factorySettings?: FactorySettings;
}

export const ReportPrintModal: React.FC<ReportPrintModalProps> = ({
  isOpen,
  onClose,
  audit,
  sections,
  checklistItems,
  scoreSummary,
  onExportExcel,
  factorySettings,
}) => {
  const [busyAction, setBusyAction] = useState<'pdf' | 'excel' | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!isOpen) return null;

  const meta = getFactoryMeta(audit, factorySettings);
  const signOffEntries = buildSignOffEntries(audit, factorySettings);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setBusyAction('pdf');
    setStatusNotice(null);
    try {
      const filename = await exportAuditToPdf(
        audit,
        sections,
        checklistItems,
        scoreSummary,
        factorySettings
      );
      setStatusNotice({ type: 'success', text: `Downloaded PDF report: ${filename}` });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? `PDF export failed: ${err.message}` : 'PDF export failed. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportExcelClick = async () => {
    setBusyAction('excel');
    setStatusNotice(null);
    try {
      await onExportExcel();
      setStatusNotice({ type: 'success', text: 'Excel report (.xlsx) generated and downloaded.' });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? `Excel export failed: ${err.message}` : 'Excel export failed. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const ncItems = checklistItems.filter((item) => {
    const f = audit.findings[item.id];
    return f && (f.result === 'Non-Compliant' || f.result === 'Partially Compliant');
  });

  return (
    <div className="report-print-backdrop fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:inset-auto print:bg-white print:p-0 print:block print:overflow-visible">
      <div className="report-print-root bg-white rounded-2xl max-w-5xl w-full p-6 sm:p-10 shadow-2xl border border-slate-200 my-6 max-h-[95vh] overflow-y-auto print:my-0 print:max-w-none print:max-h-none print:overflow-visible print:shadow-none print:p-0 print:border-none print:rounded-none">
        {/* Modal Controls - Hidden during actual print */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-6 border-b border-slate-200 print:hidden">
          <div className="flex items-center justify-between w-full sm:w-auto">
            <div className="flex items-center space-x-2">
              <Printer className="w-5 h-5 text-blue-600" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Official Factory Audit Report
              </h3>
            </div>
            <button
              onClick={onClose}
              className="sm:hidden p-2 text-slate-400 hover:text-slate-600 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportExcelClick}
              disabled={busyAction !== null}
              className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center space-x-1.5 min-h-[44px] active:scale-95 shadow-xs"
            >
              {busyAction === 'excel' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
              <span>{busyAction === 'excel' ? 'Exporting...' : 'Export Excel (9 Sheets)'}</span>
            </button>

            <button
              onClick={handleDownloadPdf}
              disabled={busyAction !== null}
              className="flex-1 sm:flex-none px-4 py-2 text-xs font-bold rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60 flex items-center justify-center space-x-1.5 min-h-[44px] active:scale-95 shadow-xs"
            >
              {busyAction === 'pdf' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              <span>{busyAction === 'pdf' ? 'Building PDF...' : 'Download PDF (.pdf)'}</span>
            </button>

            <button
              onClick={handlePrint}
              disabled={busyAction !== null}
              className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-bold rounded-xl bg-slate-100 text-slate-800 border border-slate-300 hover:bg-slate-200 disabled:opacity-60 flex items-center justify-center space-x-1.5 min-h-[44px] active:scale-95"
            >
              <Printer className="w-4 h-4" />
              <span>Print View</span>
            </button>

            <button
              onClick={onClose}
              className="hidden sm:flex p-2 text-slate-400 hover:text-slate-600 rounded-lg min-h-[44px] min-w-[44px] items-center justify-center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {statusNotice && (
          <div
            className={`mb-5 p-3 rounded-lg border text-xs flex items-center space-x-2 print:hidden ${
              statusNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-red-50 border-red-300 text-red-900'
            }`}
          >
            {statusNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="break-all font-medium">{statusNotice.text}</span>
          </div>
        )}

        {/* PRINTABLE REPORT CONTENT */}
        <div className="space-y-6 text-slate-800 text-xs sm:text-sm">
          {/* Official Factory Header */}
          <div className="border-b-2 border-slate-900 pb-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start space-x-4">
                {factorySettings?.factoryLogo && (
                  <img
                    src={factorySettings.factoryLogo}
                    alt={factorySettings.factoryName}
                    className="max-h-16 max-w-[180px] object-contain shrink-0"
                  />
                )}
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    {meta.appName}
                  </div>
                  <div className="text-xl sm:text-2xl font-black text-slate-900 uppercase tracking-tight">
                    {meta.factoryName}
                  </div>
                  {meta.companyName !== 'N/A' && (
                    <div className="text-xs text-slate-700 font-semibold">
                      {meta.companyName}
                    </div>
                  )}
                  <div className="text-xs text-slate-600 font-medium">
                    {meta.factoryAddress}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                    {meta.contactPerson !== 'N/A' ? `Contact: ${meta.contactPerson}` : `Reg: ${meta.registrationNumber}`}
                    {meta.department !== 'N/A' ? ` • Dept: ${meta.department}` : ''}
                    {meta.isoCertifications !== 'N/A' ? ` • ${meta.isoCertifications}` : ''}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    Tel: {meta.contactPhone} • Email: {meta.contactEmail}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="inline-block px-3 py-1 rounded bg-slate-900 text-white font-mono text-xs font-bold uppercase">
                  Audit Report #{audit.id}
                </span>
                <div className="text-xs text-slate-500 mt-1 font-mono">
                  Date: {audit.auditDate} • {audit.auditTime}
                </div>
                <div className="text-[10px] text-emerald-700 font-bold mt-0.5">
                  {meta.registrationNumber !== 'N/A' ? `Reg: ${meta.registrationNumber}` : meta.appName}
                </div>
              </div>
            </div>
          </div>

          {/* Audit Scope Details Box */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Audit Title:</span>
              <span className="font-bold text-slate-900">{audit.title}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Buyer Name:</span>
              <span className="font-bold text-slate-900">{audit.buyerName}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Checklist Standard:</span>
              <span className="font-bold text-slate-900">{audit.checklistVersion}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Audit Scope / Line:</span>
              <span className="font-bold text-slate-900">{audit.floor} / {audit.line}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Style & Order Number:</span>
              <span className="font-bold text-slate-900">{audit.styleNumber || 'N/A'} (PO: {audit.orderOrPoNumber || 'N/A'})</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Yarn Lot & Count:</span>
              <span className="font-bold text-slate-900">{audit.yarnLotNumber || 'N/A'}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Lead Auditor:</span>
              <span className="font-bold text-slate-900">{audit.leadAuditor}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase font-bold">Audit Status:</span>
              <span className="font-bold text-slate-900">{audit.status}</span>
            </div>
          </div>

          {/* Executive Performance Summary Card */}
          <div className="p-4 rounded-xl border border-slate-300 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Overall Audit Compliance Score
              </span>
              <div className="flex items-baseline space-x-3 mt-1">
                <span className="text-3xl sm:text-4xl font-black text-slate-900 font-mono">
                  {scoreSummary.overallScore !== null ? `${scoreSummary.overallScore.toFixed(2)}%` : 'Not Assessed'}
                </span>
                <span
                  className={`px-3 py-1 rounded text-xs font-black uppercase ${
                    scoreSummary.overallStatus === 'GREEN'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : scoreSummary.overallStatus === 'YELLOW'
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : scoreSummary.overallStatus === 'RED'
                      ? 'bg-red-100 text-red-800 border border-red-300'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {scoreSummary.overallStatus === 'GREEN' && 'GREEN — Above 80% (Acceptable)'}
                  {scoreSummary.overallStatus === 'YELLOW' && 'YELLOW — 50% to 80% (Action Required)'}
                  {scoreSummary.overallStatus === 'RED' && 'RED — Below 50% (Critical Attention)'}
                  {scoreSummary.overallStatus === 'NOT_ASSESSED' && 'Not Assessed'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="p-2 bg-slate-50 rounded border border-slate-200">
                <span className="block font-black text-sm text-slate-900">{scoreSummary.totalAssessed}</span>
                <span className="text-[10px] text-slate-500 uppercase">Assessed</span>
              </div>
              <div className="p-2 bg-emerald-50 rounded border border-emerald-200">
                <span className="block font-black text-sm text-emerald-700">{scoreSummary.compliantCount}</span>
                <span className="text-[10px] text-emerald-700 uppercase">Compliant</span>
              </div>
              <div className="p-2 bg-amber-50 rounded border border-amber-200">
                <span className="block font-black text-sm text-amber-700">{scoreSummary.partialCount}</span>
                <span className="text-[10px] text-amber-700 uppercase">Partial</span>
              </div>
              <div className="p-2 bg-red-50 rounded border border-red-200">
                <span className="block font-black text-sm text-red-700">{scoreSummary.nonCompliantCount}</span>
                <span className="text-[10px] text-red-700 uppercase">Non-Compliant</span>
              </div>
            </div>
          </div>

          {/* Critical Findings Alert in Report */}
          {scoreSummary.criticalCount > 0 && (
            <div className="p-3.5 bg-red-50 rounded-xl border border-red-400 text-red-950 text-xs">
              <div className="flex items-center space-x-2 font-black uppercase text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <span>Critical Safety Finding Warning ({scoreSummary.criticalCount} Detected)</span>
              </div>
              <p className="mt-1 font-medium text-red-800">
                A high overall score does not override mandatory product safety non-compliances. Immediate senior management containment is required.
              </p>
            </div>
          )}

          {/* Section-Wise Score Summary Table */}
          <div>
            <h4 className="font-bold text-slate-900 text-sm uppercase tracking-wider mb-2">
              Section-Wise Performance Evaluation (19 Factory Sections)
            </h4>
            <table className="min-w-full divide-y divide-slate-200 text-xs border border-slate-200">
              <thead className="bg-slate-100 font-bold uppercase text-slate-700">
                <tr>
                  <th scope="col" className="p-2 text-left">#</th>
                  <th scope="col" className="p-2 text-left">Section Name</th>
                  <th scope="col" className="p-2 text-center">Score %</th>
                  <th scope="col" className="p-2 text-center">Rating</th>
                  <th scope="col" className="p-2 text-center">Compliant</th>
                  <th scope="col" className="p-2 text-center">Partial</th>
                  <th scope="col" className="p-2 text-center">Non-Compliant</th>
                  <th scope="col" className="p-2 text-center">Critical</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sections.map((sec, idx) => {
                  const s = scoreSummary.sectionScores[sec.id];
                  return (
                    <tr key={sec.id}>
                      <td className="p-2 font-mono text-slate-500">{idx + 1}</td>
                      <td className="p-2 font-bold text-slate-900">{sec.name}</td>
                      <td className="p-2 text-center font-mono font-bold">
                        {s && s.scorePercentage !== null ? `${s.scorePercentage.toFixed(1)}%` : 'Not Assessed'}
                      </td>
                      <td className="p-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            s?.status === 'GREEN'
                              ? 'bg-emerald-100 text-emerald-800'
                              : s?.status === 'YELLOW'
                              ? 'bg-amber-100 text-amber-800'
                              : s?.status === 'RED'
                              ? 'bg-red-100 text-red-800'
                              : 'text-slate-400'
                          }`}
                        >
                          {s?.status || 'NOT_ASSESSED'}
                        </span>
                      </td>
                      <td className="p-2 text-center text-emerald-700 font-bold">{s?.compliantCount || 0}</td>
                      <td className="p-2 text-center text-amber-700 font-bold">{s?.partialCount || 0}</td>
                      <td className="p-2 text-center text-red-700 font-bold">{s?.nonCompliantCount || 0}</td>
                      <td className="p-2 text-center font-bold text-red-600">{s?.criticalCount || 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Non-Compliance & Corrective Actions Table */}
          {ncItems.length > 0 && (
            <div>
              <h4 className="font-bold text-slate-900 text-sm uppercase tracking-wider mb-2">
                Non-Compliance Findings & Corrective Action Plan (CAPA)
              </h4>
              <table className="min-w-full divide-y divide-slate-200 text-xs border border-slate-200">
                <thead className="bg-slate-100 font-bold uppercase text-slate-700">
                  <tr>
                    <th scope="col" className="p-2 text-left">Item / Clause</th>
                    <th scope="col" className="p-2 text-left">Finding Description</th>
                    <th scope="col" className="p-2 text-left">Corrective Action Plan</th>
                    <th scope="col" className="p-2 text-left">Responsible Person</th>
                    <th scope="col" className="p-2 text-center">Target Date</th>
                    <th scope="col" className="p-2 text-center">CAPA Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {ncItems.map((item) => {
                    const f = audit.findings[item.id];
                    return (
                      <tr key={item.id}>
                        <td className="p-2">
                          <strong className="block text-slate-900">{item.sectionName}</strong>
                          <span className="font-mono text-[10px] text-slate-500">{item.buyerClause || item.id}</span>
                        </td>
                        <td className="p-2 text-red-800 font-medium">{f.findingDescription || item.question}</td>
                        <td className="p-2 text-slate-700">{f.correctiveAction || 'Pending Plan'}</td>
                        <td className="p-2 font-medium">{f.responsiblePerson || 'Unassigned'}</td>
                        <td className="p-2 text-center font-mono">{f.targetCompletionDate || 'TBD'}</td>
                        <td className="p-2 text-center font-bold">{f.capaStatus}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Official Sign-Off Signatures Block */}
          <div className="pt-8 border-t border-slate-300 grid grid-cols-2 sm:grid-cols-4 gap-5 text-center text-xs break-inside-avoid">
            {signOffEntries.map((entry) => (
              <div key={entry.role}>
                <div className="border-b border-slate-400 pb-1 font-bold text-slate-900">
                  {entry.officialName}
                </div>
                <div className="text-slate-500 mt-1">{entry.role}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{entry.approvalStatus}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

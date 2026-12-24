import React, { useState } from 'react';
import {
  X,
  Building2,
  BookOpen,
  FileText,
  CheckSquare,
  FileSpreadsheet,
  HelpCircle,
  Mail,
  Phone,
  ShieldCheck,
  MapPin,
  ArrowRight,
  Layers,
  RefreshCw,
  ClipboardCheck,
  AlertTriangle,
} from 'lucide-react';
import { ISO_9001_CLAUSES } from '../data/isoClauses';
import { DEFAULT_SWEATER_SECTIONS } from '../data/defaultSections';
import { APP_NAME } from '../data/defaultSettings';
import type { FactorySettings } from '../types/audit';

export type QuickAccessTopic =
  | 'factory-profile'
  | 'iso-guideline'
  | 'qms-manual'
  | 'compliance-checklist'
  | 'standard-templates'
  | 'help-support';

interface QuickAccessModalProps {
  topic: QuickAccessTopic | null;
  onClose: () => void;
  isAuthenticated?: boolean;
  factorySettings?: FactorySettings | null;
  onRequestSignIn?: (targetTab?: string) => void;
  onNavigateWorkspace?: (tab: string) => void;
}

const QM_PRINCIPLES = [
  { num: '01', name: 'Customer Focus', desc: 'Meet buyer quality expectations consistently and understand current and future product requirements.' },
  { num: '02', name: 'Leadership', desc: 'Establish unified direction, clear quality policy, and accountability across all factory floors.' },
  { num: '03', name: 'Engagement of People', desc: 'Empower competent inspectors, knitters, linkers, and supervisors through training and clear SOPs.' },
  { num: '04', name: 'Process Approach', desc: 'Manage yarn inward, knitting, linking, washing, finishing, and packing as interconnected processes.' },
  { num: '05', name: 'Improvement', desc: 'Maintain ongoing focus on reducing defect rates, rework, and audit nonconformities.' },
  { num: '06', name: 'Evidence-Based Decision Making', desc: 'Rely on AQL data, defect logs, calibration records, and internal audit results.' },
  { num: '07', name: 'Relationship Management', desc: 'Evaluate and align yarn suppliers, trims vendors, and subcontracted units for steady conformity.' },
];

const ISO_SECTIONS = [
  { id: 'intro', label: 'Introduction' },
  { id: 'principles', label: '7 Principles' },
  { id: 'clauses', label: 'Clauses 4–10' },
  { id: 'docs', label: 'Documented Info' },
  { id: 'audit', label: 'Internal Audit' },
  { id: 'capa', label: 'Corrective Action' },
  { id: 'improve', label: 'Continuous Improvement' },
] as const;

export const QuickAccessModal: React.FC<QuickAccessModalProps> = ({
  topic,
  onClose,
  isAuthenticated = false,
  factorySettings,
  onRequestSignIn,
  onNavigateWorkspace,
}) => {
  const [isoSection, setIsoSection] = useState<(typeof ISO_SECTIONS)[number]['id']>('intro');

  if (!topic) return null;

  const meta: Record<QuickAccessTopic, { title: string; subtitle: string; icon: React.ReactNode }> = {
    'factory-profile': {
      title: 'Factory Profile',
      subtitle: 'Dynamic registered facility information loaded per authenticated account',
      icon: <Building2 className="w-5 h-5 text-amber-300" />,
    },
    'iso-guideline': {
      title: 'ISO 9001:2015 Guideline',
      subtitle: 'Structured quality management reference for sweater & garment manufacturing',
      icon: <BookOpen className="w-5 h-5 text-amber-300" />,
    },
    'qms-manual': {
      title: 'QMS Manual Overview',
      subtitle: 'Core quality policy, process interaction map, and governance standards',
      icon: <FileText className="w-5 h-5 text-amber-300" />,
    },
    'compliance-checklist': {
      title: 'Compliance Checklist Structure',
      subtitle: 'Standard 19-section sweater & garment audit checklist framework',
      icon: <CheckSquare className="w-5 h-5 text-amber-300" />,
    },
    'standard-templates': {
      title: 'Standard Audit Templates',
      subtitle: 'Pre-structured inspection, CAPA, calibration, and executive report templates',
      icon: <FileSpreadsheet className="w-5 h-5 text-amber-300" />,
    },
    'help-support': {
      title: 'Help & Support',
      subtitle: 'Quick start guide, account verification help, and administrator contact',
      icon: <HelpCircle className="w-5 h-5 text-amber-300" />,
    },
  };

  const activeMeta = meta[topic];

  return (
    <div className="fixed inset-0 z-[110] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white text-slate-900 rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#061433] via-[#0b2a6e] to-[#1554e6] text-white p-5 sm:p-6 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start space-x-3.5">
            <div className="w-11 h-11 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              {activeMeta.icon}
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">{activeMeta.title}</h2>
              <p className="text-xs text-blue-100/90 mt-0.5">{activeMeta.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 text-sm">
          {topic === 'factory-profile' && (
            isAuthenticated && factorySettings?.factoryName ? (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-slate-200">
                  {factorySettings.factoryLogo ? (
                    <img
                      src={factorySettings.factoryLogo}
                      alt={factorySettings.factoryName}
                      className="h-16 max-w-[160px] object-contain rounded-xl border border-slate-200 p-2 bg-white"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                      <Building2 className="w-8 h-8" />
                    </div>
                  )}
                  <div>
                    <h3 className="text-xl font-extrabold text-slate-900">{factorySettings.factoryName}</h3>
                    {factorySettings.companyName && (
                      <p className="text-xs font-semibold text-blue-700 mt-0.5">{factorySettings.companyName}</p>
                    )}
                    {factorySettings.isoCertifications && (
                      <p className="text-xs text-slate-500 mt-1">{factorySettings.isoCertifications}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-slate-500 font-semibold">Factory Address</div>
                    <div className="text-slate-900 font-medium flex items-start space-x-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 mt-0.5 shrink-0" />
                      <span>{factorySettings.factoryAddress || 'Not configured yet'}</span>
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-slate-500 font-semibold">Contact Person</div>
                    <div className="text-slate-900 font-medium">{factorySettings.contactPerson || 'Not specified'}</div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-slate-500 font-semibold">Contact Email</div>
                    <div className="text-slate-900 font-medium">{factorySettings.contactEmail || 'Not specified'}</div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-slate-500 font-semibold">Contact Phone</div>
                    <div className="text-slate-900 font-medium tabular-nums">{factorySettings.contactPhone || 'Not specified'}</div>
                  </div>
                </div>

                {onNavigateWorkspace && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateWorkspace('settings');
                        onClose();
                      }}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center space-x-2"
                    >
                      <span>Open Full Factory Profile Settings</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 px-4 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mx-auto">
                  <Building2 className="w-8 h-8" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-base font-extrabold text-slate-900">Dynamic Account-Based Factory Profiles</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {APP_NAME} never displays hardcoded factory names or logos. Sign in with your registered account to view or configure your facility&apos;s name, logo, group name, address, and contact details.
                  </p>
                </div>
                {onRequestSignIn && (
                  <button
                    type="button"
                    onClick={() => {
                      onRequestSignIn('settings');
                      onClose();
                    }}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center space-x-2 min-h-[40px]"
                  >
                    <span>Sign In to View Your Factory</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )
          )}

          {topic === 'iso-guideline' && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-xl">
                {ISO_SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setIsoSection(s.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      isoSection === s.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {isoSection === 'intro' && (
                <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <h3 className="text-base font-extrabold text-slate-900">Introduction to ISO 9001:2015</h3>
                  <p>
                    ISO 9001:2015 is the internationally recognized standard for Quality Management Systems (QMS). It provides a structured framework to consistently meet buyer and regulatory requirements, monitor operational risk, and drive measurable quality improvement across garment and sweater manufacturing units.
                  </p>
                  <p>
                    The standard follows the <strong>High-Level Structure (Clauses 4–10)</strong> anchored on the <strong>Plan–Do–Check–Act (PDCA)</strong> cycle and risk-based thinking—ensuring every stage from yarn inward to final AQL dispatch is controlled and traceable.
                  </p>
                </div>
              )}

              {isoSection === 'principles' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {QM_PRINCIPLES.map((p) => (
                    <div key={p.num} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <div className="text-xs font-extrabold text-blue-700">{p.num}. {p.name}</div>
                      <p className="text-xs text-slate-600 leading-relaxed">{p.desc}</p>
                    </div>
                  ))}
                </div>
              )}

              {isoSection === 'clauses' && (
                <div className="space-y-2.5">
                  {ISO_9001_CLAUSES.map((c) => (
                    <div key={c.clauseNumber} className="p-4 rounded-xl border border-slate-200 bg-white space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-blue-700">Clause {c.clauseNumber}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-xs font-extrabold text-slate-900">{c.title}</span>
                      </div>
                      <p className="text-xs text-slate-600">{c.description}</p>
                      <p className="text-xs text-slate-500 pt-1">
                        <strong className="text-slate-700">Factory Application:</strong> {c.sweaterIndustryApplication}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {isoSection === 'docs' && (
                <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <h3 className="text-base font-extrabold text-slate-900">Documented Information (Clause 7.5)</h3>
                  <p>
                    ISO 9001:2015 distinguishes between documents to <strong>maintain</strong> (quality policy, SOPs, work instructions, approved golden samples) and records to <strong>retain</strong> (inspection logs, metal detector calibration logs, internal audit reports, CAPA closure proofs).
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
                    <li>Maintain a Master Document Register with revision numbers, approval dates, and owners.</li>
                    <li>Control floor distribution so obsolete tech-packs or measurement sheets are immediately withdrawn.</li>
                    <li>Back up digital audit logs and retain objective photo evidence per buyer retention rules (typically 2–3 years).</li>
                  </ul>
                </div>
              )}

              {isoSection === 'audit' && (
                <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <h3 className="text-base font-extrabold text-slate-900">Internal Audit Guidelines (Clause 9.2)</h3>
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
                    <li>Plan internal audits at defined intervals covering all manufacturing and support departments.</li>
                    <li>Ensure auditor independence—auditors must not evaluate their own department&apos;s work.</li>
                    <li>Verify objective evidence on the production floor, not just paperwork in binders.</li>
                    <li>Grade findings clearly (Critical, Major, Minor, Observation) and present summaries to Top Management.</li>
                  </ul>
                </div>
              )}

              {isoSection === 'capa' && (
                <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <h3 className="text-base font-extrabold text-slate-900">Corrective Action Guidelines (Clause 10.2)</h3>
                  <ol className="list-decimal pl-5 space-y-1.5 text-slate-600">
                    <li><strong>Immediate Containment:</strong> Quarantine affected lots or red-tag nonconforming panels immediately.</li>
                    <li><strong>Root Cause Analysis:</strong> Perform structured 5-Why or Fishbone analysis to identify the true systemic cause.</li>
                    <li><strong>Corrective &amp; Preventive Action:</strong> Assign clear owners, realistic target dates, and preventive controls.</li>
                    <li><strong>Effectiveness Verification:</strong> Require objective evidence review and authorized Manager / Super Admin sign-off before closure.</li>
                  </ol>
                </div>
              )}

              {isoSection === 'improve' && (
                <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <h3 className="text-base font-extrabold text-slate-900">Continuous Improvement (Clause 10.3 &amp; PDCA)</h3>
                  <p>
                    Use recurring audit trends, DHU (Defects per Hundred Units), rework ratios, buyer audit feedback, and Management Review outputs to systematically raise quality performance quarter over quarter.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                    {[
                      { k: 'Plan', v: 'Set quality KPIs, audit schedules & risk controls' },
                      { k: 'Do', v: 'Execute floor audits, inspections & SOPs' },
                      { k: 'Check', v: 'Measure score trends, AQL rates & findings' },
                      { k: 'Act', v: 'Close CAPAs & standardize improvements' },
                    ].map((step) => (
                      <div key={step.k} className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                        <div className="font-extrabold text-blue-800 flex items-center space-x-1">
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>{step.k}</span>
                        </div>
                        <p className="text-[11px] text-blue-900/80 mt-1">{step.v}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {topic === 'qms-manual' && (
            <div className="space-y-4 text-xs text-slate-700 leading-relaxed">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <h3 className="text-sm font-extrabold text-slate-900">1. Purpose &amp; Scope</h3>
                <p>
                  This Quality Management System Manual defines how quality audits, buyer compliance checks, nonconformity controls, corrective actions, and management reviews are governed across registered manufacturing facilities inside <strong>{APP_NAME}</strong>.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <h3 className="text-sm font-extrabold text-slate-900">2. End-to-End Sweater &amp; Garment Process Map</h3>
                <p className="font-semibold text-blue-800">
                  Yarn Inward &amp; Store → Knitting → Linking → Washing &amp; Softening → Finishing &amp; Ironing → Inline / Final QC &amp; Metal Detection → Packing &amp; Dispatch
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <h3 className="text-sm font-extrabold text-slate-900">3. Role Accountability</h3>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  <li><strong>Primary Super Admin (Robin Hossain):</strong> System governance, user approvals, role permissions, factory assignments, QMS Jobs, and Google Sheets sync.</li>
                  <li><strong>Manager:</strong> Leads audits, verifies and closes CAPA findings, approves/publishes audit reports, and manages factory details.</li>
                  <li><strong>Executive / Officer:</strong> Executes checklists, documents observations and photo evidence, and updates assigned CAPA actions.</li>
                  <li><strong>Top Management:</strong> Reviews compliance dashboards, executive summaries, trends, and exported audit reports.</li>
                </ul>
              </div>
            </div>
          )}

          {topic === 'compliance-checklist' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600">
                Explore the structured audit sections pre-configured inside <strong>{APP_NAME}</strong>. Sign in to run scored audits, attach photo evidence, and generate buyer-ready Excel/PDF reports.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DEFAULT_SWEATER_SECTIONS.map((sec, idx) => (
                  <div key={sec.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-start space-x-2.5">
                    <span className="font-mono text-xs font-extrabold text-blue-700 mt-0.5 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{sec.name}</div>
                      {sec.description && (
                        <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{sec.description}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {topic === 'standard-templates' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {[
                { icon: ClipboardCheck, title: 'Internal QMS Audit Report (9-Sheet Excel)', desc: 'Corporate formatted workbook with Executive Summary, Section Scores, NC Log, CAPA Tracker, and Sign-Off.' },
                { icon: AlertTriangle, title: 'CAPA & 5-Why Root Cause Log', desc: 'Tracks containment, root cause, corrective & preventive action, owner, target date, and closure verification.' },
                { icon: ShieldCheck, title: 'Final AQL Inspection Summary', desc: 'Level II AQL sampling documentation covering Major/Minor thresholds and shipment release sign-off.' },
                { icon: Layers, title: 'Calibration & Metal Detector Register', desc: 'Tracks pull testers, scales, lux meters, and 9-point ferrous sphere metal detector checks.' },
              ].map((tpl) => {
                const Icon = tpl.icon;
                return (
                  <div key={tpl.title} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="flex items-center space-x-2 text-blue-700">
                      <Icon className="w-4 h-4 shrink-0" />
                      <h4 className="font-extrabold text-slate-900">{tpl.title}</h4>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{tpl.desc}</p>
                  </div>
                );
              })}
              <div className="sm:col-span-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isAuthenticated && onNavigateWorkspace) {
                      onNavigateWorkspace('excel-report');
                    } else if (onRequestSignIn) {
                      onRequestSignIn('excel-report');
                    }
                    onClose();
                  }}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center space-x-2"
                >
                  <span>{isAuthenticated ? 'Open Excel & PDF Report Center' : 'Sign In to Export Reports'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {topic === 'help-support' && (
            <div className="space-y-4 text-xs text-slate-700">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-extrabold text-slate-900">Registration &amp; Email OTP</div>
                  <p className="text-slate-600 leading-relaxed">
                    New users verify their email using a 6-digit OTP code (valid 5 minutes). Once verified, the account waits for Primary Super Admin approval before signing in.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-extrabold text-slate-900">Forgot Password Recovery</div>
                  <p className="text-slate-600 leading-relaxed">
                    Click &quot;Forgot password?&quot; on the Sign In card, enter your registered email, and submit the 6-digit reset code with your new password.
                  </p>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="font-extrabold text-blue-950">Direct System Support</div>
                  <p className="text-blue-900/80 mt-0.5">Primary Super Admin &amp; System Architect: Robin Hossain</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href="mailto:robin.hossain.ok@gmail.com"
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center space-x-1.5"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email Support</span>
                  </a>
                  <a
                    href="tel:+8801706445894"
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold inline-flex items-center space-x-1.5"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Support</span>
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

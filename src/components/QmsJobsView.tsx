import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Briefcase,
  MapPin,
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  Search,
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Banknote,
  Layers,
  Crown,
} from 'lucide-react';
import type { QmsJobPosting } from '../types/audit';
import {
  fetchPublishedJobs,
  fetchAdminJobs,
  createJobApi,
  updateJobApi,
  setJobStatusApi,
  deleteJobApi,
  isSafeExternalHref,
  JobFormInput,
} from '../services/jobsService';

interface QmsJobsViewProps {
  /** Strictly true only when signed in as the Primary Super Admin (Robin Hossain). */
  canManageJobs?: boolean;
  /** Render compactly inside a modal overlay when opened from the landing Quick Access dock. */
  isModal?: boolean;
  onClose?: () => void;
  language?: 'EN' | 'BN';
}

const EMPTY_FORM: JobFormInput = {
  title: '',
  companyName: '',
  location: '',
  department: 'Quality Assurance / QMS',
  experience: '',
  salary: '',
  deadline: '',
  description: '',
  applyUrl: '',
  status: 'published',
};

export const QmsJobsView: React.FC<QmsJobsViewProps> = ({
  canManageJobs = false,
  isModal = false,
  onClose,
  language = 'EN',
}) => {
  const [jobs, setJobs] = useState<QmsJobPosting[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');

  // Create / Edit Modal state (Primary Super Admin only)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<QmsJobPosting | null>(null);
  const [form, setForm] = useState<JobFormInput>({ ...EMPTY_FORM });

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<QmsJobPosting | null>(null);

  // Expanded job description view
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      if (canManageJobs) {
        const res = await fetchAdminJobs();
        if (res.success) {
          setJobs(res.jobs);
        } else {
          setJobs(await fetchPublishedJobs());
        }
      } else {
        setJobs(await fetchPublishedJobs());
      }
    } finally {
      setLoading(false);
    }
  }, [canManageJobs]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => {
      if (j.department) set.add(j.department);
    });
    return Array.from(set).sort();
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((j) => {
      if (!canManageJobs && j.status !== 'published') return false;
      if (canManageJobs && statusFilter !== 'all' && j.status !== statusFilter) return false;
      if (departmentFilter !== 'all' && j.department !== departmentFilter) return false;
      if (q) {
        const hit =
          j.title.toLowerCase().includes(q) ||
          j.companyName.toLowerCase().includes(q) ||
          j.location.toLowerCase().includes(q) ||
          j.department.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [jobs, canManageJobs, statusFilter, departmentFilter, searchQuery]);

  const openCreateForm = () => {
    setEditingJob(null);
    setForm({ ...EMPTY_FORM });
    setNotice(null);
    setEditorOpen(true);
  };

  const openEditForm = (job: QmsJobPosting) => {
    setEditingJob(job);
    setForm({
      title: job.title,
      companyName: job.companyName,
      location: job.location,
      department: job.department,
      experience: job.experience,
      salary: job.salary || '',
      deadline: job.deadline,
      description: job.description,
      applyUrl: job.applyUrl,
      status: job.status,
    });
    setNotice(null);
    setEditorOpen(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!isSafeExternalHref(form.applyUrl)) {
      setNotice({
        type: 'error',
        text: 'Application link must start with https://, http://, or mailto:.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = editingJob
        ? await updateJobApi(editingJob.id, form)
        : await createJobApi(form);
      if (res.success) {
        setEditorOpen(false);
        setEditingJob(null);
        setNotice({
          type: 'success',
          text: editingJob ? 'Job posting updated successfully.' : 'Job posting created successfully.',
        });
        await loadJobs();
      } else {
        setNotice({ type: 'error', text: res.error || 'Could not save job posting.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublish = async (job: QmsJobPosting) => {
    setBusy(true);
    setNotice(null);
    try {
      const nextStatus = job.status === 'published' ? 'draft' : 'published';
      const res = await setJobStatusApi(job.id, nextStatus);
      if (res.success) {
        setNotice({
          type: 'success',
          text: nextStatus === 'published' ? `"${job.title}" is now published.` : `"${job.title}" moved to draft.`,
        });
        await loadJobs();
      } else {
        setNotice({ type: 'error', text: res.error || 'Failed to update job visibility.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await deleteJobApi(deleteTarget.id);
      if (res.success) {
        setDeleteTarget(null);
        setNotice({ type: 'success', text: 'Job posting deleted.' });
        await loadJobs();
      } else {
        setNotice({ type: 'error', text: res.error || 'Failed to delete job posting.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const isDeadlinePassed = (dateStr: string) => {
    if (!dateStr) return false;
    const end = new Date(`${dateStr}T23:59:59Z`);
    return !Number.isNaN(end.getTime()) && end.getTime() < Date.now();
  };

  const bodyContent = (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#061433] via-[#0b2a6e] to-[#1554e6] text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start space-x-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                {language === 'EN' ? 'QMS Jobs & Careers' : 'কিউএমএস চাকরি ও ক্যারিয়ার'}
              </h2>
              {canManageJobs && (
                <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-amber-200 border border-amber-300/40 px-2 py-0.5 rounded-md">
                  <Crown className="w-3 h-3" />
                  <span>Primary Super Admin</span>
                </span>
              )}
            </div>
            <p className="text-xs text-blue-100/90 mt-1 max-w-xl">
              {language === 'EN'
                ? 'Published Quality Management, Compliance, Audit, and Garment Technical job circulars curated for QMS professionals.'
                : 'কোয়ালিটি ম্যানেজমেন্ট, কমপ্লায়েন্স এবং অডিট পেশাদারদের জন্য প্রকাশিত চাকরির বিজ্ঞপ্তি।'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canManageJobs && (
            <button
              type="button"
              onClick={openCreateForm}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center space-x-1.5 transition-colors whitespace-nowrap min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>{language === 'EN' ? 'Post New Job' : 'নতুন চাকরি যোগ'}</span>
            </button>
          )}
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Close QMS Jobs"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Notices */}
      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center space-x-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="p-1 hover:bg-black/5 rounded-lg">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search job title, factory, location, department..."
            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="px-3 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold bg-white text-slate-800"
        >
          <option value="all">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        {canManageJobs && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'published' | 'draft')}
            className="px-3 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold bg-white text-slate-800"
          >
            <option value="all">All Status</option>
            <option value="published">Published</option>
            <option value="draft">Draft / Hidden</option>
          </select>
        )}
      </div>

      {/* Job Listings */}
      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center text-slate-500 space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <span className="text-xs font-medium">Loading job circulars...</span>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="py-14 px-6 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-2">
          <Briefcase className="w-9 h-9 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">
            {jobs.length === 0 ? 'No job circulars published yet' : 'No matching job circulars found'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {canManageJobs
              ? 'Click "Post New Job" to publish your first QMS or garment compliance opportunity.'
              : 'New quality management and compliance job postings published by the Primary Super Admin will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredJobs.map((job) => {
            const expired = isDeadlinePassed(job.deadline);
            const safeApply = isSafeExternalHref(job.applyUrl);
            const isExpanded = expandedJobId === job.id;

            return (
              <div
                key={job.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-blue-300 transition-colors"
              >
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-blue-700">{job.department}</span>
                      <span aria-hidden="true">·</span>
                      <span className={job.status === 'published' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {job.status === 'published' ? 'Published' : 'Draft'}
                      </span>
                      {expired && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-600 font-semibold">Deadline Passed</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                      {job.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-0.5">
                      <span className="inline-flex items-center space-x-1.5">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-800">{job.companyName}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{job.location}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1.5">
                        <Layers className="w-3.5 h-3.5 text-slate-400" />
                        <span>{job.experience}</span>
                      </span>
                      {job.salary && (
                        <span className="inline-flex items-center space-x-1.5">
                          <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="font-semibold text-emerald-800 tabular-nums">{job.salary}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center space-x-1.5">
                        <Calendar className="w-3.5 h-3.5 text-amber-600" />
                        <span className="tabular-nums">Deadline: {job.deadline}</span>
                      </span>
                    </div>
                  </div>

                  {/* Primary Action + Admin Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {safeApply && !expired ? (
                      <a
                        href={job.applyUrl}
                        target={job.applyUrl.startsWith('mailto:') ? undefined : '_blank'}
                        rel={job.applyUrl.startsWith('mailto:') ? undefined : 'noopener noreferrer'}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap min-h-[40px]"
                      >
                        <span>Apply Now</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <span className="px-3 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-semibold inline-flex items-center space-x-1.5 min-h-[40px]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{expired ? 'Closed' : 'Link Unavailable'}</span>
                      </span>
                    )}

                    {canManageJobs && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(job)}
                          disabled={busy}
                          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[40px] min-w-[40px] flex items-center justify-center"
                          title="Edit Job"
                          aria-label="Edit Job"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(job)}
                          disabled={busy}
                          className={`p-2 rounded-xl min-h-[40px] min-w-[40px] flex items-center justify-center ${
                            job.status === 'published'
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                          }`}
                          title={job.status === 'published' ? 'Unpublish (Move to Draft)' : 'Publish Job'}
                          aria-label={job.status === 'published' ? 'Unpublish Job' : 'Publish Job'}
                        >
                          {job.status === 'published' ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(job)}
                          disabled={busy}
                          className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 min-h-[40px] min-w-[40px] flex items-center justify-center"
                          title="Delete Job"
                          aria-label="Delete Job"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Job Description */}
                <div className="mt-3 pt-3 border-t border-slate-100">
                  <p className={`text-xs text-slate-600 leading-relaxed whitespace-pre-line ${isExpanded ? '' : 'line-clamp-3'}`}>
                    {job.description}
                  </p>
                  {job.description.length > 180 && (
                    <button
                      type="button"
                      onClick={() => setExpandedJobId(isExpanded ? null : job.id)}
                      className="mt-1.5 text-xs font-bold text-blue-700 hover:underline"
                    >
                      {isExpanded ? 'Show less' : 'Read full circular'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Primary Super Admin Create / Edit Job Modal */}
      {editorOpen && canManageJobs && (
        <div className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveJob}
            className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingJob ? 'Edit Job Posting' : 'Post New QMS Job Circular'}
                </h3>
                <p className="text-xs text-slate-500">
                  Only published circulars are visible to guests and other users.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Job Title *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Senior Quality Assurance Manager (Sweater)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Factory / Company Name *</label>
                <input
                  type="text"
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Company or factory name"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Location *</label>
                <input
                  type="text"
                  required
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="e.g. Gazipur, Dhaka"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Department *</label>
                <input
                  type="text"
                  required
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="e.g. Quality Assurance / QMS"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Experience *</label>
                <input
                  type="text"
                  required
                  value={form.experience}
                  onChange={(e) => setForm({ ...form, experience: e.target.value })}
                  placeholder="e.g. 5–8 years"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Salary (Optional)</label>
                <input
                  type="text"
                  value={form.salary}
                  onChange={(e) => setForm({ ...form, salary: e.target.value })}
                  placeholder="e.g. Negotiable or BDT 65,000–85,000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Application Deadline *</label>
                <input
                  type="date"
                  required
                  value={form.deadline}
                  onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Application Link / Email *</label>
                <input
                  type="text"
                  required
                  value={form.applyUrl}
                  onChange={(e) => setForm({ ...form, applyUrl: e.target.value })}
                  placeholder="https://company.com/careers/apply or mailto:hr@company.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Job Description *</label>
                <textarea
                  required
                  rows={5}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Key responsibilities, ISO 9001/buyer compliance experience, education, and application instructions..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Visibility</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="published">Published (Visible to all)</option>
                  <option value="draft">Draft (Primary Super Admin only)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold min-h-[40px]"
              >
                {busy ? 'Saving...' : editingJob ? 'Save Changes' : 'Save Job Posting'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[130] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Delete Job Posting</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently remove <strong>{deleteTarget.title}</strong> ({deleteTarget.companyName})? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold min-h-[40px]"
              >
                {busy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-[110] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
        <div className="bg-slate-50 text-slate-900 rounded-3xl max-w-5xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200">
          {bodyContent}
        </div>
      </div>
    );
  }

  return bodyContent;
};

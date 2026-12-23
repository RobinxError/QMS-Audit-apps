import React, { useState, useRef, useEffect } from 'react';
import {
  Building2,
  Briefcase,
  Upload,
  Image as ImageIcon,
  Trash2,
  Save,
  CheckCircle2,
  AlertCircle,
  Phone,
  Mail,
  Globe,
  MapPin,
  FileText,
  ShieldCheck,
  Sparkles,
  Info,
  Award,
  User,
  Layers,
} from 'lucide-react';
import { FactorySettings, UserRole } from '../types/audit';
import { validateAndProcessLogoFile } from '../services/authService';
import { APP_NAME } from '../data/defaultSettings';

interface FactorySettingsViewProps {
  settings: FactorySettings;
  onSaveSettings: (newSettings: FactorySettings) => Promise<{ success: boolean; error?: string }>;
  userRole: UserRole;
  language: 'EN' | 'BN';
  readOnly?: boolean;
}

export const FactorySettingsView: React.FC<FactorySettingsViewProps> = ({
  settings,
  onSaveSettings,
  language,
  readOnly = false,
}) => {
  const [formData, setFormData] = useState<FactorySettings>({ ...settings });
  const [logoPreview, setLogoPreview] = useState<string>(settings.factoryLogo || '');
  const [logoFileStats, setLogoFileStats] = useState<{ sizeKb?: number; dimensions?: { width: number; height: number } }>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [logoError, setLogoError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canEdit = !readOnly;

  useEffect(() => {
    setFormData({ ...settings });
    setLogoPreview(settings.factoryLogo || '');
  }, [settings]);

  const handleInputChange = (field: keyof FactorySettings, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setSaveStatus('idle');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError('');
    const file = e.target.files?.[0];
    if (!file) return;

    const result = await validateAndProcessLogoFile(file);
    if (!result.valid || !result.dataUrl) {
      setLogoError(result.error || 'Failed to process image');
      return;
    }

    setLogoPreview(result.dataUrl);
    setLogoFileStats({ sizeKb: result.sizeKb, dimensions: result.dimensions });
    setFormData((prev) => ({ ...prev, factoryLogo: result.dataUrl! }));
    setSaveStatus('idle');
  };

  const handleRemoveLogo = () => {
    setLogoPreview('');
    setFormData((prev) => ({ ...prev, factoryLogo: '' }));
    setLogoFileStats({});
    setLogoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      setSaveStatus('error');
      setStatusMessage(
        language === 'EN'
          ? 'Shared guest sessions cannot modify factory profiles.'
          : 'শেয়ার্ড গেস্ট সেশন থেকে ফ্যাক্টরি প্রোফাইল পরিবর্তন করা যাবে না।'
      );
      return;
    }

    if (!formData.factoryName.trim()) {
      setSaveStatus('error');
      setStatusMessage(
        language === 'EN'
          ? 'Factory Name is required.'
          : 'ফ্যাক্টরির নাম আবশ্যক।'
      );
      return;
    }

    setIsSaving(true);
    setSaveStatus('idle');
    try {
      const updated: FactorySettings = {
        ...formData,
        factoryName: formData.factoryName.trim(),
        factoryLogo: logoPreview,
        updatedAt: new Date().toISOString(),
      };
      const result = await onSaveSettings(updated);
      if (result.success) {
        setSaveStatus('success');
        setStatusMessage(
          language === 'EN'
            ? 'Your factory profile has been saved. All dashboards, Excel exports, and PDF reports are now updated.'
            : 'আপনার ফ্যাক্টরি প্রোফাইল সফলভাবে সংরক্ষিত হয়েছে! সকল ড্যাশবোর্ড ও রিপোর্ট আপডেট হয়েছে।'
        );
        setTimeout(() => setSaveStatus('idle'), 4000);
      } else {
        setSaveStatus('error');
        setStatusMessage(
          result.error ||
            (language === 'EN'
              ? 'Failed to save profile. Please verify inputs.'
              : 'প্রোফাইল সংরক্ষণ ব্যর্থ হয়েছে।')
        );
      }
    } catch (err: any) {
      setSaveStatus('error');
      setStatusMessage(err?.message || 'Error occurred while saving profile.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-slate-800 relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-blue-500/10 transform skew-x-12 pointer-events-none" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 text-xs font-bold text-blue-400 uppercase tracking-widest mb-1.5">
              <Building2 className="w-4 h-4" />
              <span>{APP_NAME}</span>
            </div>
            <h1 className="text-xl sm:text-3xl font-extrabold text-white tracking-tight">
              {language === 'EN' ? 'Factory Profile & Settings' : 'ফ্যাক্টরি প্রোফাইল ও সেটিংস'}
            </h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              {language === 'EN'
                ? 'Manage your own factory profile, logo, contact information, and optional compliance details. Changes apply strictly to your account, audits, Excel exports, and PDF reports.'
                : 'আপনার নিজস্ব ফ্যাক্টরি প্রোফাইল, লোগো ও যোগাযোগের তথ্য আপডেট করুন। এটি শুধুমাত্র আপনার অ্যাকাউন্ট, অডিট ও রিপোর্টে প্রযোজ্য হবে।'}
            </p>
          </div>

          <div className="shrink-0 flex items-center space-x-2">
            <span className="px-3 py-1.5 rounded-xl bg-blue-500/20 text-blue-300 border border-blue-500/30 text-xs font-mono font-bold flex items-center space-x-1.5">
              <Award className="w-4 h-4 text-amber-400" />
              <span>{formData.isoCertifications?.split(',')[0]?.trim() || 'ISO 9001:2015'}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Status Alert */}
      {saveStatus === 'success' && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl flex items-center space-x-3 shadow-sm text-xs sm:text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}
      {saveStatus === 'error' && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-900 rounded-2xl flex items-center space-x-3 shadow-sm text-xs sm:text-sm font-semibold">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Main Settings Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* LEFT 2 COLS: Profile & Contacts */}
          <div className="lg:col-span-2 space-y-6">
            {/* Card 1: Factory Profile */}
            <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center space-x-2 pb-3 border-b border-slate-100">
                <Building2 className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {language === 'EN' ? 'Factory & Company Information' : 'ফ্যাক্টরি ও কোম্পানির তথ্য'}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Factory Name' : 'ফ্যাক্টরির নাম'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.factoryName}
                    onChange={(e) => handleInputChange('factoryName', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Enter your factory name' : 'আপনার ফ্যাক্টরির নাম লিখুন'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Company Name' : 'কোম্পানির নাম'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.companyName || ''}
                    onChange={(e) => handleInputChange('companyName', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Parent company or group name' : 'কোম্পানি বা গ্রুপের নাম'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Registration Number' : 'নিবন্ধন নম্বর'}
                  </label>
                  <input
                    type="text"
                    value={formData.registrationNumber || ''}
                    onChange={(e) => handleInputChange('registrationNumber', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Trade / Association Reg. No.' : 'নিবন্ধন নম্বর লিখুন'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Tax ID / TIN / Trade License' : 'ট্যাক্স আইডি / টিআইএন নম্বর'}
                  </label>
                  <input
                    type="text"
                    value={formData.taxIdOrTin || ''}
                    onChange={(e) => handleInputChange('taxIdOrTin', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Optional license or tax ID' : 'ঐচ্ছিক ট্যাক্স আইডি'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Factory Slogan / Tagline' : 'ফ্যাক্টরি স্লোগান'}
                  </label>
                  <input
                    type="text"
                    value={formData.tagline || ''}
                    onChange={(e) => handleInputChange('tagline', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Short quality statement or tagline' : 'সংক্ষিপ্ত মান বিবৃতি'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Established Year' : 'প্রতিষ্ঠা সাল'}
                  </label>
                  <input
                    type="text"
                    value={formData.establishedYear || ''}
                    onChange={(e) => handleInputChange('establishedYear', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'e.g. 2015' : 'যেমন: ২০১৫'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Workforce & Capacity' : 'কর্মীবাহিনী ও সক্ষমতা'}
                  </label>
                  <input
                    type="text"
                    value={formData.totalWorkforce || ''}
                    onChange={(e) => handleInputChange('totalWorkforce', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Optional workforce & machine info' : 'কর্মী ও মেশিন সংখ্যা'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Additional Information (Optional)' : 'অতিরিক্ত তথ্য (ঐচ্ছিক)'}</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formData.additionalInfo || ''}
                    onChange={(e) => handleInputChange('additionalInfo', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Any extra factory or compliance notes to include in reports' : 'রিপোর্টে যুক্ত করার মতো অতিরিক্ত তথ্য'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70 resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Card 2: Plant Location & Contacts */}
            <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center space-x-2 pb-3 border-b border-slate-100">
                <MapPin className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {language === 'EN' ? 'Factory Address & Official Contacts' : 'কারখানার ঠিকানা ও যোগাযোগ'}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Factory Address' : 'কারখানার ঠিকানা'}
                  </label>
                  <textarea
                    rows={2}
                    value={formData.factoryAddress || ''}
                    onChange={(e) => handleInputChange('factoryAddress', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Street, industrial area, city, country' : 'সড়ক, শিল্প এলাকা, শহর, দেশ'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70 resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Contact Person' : 'যোগাযোগকারী ব্যক্তি'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.contactPerson || ''}
                    onChange={(e) => handleInputChange('contactPerson', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Primary contact name' : 'প্রধান যোগাযোগকারীর নাম'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Layers className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Department' : 'বিভাগ'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.department || ''}
                    onChange={(e) => handleInputChange('department', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'e.g. Quality Assurance / Compliance' : 'বিভাগের নাম'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Contact Number' : 'টেলিফোন / মোবাইল'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.contactPhone || ''}
                    onChange={(e) => handleInputChange('contactPhone', e.target.value)}
                    disabled={!canEdit}
                    placeholder="+880 1XXX-XXXXXX"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Contact Email' : 'ইমেইল'}</span>
                  </label>
                  <input
                    type="email"
                    value={formData.contactEmail || ''}
                    onChange={(e) => handleInputChange('contactEmail', e.target.value)}
                    disabled={!canEdit}
                    placeholder="contact@yourcompany.com"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Globe className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Official Website' : 'ওয়েবসাইট'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.website || ''}
                    onChange={(e) => handleInputChange('website', e.target.value)}
                    disabled={!canEdit}
                    placeholder="https://www.yourcompany.com"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'Head of Quality & Compliance' : 'মান ও কমপ্লায়েন্স প্রধান'}
                  </label>
                  <input
                    type="text"
                    value={formData.headOfQMS || ''}
                    onChange={(e) => handleInputChange('headOfQMS', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Name & designation' : 'নাম ও পদবি'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {language === 'EN' ? 'General Manager' : 'জেনারেল ম্যানেজার'}
                  </label>
                  <input
                    type="text"
                    value={formData.generalManager || ''}
                    onChange={(e) => handleInputChange('generalManager', e.target.value)}
                    disabled={!canEdit}
                    placeholder={language === 'EN' ? 'Name & designation' : 'নাম ও পদবি'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{language === 'EN' ? 'Active Certifications' : 'সক্রিয় সনদপত্র'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.isoCertifications || ''}
                    onChange={(e) => handleInputChange('isoCertifications', e.target.value)}
                    disabled={!canEdit}
                    placeholder="e.g. ISO 9001:2015, OEKO-TEX, WRAP"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-70"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT 1 COL: Factory Logo Management & Live Preview */}
          <div className="space-y-6">
            {/* Card 3: Logo Upload & Validation */}
            <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center space-x-2 pb-3 border-b border-slate-100">
                <ImageIcon className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {language === 'EN' ? 'Factory Logo (Optional)' : 'ফ্যাক্টরি লোগো (ঐচ্ছিক)'}
                </h2>
              </div>

              <div className="p-4 bg-slate-900 rounded-2xl border border-slate-800 flex flex-col items-center justify-center min-h-[140px] text-center relative group">
                {logoPreview ? (
                  <div className="flex flex-col items-center space-y-2">
                    <img
                      src={logoPreview}
                      alt="Factory Logo Preview"
                      className="max-h-20 max-w-full object-contain filter drop-shadow-md rounded"
                    />
                    {logoFileStats.sizeKb !== undefined && (
                      <span className="text-[10px] text-slate-400 font-mono">
                        {logoFileStats.sizeKb} KB {logoFileStats.dimensions ? `• ${logoFileStats.dimensions.width}x${logoFileStats.dimensions.height}px` : ''}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-slate-400 text-xs flex flex-col items-center space-y-1">
                    <ImageIcon className="w-8 h-8 text-slate-600" />
                    <span>{language === 'EN' ? 'No logo uploaded' : 'কোনো লোগো নেই'}</span>
                  </div>
                )}
              </div>

              {logoError && (
                <div className="p-2.5 bg-red-50 text-red-700 text-xs rounded-xl flex items-center space-x-1.5 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{logoError}</span>
                </div>
              )}

              {canEdit && (
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/svg+xml,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center space-x-2 transition-all min-h-[44px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{language === 'EN' ? 'Upload Factory Logo' : 'লোগো আপলোড করুন'}</span>
                  </button>

                  {logoPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="w-full py-2 px-3 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold rounded-xl flex items-center justify-center space-x-1.5 transition-all min-h-[40px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{language === 'EN' ? 'Remove Logo' : 'লোগো সরান'}</span>
                    </button>
                  )}

                  <p className="text-[11px] text-slate-500 leading-tight pt-1">
                    Supported: <strong>PNG, JPG, SVG, WebP</strong>. Maximum file size: <strong>5MB</strong>.
                  </p>
                </div>
              )}
            </div>

            {/* Card 4: Live Branding Preview */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>{language === 'EN' ? 'Report Header Preview' : 'রিপোর্ট হেডার প্রিভিউ'}</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Live</span>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-slate-800 space-y-2">
                <div className="flex items-start justify-between gap-2 border-b border-slate-300 pb-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-xs text-slate-900 truncate">
                      {formData.factoryName || (language === 'EN' ? 'Your Factory Name' : 'আপনার ফ্যাক্টরির নাম')}
                    </div>
                    {formData.companyName && (
                      <div className="text-[10px] text-slate-600 font-semibold truncate">
                        {formData.companyName}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500 truncate">
                      {formData.factoryAddress || (language === 'EN' ? 'Factory Address' : 'কারখানার ঠিকানা')}
                    </div>
                    <div className="text-[9px] text-slate-400 font-mono mt-0.5 truncate">
                      {formData.department ? `${formData.department} • ` : ''}{formData.isoCertifications?.split(',')[0] || 'ISO 9001:2015'}
                    </div>
                  </div>
                  {logoPreview && (
                    <img
                      src={logoPreview}
                      alt="Mini Logo"
                      className="h-7 max-w-[80px] object-contain shrink-0"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-[9px] text-slate-500 font-mono">
                  <span className="truncate">{formData.contactPhone || formData.contactEmail || 'Contact Info'}</span>
                  <span className="font-bold text-blue-600 shrink-0 ml-2">{APP_NAME}</span>
                </div>
              </div>
            </div>

            {/* Card 5: Data Separation Assurance */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2.5">
              <div className="flex items-center space-x-2 pb-2 border-b border-slate-100">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  {language === 'EN' ? 'Private Factory Data' : 'ব্যক্তিগত ফ্যাক্টরি ডাটা'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {language === 'EN'
                  ? 'Your factory profile, audits, Excel exports, and PDF reports are isolated to your account and never shared with other registered users.'
                  : 'আপনার ফ্যাক্টরি প্রোফাইল, অডিট ও রিপোর্ট শুধুমাত্র আপনার অ্যাকাউন্টের জন্য সংরক্ষিত এবং অন্য ব্যবহারকারীদের থেকে সম্পূর্ণ আলাদা।'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Save Bar */}
        {canEdit && (
          <div className="sticky bottom-16 sm:bottom-4 bg-white/95 backdrop-blur-md p-4 rounded-2xl border border-slate-200 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center space-x-2 text-xs text-slate-600">
              <Info className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                {language === 'EN'
                  ? 'Saving updates your dashboard, audits, Excel exports, and PDF reports immediately.'
                  : 'সংরক্ষণ করলে আপনার ড্যাশবোর্ড ও সকল রিপোর্টে তাৎক্ষণিকভাবে তথ্য আপডেট হবে।'}
              </span>
            </div>

            <div className="flex items-center space-x-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setFormData({ ...settings });
                  setLogoPreview(settings.factoryLogo || '');
                  setSaveStatus('idle');
                }}
                className="flex-1 sm:flex-none px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all min-h-[44px]"
              >
                {language === 'EN' ? 'Discard Changes' : 'বাতিল'}
              </button>

              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 sm:flex-none px-6 py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-95 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center space-x-2 transition-all min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>
                  {isSaving
                    ? language === 'EN'
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : language === 'EN'
                    ? 'Save Factory Profile'
                    : 'প্রোফাইল সংরক্ষণ করুন'}
                </span>
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
};


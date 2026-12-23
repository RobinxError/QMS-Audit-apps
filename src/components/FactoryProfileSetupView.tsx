import React, { useState, useRef } from 'react';
import {
  Building2,
  Briefcase,
  MapPin,
  Upload,
  Trash2,
  User,
  Mail,
  Phone,
  Layers,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LogOut,
  ShieldCheck,
  Image as ImageIcon,
  ArrowRight,
} from 'lucide-react';
import { FactorySettings } from '../types/audit';
import { APP_NAME, DEFAULT_FACTORY_SETTINGS } from '../data/defaultSettings';
import { saveUserFactoryProfile, validateAndProcessLogoFile } from '../services/authService';

interface FactoryProfileSetupViewProps {
  userId: string;
  userFullName: string;
  userEmail: string;
  userDepartment?: string;
  language: 'EN' | 'BN';
  onComplete: (savedProfile: FactorySettings) => void;
  onLogout: () => void;
}

export const FactoryProfileSetupView: React.FC<FactoryProfileSetupViewProps> = ({
  userId,
  userFullName,
  userEmail,
  userDepartment,
  language,
  onComplete,
  onLogout,
}) => {
  const [formData, setFormData] = useState<FactorySettings>({
    ...DEFAULT_FACTORY_SETTINGS,
    ownerUserId: userId,
    contactPerson: userFullName || '',
    contactEmail: userEmail || '',
    department: userDepartment || '',
    headOfQMS: userFullName || '',
  });
  const [logoPreview, setLogoPreview] = useState<string>('');
  const [logoMeta, setLogoMeta] = useState<{ sizeKb?: number; dimensions?: { width: number; height: number } }>({});
  const [logoError, setLogoError] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleChange = (field: keyof FactorySettings, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setErrorMessage('');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError('');
    const file = e.target.files?.[0];
    if (!file) return;

    const result = await validateAndProcessLogoFile(file);
    if (!result.valid || !result.dataUrl) {
      setLogoError(result.error || 'Failed to process image.');
      return;
    }

    setLogoPreview(result.dataUrl);
    setLogoMeta({ sizeKb: result.sizeKb, dimensions: result.dimensions });
    setFormData((prev) => ({ ...prev, factoryLogo: result.dataUrl! }));
  };

  const handleRemoveLogo = () => {
    setLogoPreview('');
    setLogoMeta({});
    setLogoError('');
    setFormData((prev) => ({ ...prev, factoryLogo: '' }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const factoryName = formData.factoryName.trim();
    if (!factoryName) {
      setErrorMessage(
        language === 'EN'
          ? 'Factory Name is required to continue.'
          : 'এগিয়ে যাওয়ার জন্য ফ্যাক্টরির নাম আবশ্যক।'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: FactorySettings = {
        ...formData,
        factoryName,
        companyName: formData.companyName?.trim() || '',
        factoryAddress: formData.factoryAddress.trim(),
        contactPerson: formData.contactPerson?.trim() || '',
        contactEmail: formData.contactEmail.trim(),
        contactPhone: formData.contactPhone.trim(),
        department: formData.department?.trim() || '',
        additionalInfo: formData.additionalInfo?.trim() || '',
        headOfQMS: formData.headOfQMS?.trim() || formData.contactPerson?.trim() || userFullName || '',
        factoryLogo: logoPreview,
        updatedAt: new Date().toISOString(),
      };

      const res = await saveUserFactoryProfile(payload);
      if (!res.success || !res.profile) {
        setErrorMessage(
          res.error ||
            (language === 'EN'
              ? 'Could not save your factory profile. Please try again.'
              : 'ফ্যাক্টরি প্রোফাইল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।')
        );
        return;
      }

      onComplete(res.profile);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unexpected error saving factory profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-slate-900 flex flex-col justify-between p-4 sm:p-6 font-sans">
      {/* Top Bar */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between py-2">
        <div className="flex items-center space-x-2.5 text-white">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight">{APP_NAME}</div>
            <div className="text-[11px] text-slate-400">
              {language === 'EN' ? 'Factory Profile Onboarding' : 'ফ্যাক্টরি প্রোফাইল সেটআপ'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-red-700 text-slate-200 hover:text-white text-xs font-bold border border-slate-700 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{language === 'EN' ? 'Sign Out' : 'লগআউট'}</span>
        </button>
      </div>

      {/* Setup Card */}
      <div className="max-w-4xl w-full mx-auto my-6">
        <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
          <div className="bg-slate-900 text-white px-6 sm:px-8 py-6 border-b border-slate-800">
            <div className="flex items-center space-x-2 text-blue-400 text-xs font-bold uppercase tracking-wider mb-1">
              <Building2 className="w-4 h-4" />
              <span>{language === 'EN' ? 'Step 1 of 1 — Personal Workspace Setup' : 'প্রথম ধাপ — নিজস্ব ওয়ার্কস্পেস সেটআপ'}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {language === 'EN' ? 'Set Up Your Factory Profile' : 'আপনার ফ্যাক্টরি প্রোফাইল তৈরি করুন'}
            </h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              {language === 'EN'
                ? 'Welcome! Your audits, dashboards, Excel exports, and PDF reports are strictly linked to your own factory profile and kept separate from all other accounts.'
                : 'স্বাগতম! আপনার অডিট, ড্যাশবোর্ড, এক্সেল ও পিডিএফ রিপোর্ট সম্পূর্ণরূপে আপনার নিজস্ব ফ্যাক্টরি প্রোফাইলের সাথে যুক্ত ও আলাদা থাকবে।'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 bg-red-50 border border-red-200 text-red-900 rounded-xl flex items-start space-x-2.5 text-xs sm:text-sm font-medium"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Left 2 Columns: Core Factory Fields */}
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Building2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>{language === 'EN' ? 'Factory Name' : 'ফ্যাক্টরির নাম'} *</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.factoryName}
                    onChange={(e) => handleChange('factoryName', e.target.value)}
                    placeholder={language === 'EN' ? 'Enter your factory name' : 'আপনার ফ্যাক্টরির নাম লিখুন'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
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
                    onChange={(e) => handleChange('companyName', e.target.value)}
                    placeholder={language === 'EN' ? 'Parent company or group name' : 'কোম্পানি বা গ্রুপের নাম'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Factory Address' : 'ফ্যাক্টরির ঠিকানা'}</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formData.factoryAddress}
                    onChange={(e) => handleChange('factoryAddress', e.target.value)}
                    placeholder={language === 'EN' ? 'Street, industrial area, city, country' : 'সড়ক, শিল্প এলাকা, শহর, দেশ'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none resize-none"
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
                    onChange={(e) => handleChange('contactPerson', e.target.value)}
                    placeholder={language === 'EN' ? 'Full name' : 'পূর্ণ নাম'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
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
                    onChange={(e) => handleChange('department', e.target.value)}
                    placeholder={language === 'EN' ? 'e.g. Quality Assurance / Compliance' : 'যেমন: কোয়ালিটি অ্যাসিউরেন্স'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Contact Email' : 'যোগাযোগের ইমেইল'}</span>
                  </label>
                  <input
                    type="email"
                    value={formData.contactEmail}
                    onChange={(e) => handleChange('contactEmail', e.target.value)}
                    placeholder="name@company.com"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{language === 'EN' ? 'Contact Number' : 'যোগাযোগের নম্বর'}</span>
                  </label>
                  <input
                    type="text"
                    value={formData.contactPhone}
                    onChange={(e) => handleChange('contactPhone', e.target.value)}
                    placeholder="+880 1XXX-XXXXXX"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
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
                    onChange={(e) => handleChange('additionalInfo', e.target.value)}
                    placeholder={language === 'EN' ? 'Registration number, certifications, plant unit notes, etc.' : 'নিবন্ধন নম্বর, সনদপত্র বা ইউনিট সংক্রান্ত তথ্য'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none resize-none"
                  />
                </div>
              </div>

              {/* Right Column: Optional Logo Upload */}
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-1.5">
                    <ImageIcon className="w-4 h-4 text-blue-600" />
                    <span>{language === 'EN' ? 'Factory Logo (Optional)' : 'ফ্যাক্টরি লোগো (ঐচ্ছিক)'}</span>
                  </div>

                  <div className="h-36 rounded-xl bg-slate-900 border border-slate-800 flex flex-col items-center justify-center p-3 text-center">
                    {logoPreview ? (
                      <div className="flex flex-col items-center space-y-2">
                        <img
                          src={logoPreview}
                          alt="Factory Logo Preview"
                          className="max-h-20 max-w-full object-contain rounded"
                        />
                        {logoMeta.sizeKb !== undefined && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            {logoMeta.sizeKb} KB
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-slate-400 text-xs flex flex-col items-center space-y-1.5">
                        <ImageIcon className="w-8 h-8 text-slate-600" />
                        <span>{language === 'EN' ? 'No logo uploaded' : 'কোনো লোগো নেই'}</span>
                      </div>
                    )}
                  </div>

                  {logoError && (
                    <div className="p-2 bg-red-50 border border-red-200 text-red-700 text-[11px] rounded-lg flex items-center space-x-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{logoError}</span>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/svg+xml,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />

                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center justify-center space-x-1.5 transition-colors min-h-[42px]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{language === 'EN' ? 'Upload Logo' : 'লোগো আপলোড'}</span>
                    </button>
                    {logoPreview && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="py-2.5 px-3 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl transition-colors min-h-[42px]"
                        title={language === 'EN' ? 'Remove logo' : 'লোগো সরান'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-snug">
                    {language === 'EN'
                      ? 'PNG, JPG, SVG, or WebP up to 5MB. Appears automatically on your dashboard, Excel exports, and PDF reports.'
                      : 'PNG, JPG, SVG বা WebP (সর্বোচ্চ 5MB)। এটি ড্যাশবোর্ড ও রিপোর্টে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'}
                  </p>
                </div>

                <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl text-[11px] text-blue-900 space-y-1">
                  <div className="font-bold flex items-center space-x-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>{language === 'EN' ? 'Editable Anytime' : 'যেকোনো সময় পরিবর্তনযোগ্য'}</span>
                  </div>
                  <p className="text-blue-800 leading-relaxed">
                    {language === 'EN'
                      ? 'You can update these details or add registration and certification numbers later from Factory Profile Settings.'
                      : 'আপনি পরবর্তীতে ফ্যাক্টরি প্রোফাইল সেটিংস থেকে যেকোনো সময় এই তথ্য আপডেট করতে পারবেন।'}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {language === 'EN' ? 'Signed in as ' : 'লগইনকৃত অ্যাকাউন্ট: '}
                <strong className="text-slate-800">{userFullName || userEmail}</strong>
              </span>

              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl shadow-md flex items-center justify-center space-x-2 min-h-[46px] transition-all"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{language === 'EN' ? 'Saving Profile...' : 'সংরক্ষণ হচ্ছে...'}</span>
                  </>
                ) : (
                  <>
                    <span>{language === 'EN' ? 'Save Profile & Open Dashboard' : 'সংরক্ষণ করে ড্যাশবোর্ডে যান'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="max-w-4xl w-full mx-auto py-3 text-center text-slate-400 text-[11px]">
        {APP_NAME} • Secure Multi-Factory Quality &amp; Compliance Platform
      </div>
    </div>
  );
};

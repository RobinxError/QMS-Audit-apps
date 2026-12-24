import React from 'react';
import { 
  X, 
  Mail, 
  Phone, 
  MessageSquare, 
  ShieldCheck, 
  Award, 
  Code2, 
  ExternalLink,
  Github,
  Linkedin,
  User,
  Heart
} from 'lucide-react';

interface AboutDeveloperModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutDeveloperModal: React.FC<AboutDeveloperModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div 
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300" 
        onClick={onClose} 
      />
      
      <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 border border-slate-200">
        {/* Header with Background Pattern */}
        <div className="relative h-32 bg-gradient-to-r from-blue-600 to-indigo-700 overflow-hidden">
          <div className="absolute inset-0 opacity-10">
            <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="dots" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1.5" fill="white" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#dots)" />
            </svg>
          </div>
          
          <button 
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Profile Section */}
        <div className="px-8 pb-8 pt-0 -mt-16 relative">
          <div className="flex flex-col items-center">
            {/* Profile Photo */}
            <div className="relative p-1 bg-white rounded-[2.5rem] shadow-xl mb-4 group">
              <div className="w-32 h-32 rounded-[2.2rem] bg-slate-100 overflow-hidden border-2 border-slate-50 flex items-center justify-center">
                {/* 
                  The user mentioned an uploaded photograph. 
                  Since we couldn't find a definitive filename, we use a descriptive path.
                  In many AI Studio builds, a file named 'profile.jpg' or 'developer.jpg' 
                  is added to the root or assets.
                */}
                <img 
                  src="/assets/aistudio/WhatsApp_Image_2026-10-11_at_4.28.53_PM_80f0805a.jpeg" 
                  alt="Robin Hossain"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    target.src = "https://api.dicebear.com/7.x/avataaars/svg?seed=Robin"; // Clean fallback if not found
                  }}
                />
              </div>
              <div className="absolute bottom-1 right-1 w-8 h-8 bg-emerald-500 rounded-full border-4 border-white flex items-center justify-center shadow-lg">
                <span className="w-2 h-2 bg-white rounded-full animate-pulse"></span>
              </div>
            </div>

            <div className="text-center mb-6">
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Robin Hossain</h2>
              <p className="text-blue-600 font-bold text-sm tracking-wide uppercase mt-1 flex items-center justify-center space-x-2">
                <ShieldCheck className="w-4 h-4" />
                <span>Full Stack Developer & QMS Architect</span>
              </p>
            </div>

            {/* App Info Card */}
            <div className="w-full bg-slate-50 rounded-2xl p-5 border border-slate-200 mb-6 shadow-sm">
              <div className="flex items-center space-x-3 mb-3">
                <div className="p-2 bg-blue-100 rounded-lg text-blue-600">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Total QMS Audit Management</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Enterprise Edition v2.5.0</p>
                </div>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                A professional audit management solution for buyer compliance, ISO 9001, quality assurance, photo evidence, CAPA tracking, and automated Excel reporting.
              </p>
            </div>

            {/* Contact Links */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
              <a 
                href="https://wa.me/8801706445894" 
                target="_blank" 
                rel="noopener noreferrer"
                className="flex items-center justify-center space-x-2 p-3 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 rounded-xl transition-all group"
              >
                <MessageSquare className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold text-slate-700">WhatsApp</span>
              </a>
              
              <a 
                href="mailto:robin.hossain.ok@gmail.com" 
                className="flex items-center justify-center space-x-2 p-3 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-xl transition-all group"
              >
                <Mail className="w-4 h-4 text-blue-600 group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold text-slate-700">Email</span>
              </a>

              <a 
                href="tel:+8801706445894" 
                className="flex items-center justify-center space-x-2 p-3 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-400 rounded-xl transition-all group"
              >
                <Phone className="w-4 h-4 text-slate-600 group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold text-slate-700">Call</span>
              </a>
            </div>
          </div>
        </div>

        {/* Footer Attribution */}
        <div className="bg-slate-900 px-8 py-5 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Code2 className="w-4 h-4 text-blue-400" />
            <span className="text-[11px] font-bold text-slate-300 uppercase tracking-widest">
              Developed by <span className="text-white">Robin Hossain</span>
            </span>
          </div>
          <div className="flex items-center space-x-1.5 text-[10px] font-bold text-slate-500">
            <span>Built with</span>
            <Heart className="w-3 h-3 text-red-500 fill-red-500" />
            <span>in Bangladesh</span>
          </div>
        </div>
      </div>
    </div>
  );
};

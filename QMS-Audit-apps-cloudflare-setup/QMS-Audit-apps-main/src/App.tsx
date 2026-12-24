import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { BottomNav } from './components/BottomNav';
import { DashboardView } from './components/DashboardView';
import { AuditExecutionView } from './components/AuditExecutionView';
import { ChecklistManagerView } from './components/ChecklistManagerView';
import { CAPAManagerView } from './components/CAPAManagerView';
import { ISOClauseMatrixView } from './components/ISOClauseMatrixView';
import { ExcelReportCenterView } from './components/ExcelReportCenterView';
import { FactorySettingsView } from './components/FactorySettingsView';
import { FactoryProfileSetupView } from './components/FactoryProfileSetupView';
import { AccessManagementModal } from './components/AccessManagementModal';
import { AuthGate } from './components/AuthGate';
import { ReportPrintModal } from './components/ReportPrintModal';
import { SectionsConfigModal } from './components/SectionsConfigModal';
import { PhotoViewerModal } from './components/PhotoViewerModal';
import { AboutDeveloperModal } from './components/AboutDeveloperModal';
import { SuperAdminDashboardView } from './components/SuperAdminDashboardView';
import { QmsJobsView } from './components/QmsJobsView';
import { canView, canCreate, canEdit, canExport, isUserSuperAdmin } from './services/permissions';
import { Search, ShieldCheck, Loader2, LogOut } from 'lucide-react';

import {
  AuditRecord,
  AuditSection,
  ChecklistItem,
  UserRole,
  PhotoAttachment,
  FactorySettings,
  AuthSession,
} from './types/audit';

import {
  loadSections,
  saveSections,
  loadChecklistItems,
  saveChecklistItems,
  createNewUserAudit,
  loadAuditsForUser,
  saveAuditsForUser,
  clearUserAuditsCache,
  loadUserRole,
  saveUserRole,
  loadLanguage,
  saveLanguage,
} from './services/storage';

import {
  fetchUserFactoryProfile,
  updateServerFactorySettings,
  fetchUserAudits,
  saveUserAudit,
  clearUserScopedProfileCache,
} from './services/authService';

import { APP_NAME, DEFAULT_FACTORY_SETTINGS } from './data/defaultSettings';
import { calculateAuditScores } from './services/scoringEngine';
import { exportAuditToExcel } from './services/excelExport';

interface AuthenticatedWorkspaceProps {
  session: AuthSession;
  onLogout: () => void;
  language: 'EN' | 'BN';
  setLanguage: (lang: 'EN' | 'BN') => void;
  initialTab?: string | null;
  clearInitialTab?: () => void;
}

const AuthenticatedWorkspace: React.FC<AuthenticatedWorkspaceProps> = ({
  session,
  onLogout,
  language,
  setLanguage,
  initialTab,
  clearInitialTab,
}) => {
  const userId = session.user.id;
  const isGuestShare = Boolean(session.isGuestShare);
  const isSuperAdmin = !isGuestShare && isUserSuperAdmin(session.user);
  const canMutateAudits = !isGuestShare && (canCreate(session, 'audits') || canEdit(session, 'audits'));
  const allowExportReports = canExport(session, 'reports');
  const allowFactorySettings = canView(session, 'factories');
  const allowManageUsers = isSuperAdmin || canView(session, 'users');

  // Per-user Factory Profile State
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [hasFactoryProfile, setHasFactoryProfile] = useState(false);
  const [factorySettings, setFactorySettings] = useState<FactorySettings>({
    ...DEFAULT_FACTORY_SETTINGS,
  });

  // Navigation & UI States
  const [currentTab, setCurrentTab] = useState<string>(() => {
    if (initialTab === 'super-admin' && !isSuperAdmin) return 'dashboard';
    return initialTab || 'dashboard';
  });
  const [userRole, setUserRole] = useState<UserRole>((session.user.role as UserRole) || loadUserRole());

  useEffect(() => {
    if (initialTab && clearInitialTab) {
      clearInitialTab();
    }
  }, [initialTab, clearInitialTab]);
  const [lastSavedText, setLastSavedText] = useState<string>('Synced');

  // Core Data States
  const [sections, setSections] = useState<AuditSection[]>(loadSections);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>(loadChecklistItems);
  const [audits, setAudits] = useState<AuditRecord[]>([]);
  const [activeAuditIndex, setActiveAuditIndex] = useState<number>(0);

  // Guard to avoid firing server audit sync on initial hydration
  const hydratedRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);

  // Modals & Navigation targets
  const [targetAuditSectionId, setTargetAuditSectionId] = useState<string | undefined>(undefined);
  const [targetCapaFindingId, setTargetCapaFindingId] = useState<string | undefined>(undefined);
  const [isSectionConfigOpen, setIsSectionConfigOpen] = useState<boolean>(false);
  const [isPrintReportOpen, setIsPrintReportOpen] = useState<boolean>(false);
  const [isAccessManagementOpen, setIsAccessManagementOpen] = useState<boolean>(false);
  const [isAboutDeveloperOpen, setIsAboutDeveloperOpen] = useState<boolean>(false);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState<boolean>(false);
  const [viewingPhoto, setViewingPhoto] = useState<PhotoAttachment | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<{
    id: string;
    type: 'finding' | 'checklist' | 'capa';
    title: string;
    subtitle: string;
    sectionId: string;
  }[]>([]);

  // Load strictly this authenticated user's factory profile and audits
  useEffect(() => {
    let cancelled = false;
    hydratedRef.current = false;

    async function hydrateUserWorkspace() {
      setLoadingWorkspace(true);
      try {
        const [profileRes, serverAudits] = await Promise.all([
          fetchUserFactoryProfile(),
          fetchUserAudits(),
        ]);
        if (cancelled) return;

        const profile = profileRes.exists && profileRes.profile ? profileRes.profile : null;
        setHasFactoryProfile(Boolean(profile));
        setFactorySettings(profile || { ...DEFAULT_FACTORY_SETTINGS, ownerUserId: userId });

        let resolvedAudits = serverAudits;
        if (resolvedAudits.length === 0) {
          const cached = loadAuditsForUser(userId);
          if (cached.length > 0) {
            resolvedAudits = cached;
          }
        }

        if (resolvedAudits.length === 0 && (profile || isGuestShare)) {
          const starter = createNewUserAudit(
            sections,
            checklistItems,
            userId,
            profile,
            session.user.fullName
          );
          resolvedAudits = [starter];
          if (canMutateAudits) {
            saveUserAudit(starter).catch(() => {});
          }
        }

        if (profile) {
          resolvedAudits = resolvedAudits.map((a) => ({
            ...a,
            factoryName: profile.factoryName,
            factoryLocation: profile.factoryAddress || a.factoryLocation,
          }));
        }

        setAudits(resolvedAudits);
        setActiveAuditIndex(0);
        if (resolvedAudits.length > 0) {
          saveAuditsForUser(userId, resolvedAudits);
        }
      } finally {
        if (!cancelled) {
          setLoadingWorkspace(false);
          window.setTimeout(() => {
            hydratedRef.current = true;
          }, 0);
        }
      }
    }

    hydrateUserWorkspace();
    return () => {
      cancelled = true;
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [userId]);

  const activeAudit = useMemo<AuditRecord>(() => {
    return (
      audits[activeAuditIndex] ||
      audits[0] ||
      createNewUserAudit(sections, checklistItems, userId, factorySettings, session.user.fullName)
    );
  }, [audits, activeAuditIndex, sections, checklistItems, userId, factorySettings, session.user.fullName]);

  const setActiveAudit = (updater: React.SetStateAction<AuditRecord>) => {
    setAudits((prevAudits) => {
      const base =
        prevAudits[activeAuditIndex] ||
        prevAudits[0] ||
        createNewUserAudit(sections, checklistItems, userId, factorySettings, session.user.fullName);
      const next = typeof updater === 'function' ? updater(base) : updater;
      const stamped: AuditRecord = {
        ...next,
        ownerUserId: userId,
        factoryName: factorySettings.factoryName || next.factoryName,
        factoryLocation: factorySettings.factoryAddress || next.factoryLocation,
      };
      if (prevAudits.length === 0) return [stamped];
      const copy = [...prevAudits];
      copy[activeAuditIndex] = stamped;
      return copy;
    });
  };

  // Dynamic Score Calculation
  const scoreSummary = useMemo(() => {
    return calculateAuditScores(sections, checklistItems, activeAudit.findings);
  }, [sections, checklistItems, activeAudit.findings]);

  // Sync calculated scores back into active audit
  useEffect(() => {
    if (!hydratedRef.current || audits.length === 0) return;
    if (
      activeAudit.overallScore !== scoreSummary.overallScore ||
      activeAudit.overallStatus !== scoreSummary.overallStatus ||
      activeAudit.criticalFindingsCount !== scoreSummary.criticalCount
    ) {
      setActiveAudit((prev) => ({
        ...prev,
        overallScore: scoreSummary.overallScore,
        overallStatus: scoreSummary.overallStatus,
        criticalFindingsCount: scoreSummary.criticalCount,
        sectionScores: scoreSummary.sectionScores,
        updatedAt: new Date().toISOString(),
      }));
    }
  }, [scoreSummary, audits.length]);

  // Persist sections & checklist items
  useEffect(() => {
    saveSections(sections);
  }, [sections]);

  useEffect(() => {
    saveChecklistItems(checklistItems);
  }, [checklistItems]);

  // Persist user-scoped audits to local cache and debounced server sync
  useEffect(() => {
    if (!hydratedRef.current || audits.length === 0) return;
    saveAuditsForUser(userId, audits);
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      timeStyle: 'short',
    }).format(new Date());
    setLastSavedText(`Saved ${timeStr}`);

    if (!canMutateAudits) return;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      const current = audits[activeAuditIndex] || audits[0];
      if (current) {
        saveUserAudit(current).catch(() => {});
      }
    }, 600);
  }, [audits, userId, activeAuditIndex, canMutateAudits]);

  useEffect(() => {
    saveUserRole(userRole);
  }, [userRole]);

  const handleConfirmLogout = () => {
    setIsLogoutConfirmOpen(false);
    clearUserScopedProfileCache(userId);
    clearUserAuditsCache(userId);
    onLogout();
    window.scrollTo(0, 0);
  };

  const handleRequestLogout = () => {
    setIsLogoutConfirmOpen(true);
  };

  const handleFactorySetupComplete = async (savedProfile: FactorySettings) => {
    setFactorySettings(savedProfile);
    setHasFactoryProfile(true);
    let currentAudits = audits;
    if (currentAudits.length === 0) {
      const firstAudit = createNewUserAudit(
        sections,
        checklistItems,
        userId,
        savedProfile,
        session.user.fullName
      );
      currentAudits = [firstAudit];
      if (canMutateAudits) {
        const res = await saveUserAudit(firstAudit);
        if (res.success && res.audit) {
          currentAudits = [res.audit];
        }
      }
    } else {
      currentAudits = currentAudits.map((a) => ({
        ...a,
        factoryName: savedProfile.factoryName,
        factoryLocation: savedProfile.factoryAddress || a.factoryLocation,
      }));
    }
    setAudits(currentAudits);
    saveAuditsForUser(userId, currentAudits);
    setCurrentTab('dashboard');
    window.scrollTo(0, 0);
  };

  const handleSaveFactorySettings = async (
    newSettings: FactorySettings
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await updateServerFactorySettings(newSettings);
    if (res.success && res.settings) {
      const updated = res.settings;
      setFactorySettings(updated);
      setHasFactoryProfile(true);
      setAudits((prev) =>
        prev.map((a) => ({
          ...a,
          factoryName: updated.factoryName,
          factoryLocation: updated.factoryAddress || a.factoryLocation,
          updatedAt: new Date().toISOString(),
        }))
      );
      return { success: true };
    }
    return { success: false, error: res.error };
  };

  const handleTabChange = (tab: string) => {
    if (tab === 'about-developer') {
      setIsAboutDeveloperOpen(true);
    } else {
      setCurrentTab(tab);
    }
  };

  const handleNavigateToAudit = (sectionId?: string) => {
    if (sectionId) setTargetAuditSectionId(sectionId);
    setCurrentTab('audit');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateToCAPA = (findingId?: string) => {
    if (findingId) setTargetCapaFindingId(findingId);
    setCurrentTab('capa');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExportExcel = async () => {
    try {
      await exportAuditToExcel(activeAudit, sections, checklistItems, scoreSummary, factorySettings);
    } catch (err) {
      console.error('Excel export failed:', err);
    }
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (!query.trim() || query.length < 2) {
      setSearchResults([]);
      return;
    }

    const q = query.toLowerCase();
    const results: any[] = [];

    checklistItems.forEach((item) => {
      if (
        item.question.toLowerCase().includes(q) ||
        (item.questionBn && item.questionBn.toLowerCase().includes(q)) ||
        item.id.toLowerCase().includes(q) ||
        (item.buyerClause && item.buyerClause.toLowerCase().includes(q))
      ) {
        results.push({
          id: item.id,
          type: 'checklist',
          title: item.question,
          subtitle: `In ${item.sectionName} • ${item.buyer}`,
          sectionId: item.sectionId,
        });
      }
    });

    Object.entries(activeAudit.findings).forEach(([itemId, finding]) => {
      const item = checklistItems.find((i) => i.id === itemId);
      const isMatch =
        finding.findingDescription?.toLowerCase().includes(q) ||
        finding.correctiveAction?.toLowerCase().includes(q) ||
        finding.rootCause?.toLowerCase().includes(q) ||
        itemId.toLowerCase().includes(q);

      if (isMatch) {
        results.push({
          id: itemId,
          type: finding.capaStatus === 'Verified & Closed' ? 'finding' : 'capa',
          title: item?.question || `Finding ${itemId}`,
          subtitle: finding.findingDescription || 'No description provided',
          sectionId: item?.sectionId || '',
        });
      }
    });

    setSearchResults(results.slice(0, 10));
  };

  const handleSearchResultClick = (result: any) => {
    setSearchQuery('');
    setSearchResults([]);
    if (result.type === 'capa') {
      handleNavigateToCAPA(result.id);
    } else {
      handleNavigateToAudit(result.sectionId);
    }
  };

  const handleOpenPhotoViewer = (photo: PhotoAttachment) => {
    setViewingPhoto(photo);
  };

  const openCapaCount = Object.values(activeAudit.findings).filter(
    (f) =>
      (f.result === 'Non-Compliant' || f.result === 'Partially Compliant') &&
      f.capaStatus !== 'Verified & Closed'
  ).length;

  const effectiveRole = (session.user.role as UserRole) || userRole;

  if (loadingWorkspace) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center">
          <ShieldCheck className="w-7 h-7 text-blue-400" />
        </div>
        <div className="text-center space-y-1">
          <h1 className="text-lg font-extrabold tracking-tight">{APP_NAME}</h1>
          <p className="text-xs text-slate-400 flex items-center justify-center space-x-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
            <span>{language === 'EN' ? 'Loading your factory workspace...' : 'আপনার ফ্যাক্টরি ওয়ার্কস্পেস লোড হচ্ছে...'}</span>
          </p>
        </div>
      </div>
    );
  }

  // Redirect new users without a saved factory profile to Factory Profile Setup
  if (!hasFactoryProfile && !isGuestShare) {
    return (
      <FactoryProfileSetupView
        userId={userId}
        userFullName={session.user.fullName}
        userEmail={session.user.email}
        userDepartment={session.user.department}
        language={language}
        onComplete={handleFactorySetupComplete}
        onLogout={handleConfirmLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex font-sans antialiased overflow-x-hidden">
      {/* Desktop Enterprise Sidebar */}
      <Sidebar
        currentTab={currentTab}
        setCurrentTab={handleTabChange}
        audit={activeAudit}
        scoreSummary={scoreSummary}
        userRole={effectiveRole}
        setUserRole={setUserRole}
        language={language}
        setLanguage={setLanguage}
        onOpenSectionConfig={() => setIsSectionConfigOpen(true)}
        onOpenPrintReport={() => setIsPrintReportOpen(true)}
        openCapaCount={openCapaCount}
        lastSavedText={lastSavedText}
        factorySettings={factorySettings}
        onOpenAccessManagement={() => setIsAccessManagementOpen(true)}
        onLogout={handleRequestLogout}
        currentUserName={session.user.fullName}
        isSuperAdmin={isSuperAdmin}
        session={session}
      />

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top Header Bar */}
        <Navbar
          currentTab={currentTab}
          setCurrentTab={handleTabChange}
          userRole={effectiveRole}
          setUserRole={setUserRole}
          language={language}
          setLanguage={setLanguage}
          onOpenSectionConfig={() => setIsSectionConfigOpen(true)}
          onOpenPrintReport={() => setIsPrintReportOpen(true)}
          onExportExcel={handleExportExcel}
          criticalCount={scoreSummary.criticalCount}
          openCapaCount={openCapaCount}
          lastSavedText={lastSavedText}
          activeAuditId={activeAudit.id}
          buyerName={activeAudit.buyerName}
          factorySettings={factorySettings}
          onOpenAccessManagement={() => setIsAccessManagementOpen(true)}
          onLogout={handleRequestLogout}
          onSearch={handleSearch}
          isSuperAdmin={isSuperAdmin}
          canExportReports={allowExportReports}
          canManageFactories={allowFactorySettings}
          canManageUsers={allowManageUsers}
        />

        {/* Global Search Results Overlay */}
        {searchQuery.length >= 2 && (
          <div className="fixed inset-0 z-50 flex flex-col pt-24 px-4 sm:px-6 lg:px-8 pointer-events-none">
            <div
              className="fixed inset-0 bg-slate-900/20 backdrop-blur-xs pointer-events-auto"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
              }}
            />
            <div className="relative w-full max-w-2xl mx-auto bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[70vh] flex flex-col pointer-events-auto animate-in slide-in-from-top-4 duration-200">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center">
                  <span
                    className={`w-2 h-2 rounded-full mr-2 ${
                      searchResults.length > 0 ? 'bg-blue-500' : 'bg-slate-300'
                    }`}
                  ></span>
                  {searchResults.length > 0 ? `Found ${searchResults.length} Matches` : 'No matches found'}
                </span>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 uppercase"
                >
                  Close
                </button>
              </div>
              <div className="overflow-y-auto">
                {searchResults.length > 0 ? (
                  searchResults.map((result, idx) => (
                    <button
                      key={`${result.id}-${idx}`}
                      onClick={() => handleSearchResultClick(result)}
                      className="w-full text-left px-4 py-3 hover:bg-blue-50 border-b border-slate-100 last:border-0 transition-colors group"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.5 rounded uppercase ${
                            result.type === 'capa'
                              ? 'bg-amber-100 text-amber-700'
                              : result.type === 'finding'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {result.type}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 group-hover:text-blue-500">
                          ID: {result.id}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 group-hover:text-blue-700 line-clamp-1">
                        {result.title}
                      </div>
                      <div className="text-xs text-slate-500 line-clamp-1 mt-0.5">{result.subtitle}</div>
                    </button>
                  ))
                ) : (
                  <div className="px-6 py-12 text-center">
                    <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3">
                      <Search className="w-6 h-6 text-slate-400" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">No results for &quot;{searchQuery}&quot;</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Try searching for finding keywords, item IDs, or clause numbers.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Content Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-10">
          {currentTab === 'dashboard' && (
            <DashboardView
              audit={activeAudit}
              sections={sections}
              checklistItems={checklistItems}
              scoreSummary={scoreSummary}
              language={language}
              onNavigateToAudit={handleNavigateToAudit}
              onNavigateToCAPA={handleNavigateToCAPA}
              onNavigateToExcelReport={() => setCurrentTab('excel-report')}
              factorySettings={factorySettings}
            />
          )}

          {currentTab === 'audit' && (
            <AuditExecutionView
              audit={activeAudit}
              setAudit={setActiveAudit}
              sections={sections}
              checklistItems={checklistItems}
              scoreSummary={scoreSummary}
              language={language}
              userRole={effectiveRole}
              selectedSectionId={targetAuditSectionId}
              onOpenPhotoViewer={handleOpenPhotoViewer}
            />
          )}

          {currentTab === 'checklists' && (
            <ChecklistManagerView
              sections={sections}
              checklistItems={checklistItems}
              setChecklistItems={setChecklistItems}
              userRole={effectiveRole}
              language={language}
            />
          )}

          {currentTab === 'capa' && (
            <CAPAManagerView
              audit={activeAudit}
              setAudit={setActiveAudit}
              sections={sections}
              checklistItems={checklistItems}
              userRole={effectiveRole}
              language={language}
              initialFindingId={targetCapaFindingId}
              onOpenPhotoViewer={handleOpenPhotoViewer}
            />
          )}

          {currentTab === 'iso' && (
            <ISOClauseMatrixView
              audit={activeAudit}
              checklistItems={checklistItems}
              language={language}
            />
          )}

          {currentTab === 'excel-report' && (
            <ExcelReportCenterView
              audit={activeAudit}
              setAudit={setActiveAudit}
              sections={sections}
              checklistItems={checklistItems}
              scoreSummary={scoreSummary}
              userRole={effectiveRole}
              language={language}
              onOpenPrintReport={() => setIsPrintReportOpen(true)}
              factorySettings={factorySettings}
            />
          )}

          {currentTab === 'settings' && allowFactorySettings && (
            <FactorySettingsView
              settings={factorySettings}
              onSaveSettings={handleSaveFactorySettings}
              userRole={effectiveRole}
              language={language}
              readOnly={isGuestShare || !canEdit(session, 'factories')}
            />
          )}

          {currentTab === 'super-admin' && (
            <SuperAdminDashboardView session={session} language={language} />
          )}

          {currentTab === 'jobs' && (
            <QmsJobsView canManageJobs={isSuperAdmin} language={language} />
          )}
        </main>

        {/* Desktop Footer */}
        <footer className="bg-white border-t border-slate-200/80 py-4 px-6 text-xs text-slate-500 hidden lg:block">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <strong className="text-slate-800">{APP_NAME}</strong>
              {factorySettings.factoryName && (
                <>
                  <span>•</span>
                  <span className="font-semibold text-slate-700">{factorySettings.factoryName}</span>
                </>
              )}
            </div>
            <div className="flex items-center space-x-4 text-slate-400 font-mono text-[11px]">
              {factorySettings.registrationNumber && (
                <>
                  <span>{factorySettings.registrationNumber}</span>
                  <span>•</span>
                </>
              )}
              <span>{factorySettings.isoCertifications?.split(',')[0]?.trim() || 'ISO 9001:2015'}</span>
            </div>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav
        currentTab={currentTab}
        setCurrentTab={handleTabChange}
        openCapaCount={openCapaCount}
        criticalCount={scoreSummary.criticalCount}
        language={language}
        setLanguage={setLanguage}
        userRole={effectiveRole}
        setUserRole={setUserRole}
        onOpenSectionConfig={() => setIsSectionConfigOpen(true)}
        onOpenPrintReport={() => setIsPrintReportOpen(true)}
        onExportExcel={handleExportExcel}
        lastSavedText={lastSavedText}
        onOpenAccessManagement={() => setIsAccessManagementOpen(true)}
        onLogout={handleRequestLogout}
        isSuperAdmin={isSuperAdmin}
      />

      {/* In-app Logout Confirmation Dialog */}
      {isLogoutConfirmOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {language === 'EN' ? 'Confirm Logout' : 'লগআউট নিশ্চিত করুন'}
                </h3>
                <p className="text-xs text-slate-500">{APP_NAME}</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {language === 'EN'
                ? 'Are you sure you want to log out? Your saved factory profile and audit records remain securely stored in your account.'
                : 'আপনি কি নিশ্চিতভাবে লগআউট করতে চান? আপনার সংরক্ষিত ফ্যাক্টরি প্রোফাইল ও অডিট তথ্য সুরক্ষিত থাকবে।'}
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setIsLogoutConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold min-h-[40px]"
              >
                {language === 'EN' ? 'Cancel' : 'বাতিল'}
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold min-h-[40px]"
              >
                {language === 'EN' ? 'Log Out' : 'লগআউট করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      <AboutDeveloperModal
        isOpen={isAboutDeveloperOpen}
        onClose={() => setIsAboutDeveloperOpen(false)}
      />

      <ReportPrintModal
        isOpen={isPrintReportOpen}
        onClose={() => setIsPrintReportOpen(false)}
        audit={activeAudit}
        sections={sections}
        checklistItems={checklistItems}
        scoreSummary={scoreSummary}
        onExportExcel={handleExportExcel}
        factorySettings={factorySettings}
      />

      <AccessManagementModal
        isOpen={isAccessManagementOpen}
        onClose={() => setIsAccessManagementOpen(false)}
        currentUserRole={effectiveRole}
        language={language}
        factoryName={factorySettings.factoryName || APP_NAME}
      />

      <SectionsConfigModal
        isOpen={isSectionConfigOpen}
        onClose={() => setIsSectionConfigOpen(false)}
        sections={sections}
        setSections={setSections}
        userRole={effectiveRole}
      />

      <PhotoViewerModal photo={viewingPhoto} onClose={() => setViewingPhoto(null)} />
    </div>
  );
};

export default function App() {
  const [language, setLanguage] = useState<'EN' | 'BN'>(loadLanguage);

  useEffect(() => {
    saveLanguage(language);
  }, [language]);

  return (
    <AuthGate
      factorySettings={DEFAULT_FACTORY_SETTINGS}
      language={language}
      onChangeLanguage={setLanguage}
    >
      {({ session, onLogout, initialTab, clearInitialTab }) => (
        <AuthenticatedWorkspace
          key={session.user.id}
          session={session}
          onLogout={onLogout}
          language={language}
          setLanguage={setLanguage}
          initialTab={initialTab}
          clearInitialTab={clearInitialTab}
        />
      )}
    </AuthGate>
  );
}

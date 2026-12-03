import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SplashScreen } from './components/SplashScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FinanceProvider } from './context/FinanceContext';
import { ThemeProvider } from './context/ThemeContext';
import { AccountRestrictedPage } from './pages/AccountRestrictedPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { PricingPage } from './pages/PricingPage';

const AccountingPage = lazy(() =>
  import('./pages/AccountingPage').then((m) => ({ default: m.AccountingPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const AnalyzerPage = lazy(() =>
  import('./pages/AnalyzerPage').then((m) => ({ default: m.AnalyzerPage })),
);
const AssistantPage = lazy(() =>
  import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })),
);
const DocumentsPage = lazy(() =>
  import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })),
);
const FoldersPage = lazy(() =>
  import('./pages/FoldersPage').then((m) => ({ default: m.FoldersPage })),
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const PdfToolsPage = lazy(() =>
  import('./pages/PdfToolsPage').then((m) => ({ default: m.PdfToolsPage })),
);
const PhaseTwoPage = lazy(() =>
  import('./pages/PhaseTwoPage').then((m) => ({ default: m.PhaseTwoPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const TransactionsPage = lazy(() =>
  import('./pages/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
);

function AppRouter() {
  const {
    firebaseUser,
    isGuest,
    isAdmin,
    loading,
    authReady,
    platformConfig,
    accountRestriction,
  } = useAuth();
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [selectedDocId, setSelectedDocId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextPath: string, docId?: string) => {
    setSelectedDocId(docId);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const isSignedIn = Boolean(
    isGuest || firebaseUser?.isAnonymous || firebaseUser?.emailVerified,
  );

  // Global Maintenance Mode gate: blocks normal users and guests, preserves admin login & admin bypass
  if (platformConfig.maintenanceMode) {
    if (!authReady) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
          <div className="text-sm font-medium text-[#64748B] dark:text-slate-400">
            Checking platform availability...
          </div>
        </div>
      );
    }
    if (!isAdmin) {
      if (path === '/login') {
        return <AuthPage mode="login" onNavigate={navigate} />;
      }
      return <MaintenancePage onNavigate={navigate} />;
    }
  }

  // Public routes
  if (path === '/' || path === '') {
    return <LandingPage onNavigate={navigate} />;
  }
  if (path === '/pricing') {
    return <PricingPage onNavigate={navigate} />;
  }
  if (path === '/login') {
    if ((isGuest || authReady) && isSignedIn) {
      if (accountRestriction.blocked && !isAdmin) {
        return <AccountRestrictedPage onNavigate={navigate} />;
      }
      return (
        <WorkspaceShell currentPath="/app" onNavigate={navigate}>
          <DashboardPage onNavigate={navigate} />
        </WorkspaceShell>
      );
    }
    return <AuthPage mode="login" onNavigate={navigate} />;
  }
  if (path === '/signup') {
    if ((isGuest || authReady) && isSignedIn) {
      if (accountRestriction.blocked && !isAdmin) {
        return <AccountRestrictedPage onNavigate={navigate} />;
      }
      return (
        <WorkspaceShell currentPath="/app" onNavigate={navigate}>
          <DashboardPage onNavigate={navigate} />
        </WorkspaceShell>
      );
    }
    return <AuthPage mode="signup" onNavigate={navigate} />;
  }

  // Protected workspace routes (/app/*)
  if (!isGuest && (loading || !authReady)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="text-sm font-medium text-[#64748B] dark:text-slate-400">
          Loading DOXORA workspace...
        </div>
      </div>
    );
  }

  if (!isSignedIn) {
    return <AuthPage mode="login" onNavigate={navigate} />;
  }

  // Block restricted / deactivated / blocked accounts from workspace access
  if (accountRestriction.blocked && !isAdmin) {
    return <AccountRestrictedPage onNavigate={navigate} />;
  }

  const renderWorkspacePage = () => {
    switch (path) {
      case '/app':
        return <DashboardPage onNavigate={navigate} />;
      case '/app/transactions':
        return <TransactionsPage onNavigate={navigate} />;
      case '/app/accounting':
        return <AccountingPage onNavigate={navigate} />;
      case '/app/documents':
        return <DocumentsPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/assistant':
        return <AssistantPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/analyzer':
        return <AnalyzerPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/phase-2':
        return <PhaseTwoPage onNavigate={navigate} />;
      case '/app/creator':
        return <PhaseTwoPage onNavigate={navigate} highlightedFeature="AI Document Creator" />;
      case '/app/extractor':
        return <PhaseTwoPage onNavigate={navigate} highlightedFeature="Smart Data Extractor" />;
      case '/app/pdf-tools':
        return <PdfToolsPage />;
      case '/app/compare':
        return <PhaseTwoPage onNavigate={navigate} highlightedFeature="Document Comparison" />;
      case '/app/translate':
        return <PhaseTwoPage onNavigate={navigate} highlightedFeature="AI Document Translator" />;
      case '/app/quiz':
        return <PhaseTwoPage onNavigate={navigate} highlightedFeature="AI Quiz Generator" />;
      case '/app/history':
        return <HistoryPage />;
      case '/app/folders':
        return <FoldersPage onNavigate={navigate} />;
      case '/app/plans':
        return <PricingPage embedded onNavigate={navigate} />;
      case '/app/settings':
        return <SettingsPage onNavigate={navigate} />;
      case '/app/admin':
        if (!isAdmin) {
          return (
            <div className="max-w-lg mx-auto my-12 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
              <ShieldAlert className="w-10 h-10 text-red-600 dark:text-red-400 mx-auto" />
              <h1 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                Administrator Access Required
              </h1>
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                This route is restricted to verified platform administrators.
              </p>
              <button
                type="button"
                onClick={() => navigate('/app')}
                className="px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          );
        }
        return <AdminDashboardPage onNavigate={navigate} />;
      default:
        return <DashboardPage onNavigate={navigate} />;
    }
  };

  return (
    <WorkspaceShell currentPath={path} onNavigate={navigate}>
      <Suspense
        fallback={
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-[#64748B] dark:text-slate-400">
            Loading workspace module...
          </div>
        }
      >
        {renderWorkspacePage()}
      </Suspense>
    </WorkspaceShell>
  );
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false);
  const handleSplashComplete = useCallback(() => setSplashDone(true), []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <FinanceProvider>
            {!splashDone && <SplashScreen onComplete={handleSplashComplete} />}
            <AppRouter />
            <OfflineIndicator />
          </FinanceProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

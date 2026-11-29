import React, { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PhaseTwoPanel } from './components/PhaseTwoPanel';
import { SplashScreen } from './components/SplashScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AnalyzerPage } from './pages/AnalyzerPage';
import { AssistantPage } from './pages/AssistantPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { FoldersPage } from './pages/FoldersPage';
import { HistoryPage } from './pages/HistoryPage';
import { LandingPage } from './pages/LandingPage';
import { PdfToolsPage } from './pages/PdfToolsPage';
import { PricingPage } from './pages/PricingPage';
import { SettingsPage } from './pages/SettingsPage';

function AppRouter() {
  const { firebaseUser, isGuest, loading, authReady } = useAuth();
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

  // Public routes
  if (path === '/' || path === '') {
    return <LandingPage onNavigate={navigate} />;
  }
  if (path === '/pricing') {
    return <PricingPage onNavigate={navigate} />;
  }
  if (path === '/login') {
    if (authReady && (isGuest || firebaseUser?.emailVerified)) {
      return (
        <WorkspaceShell currentPath="/app" onNavigate={navigate}>
          <DashboardPage onNavigate={navigate} />
        </WorkspaceShell>
      );
    }
    return <AuthPage mode="login" onNavigate={navigate} />;
  }
  if (path === '/signup') {
    if (authReady && (isGuest || firebaseUser?.emailVerified)) {
      return (
        <WorkspaceShell currentPath="/app" onNavigate={navigate}>
          <DashboardPage onNavigate={navigate} />
        </WorkspaceShell>
      );
    }
    return <AuthPage mode="signup" onNavigate={navigate} />;
  }

  // Protected workspace routes (/app/*)
  if (loading || !authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="text-sm font-medium text-[#64748B] dark:text-slate-400">
          Loading DOXORA workspace...
        </div>
      </div>
    );
  }

  if (!isGuest && (!firebaseUser || !firebaseUser.emailVerified)) {
    return <AuthPage mode="login" onNavigate={navigate} />;
  }

  const renderWorkspacePage = () => {
    switch (path) {
      case '/app':
        return <DashboardPage onNavigate={navigate} />;
      case '/app/documents':
        return <DocumentsPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/assistant':
        return <AssistantPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/analyzer':
        return <AnalyzerPage initialDocId={selectedDocId} onNavigate={navigate} />;
      case '/app/creator':
        return (
          <PhaseTwoPanel
            title="AI Document Creator"
            description="Generate editable business reports, letters, proposals, meeting summaries, study notes, and invoices exported to DOCX."
            onNavigate={navigate}
          />
        );
      case '/app/extractor':
        return (
          <PhaseTwoPanel
            title="Smart Data Extractor"
            description="Extract structured entities, invoice fields, dates, totals, and line items into editable CSV/JSON tables."
            onNavigate={navigate}
          />
        );
      case '/app/pdf-tools':
        return <PdfToolsPage />;
      case '/app/compare':
        return (
          <PhaseTwoPanel
            title="Document Comparison"
            description="Compare two document versions side by side and inspect additions, removals, and changed sections."
            onNavigate={navigate}
          />
        );
      case '/app/translate':
        return (
          <PhaseTwoPanel
            title="Document Translator"
            description="Translate extracted document content across global languages including English and Hindi while keeping originals untouched."
            onNavigate={navigate}
          />
        );
      case '/app/quiz':
        return (
          <PhaseTwoPanel
            title="AI Quiz Generator"
            description="Turn study material into interactive multiple-choice questions, short-answer prompts, and revision notes."
            onNavigate={navigate}
          />
        );
      case '/app/history':
        return <HistoryPage />;
      case '/app/folders':
        return <FoldersPage onNavigate={navigate} />;
      case '/app/plans':
        return <PricingPage embedded onNavigate={navigate} />;
      case '/app/settings':
        return <SettingsPage onNavigate={navigate} />;
      default:
        return <DashboardPage onNavigate={navigate} />;
    }
  };

  return (
    <WorkspaceShell currentPath={path} onNavigate={navigate}>
      {renderWorkspacePage()}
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
          {!splashDone && <SplashScreen onComplete={handleSplashComplete} />}
          <AppRouter />
          <OfflineIndicator />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

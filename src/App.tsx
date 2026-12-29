import React, { useCallback, useEffect, useState } from 'react';
import {
  Home,
  Camera,
  PenTool,
  Library,
  FolderOpen,
  Ruler,
  Download,
  Crown,
  Menu,
  X,
  LogIn,
  LogOut,
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { ScanStudio } from './components/ScanStudio';
import { PatternEditor } from './components/PatternEditor';
import { LibraryView } from './components/LibraryView';
import { LingerieCatalogView } from './components/LingerieCatalogView';
import { MeasurementsView } from './components/MeasurementsView';
import { ExportStudio } from './components/ExportStudio';
import { PlansView } from './components/PlansView';
import {
  AppView,
  PatternCategory,
  PatternPiece,
  PatternProjectRecord,
  PatternVersionRecord,
  SizeCode,
} from './types/pattern';
import { LINGERIE_TEMPLATES, LingerieTemplateDef } from './lib/lingerieTemplates';
import {
  deleteProjectFromCloud,
  listUserProjects,
  renameProjectInCloud,
  saveProjectToCloud,
} from './lib/storage';
import { uid } from './lib/vectorEngine';

function StudioApp() {
  const { user, authReady, plan, signingIn, authError, signInWithGoogle, logout, changePlan } =
    useAuth();

  const [view, setView] = useState<AppView>('home');
  const [scanMode, setScanMode] = useState<'upload' | 'camera'>('upload');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Active workspace project state
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [projectName, setProjectName] = useState<string>('Calcinha Tradicional — Base M');
  const [projectCategory, setProjectCategory] = useState<PatternCategory>('calcinha_tradicional');
  const [projectVersion, setProjectVersion] = useState<number>(1);
  const [pieces, setPieces] = useState<PatternPiece[]>(() => LINGERIE_TEMPLATES[0].buildPieces());
  const [gradingSizes, setGradingSizes] = useState<SizeCode[]>(['PP', 'P', 'M', 'G', 'GG']);
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(null);

  // Undo / Redo stack
  const [history, setHistory] = useState<PatternPiece[][]>([]);
  const [future, setFuture] = useState<PatternPiece[][]>([]);

  // Cloud library
  const [projects, setProjects] = useState<PatternProjectRecord[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    if (!user) {
      setProjects([]);
      return;
    }
    setProjectsLoading(true);
    try {
      const list = await listUserProjects();
      setProjects(list);
    } finally {
      setProjectsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady) loadProjects();
  }, [authReady, loadProjects]);

  const handlePiecesChange = useCallback(
    (next: PatternPiece[], pushHistory = true) => {
      if (pushHistory) {
        setHistory((h) => [...h.slice(-29), pieces]);
        setFuture([]);
      }
      setPieces(next);
      setSaveStatus(null);
    },
    [pieces]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setFuture((f) => [pieces, ...f.slice(0, 29)]);
      setPieces(prev);
      return h.slice(0, -1);
    });
  }, [pieces]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-29), pieces]);
      setPieces(next);
      return f.slice(1);
    });
  }, [pieces]);

  const startNewBlankProject = () => {
    setActiveProjectId('');
    setProjectName('Novo Molde');
    setProjectCategory('base_geral');
    setProjectVersion(1);
    setPieces([]);
    setHistory([]);
    setFuture([]);
    setReferenceImageUrl(null);
    setSaveStatus(null);
    setView('editor');
  };

  const handleSendScannedToEditor = (
    extracted: PatternPiece[],
    refImg?: string,
    suggestedName?: string
  ) => {
    setActiveProjectId('');
    setProjectName(suggestedName || 'Molde Digitalizado');
    setProjectCategory(extracted[0]?.category || 'base_geral');
    setProjectVersion(1);
    setPieces(extracted);
    setHistory([]);
    setFuture([]);
    setReferenceImageUrl(refImg ?? null);
    setSaveStatus('Digitalização pronta — revise e salve.');
    setView('editor');
  };

  const handleSelectLingerieTemplate = (tpl: LingerieTemplateDef) => {
    setActiveProjectId('');
    setProjectName(`${tpl.name} — Base M`);
    setProjectCategory(tpl.category);
    setProjectVersion(1);
    setPieces(tpl.buildPieces());
    setGradingSizes(['PP', 'P', 'M', 'G', 'GG']);
    setHistory([]);
    setFuture([]);
    setReferenceImageUrl(null);
    setSaveStatus(null);
    setView('editor');
  };

  const handleOpenProject = (proj: PatternProjectRecord) => {
    setActiveProjectId(proj.id);
    setProjectName(proj.name);
    setProjectCategory(proj.category);
    setProjectVersion(proj.versionNumber);
    setPieces(proj.pieces);
    setGradingSizes(proj.gradingSizes || ['PP', 'P', 'M', 'G', 'GG']);
    setHistory([]);
    setFuture([]);
    setReferenceImageUrl(null);
    setSaveStatus(`Versão ${proj.versionNumber} carregada.`);
    setView('editor');
  };

  const handleSaveProject = async () => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    const isNew = !activeProjectId;
    if (isNew && plan === 'free' && projects.length >= 3) {
      setSaveStatus('Limite de 3 projetos do Plano Gratuito atingido. Altere seu plano em Planos.');
      setView('plans');
      return;
    }

    setSaving(true);
    setSaveStatus(null);
    try {
      const saved = await saveProjectToCloud(
        {
          id: activeProjectId,
          name: projectName,
          category: projectCategory,
          sizeLabel: pieces[0]?.sizeLabel || 'M',
          notes: pieces[0]?.fabric.notes || '',
          pieceCount: pieces.length,
          versionNumber: projectVersion,
          pieces,
          gradingSizes,
        },
        isNew,
        isNew ? 'Versão inicial' : `Salvamento v${projectVersion + 1}`
      );
      setActiveProjectId(saved.id);
      setProjectVersion(saved.versionNumber);
      setSaveStatus(`Salvo na nuvem (v${saved.versionNumber})`);
      await loadProjects();
    } catch (err: unknown) {
      setSaveStatus(err instanceof Error ? err.message : 'Erro ao salvar.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateProject = async (proj: PatternProjectRecord) => {
    if (!user) return;
    if (plan === 'free' && projects.length >= 3) {
      setView('plans');
      return;
    }
    await saveProjectToCloud(
      {
        ...proj,
        id: '',
        name: `${proj.name} (Cópia)`,
        versionNumber: 1,
      },
      true,
      'Cópia duplicada'
    );
    await loadProjects();
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProjectFromCloud(projectId);
    if (activeProjectId === projectId) setActiveProjectId('');
    await loadProjects();
  };

  const handleRenameProject = async (
    projectId: string,
    name: string,
    category: PatternCategory,
    sizeLabel: string,
    notes: string
  ) => {
    await renameProjectInCloud(projectId, name, category, sizeLabel, notes);
    if (activeProjectId === projectId) {
      setProjectName(name);
      setProjectCategory(category);
    }
    await loadProjects();
  };

  const handleRestoreVersion = (proj: PatternProjectRecord, ver: PatternVersionRecord) => {
    setActiveProjectId(proj.id);
    setProjectName(proj.name);
    setProjectCategory(proj.category);
    setProjectVersion(proj.versionNumber);
    setPieces(
      ver.pieces.map((p) => ({
        ...p,
        id: p.id || uid('pc'),
      }))
    );
    setHistory([]);
    setFuture([]);
    setSaveStatus(`Versão ${ver.versionNumber} recuperada — clique em Salvar para confirmar.`);
    setView('editor');
  };

  const navItems: { id: AppView; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'scan', label: 'Digitalizar', icon: Camera },
    { id: 'editor', label: 'Editor CAD', icon: PenTool },
    { id: 'lingerie', label: 'Lingerie', icon: Library },
    { id: 'library', label: 'Meus projetos', icon: FolderOpen },
    { id: 'measurements', label: 'Medidas', icon: Ruler },
    { id: 'export', label: 'Exportar 1:1', icon: Download },
    { id: 'plans', label: 'Planos', icon: Crown },
  ];

  const planName = plan === 'enterprise' ? 'Empresarial' : plan === 'pro' ? 'Profissional' : 'Gratuito';

  return (
    <div className="min-h-screen flex bg-[#F6F8F6] text-[#14261E]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-60 bg-[#143326] text-white flex-col justify-between shrink-0 border-r border-[#0D2219]">
        <div>
          <button
            onClick={() => setView('home')}
            className="w-full px-6 py-5 text-left border-b border-[#1F4A37] cursor-pointer"
          >
            <span className="font-display text-2xl font-semibold tracking-tight text-white block leading-none">
              Juhlianna
            </span>
            <span className="text-[11px] tracking-[0.14em] uppercase text-[#DFC382] block mt-1">
              Modelagem Digital
            </span>
          </button>

          <nav className="px-3 py-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                    active
                      ? 'bg-[#1F4A37] text-[#DFC382]'
                      : 'text-[#DCE7E0] hover:bg-[#1B4332] hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#1F4A37] text-xs text-[#C3D5CA] space-y-2">
          <div className="flex items-center justify-between">
            <span>Plano ativo</span>
            <span className="font-semibold text-[#DFC382]">{planName}</span>
          </div>
          {user ? (
            <button
              onClick={logout}
              className="w-full py-2 px-3 rounded-lg bg-[#1B4332] text-white hover:bg-[#265A44] flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair da conta
            </button>
          ) : (
            <button
              onClick={signInWithGoogle}
              disabled={signingIn}
              className="w-full py-2 px-3 rounded-lg bg-[#B89246] text-[#0D2219] font-semibold hover:bg-[#C9A45C] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5" />
              {signingIn ? 'Entrando...' : 'Entrar com Google'}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#143326] text-white flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[#1F4A37]">
                <span className="font-display text-2xl font-semibold text-white">Juhlianna</span>
                <button onClick={() => setMobileMenuOpen(false)} className="p-1 cursor-pointer">
                  <X className="w-5 h-5 text-[#DCE7E0]" />
                </button>
              </div>
              <nav className="py-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setView(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                        view === item.id
                          ? 'bg-[#1F4A37] text-[#DFC382]'
                          : 'text-[#DCE7E0] hover:bg-[#1B4332]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>
            {user ? (
              <button
                onClick={logout}
                className="w-full py-2.5 rounded-xl bg-[#1B4332] text-xs font-medium text-white cursor-pointer"
              >
                Sair ({user.email?.split('@')[0]})
              </button>
            ) : (
              <button
                onClick={signInWithGoogle}
                className="w-full py-2.5 rounded-xl bg-[#B89246] text-xs font-semibold text-[#0D2219] cursor-pointer"
              >
                Entrar com Google
              </button>
            )}
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Header */}
        <header className="h-[57px] bg-white border-b border-[#DCE7E0] px-4 md:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-1.5 rounded-lg text-[#143326] hover:bg-[#EBF2EE] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display text-xl font-semibold text-[#143326] whitespace-nowrap shrink-0 lg:hidden">
              Juhlianna
            </span>
            <span className="hidden lg:inline text-sm font-medium text-[#3F5A4C] truncate">
              {navItems.find((n) => n.id === view)?.label}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {authError && <span className="text-xs text-[#991B1B] hidden md:inline">{authError}</span>}
            {user ? (
              <div className="flex items-center gap-2.5">
                <span className="text-xs text-[#3F5A4C] hidden sm:inline truncate max-w-[180px]">
                  {user.displayName || user.email}
                </span>
                <button
                  onClick={() => setView('library')}
                  className="px-3 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] text-xs font-semibold hover:bg-[#DCE7E0] whitespace-nowrap cursor-pointer"
                >
                  Meus moldes
                </button>
              </div>
            ) : (
              <button
                onClick={signInWithGoogle}
                disabled={signingIn}
                className="px-4 py-1.5 rounded-lg bg-[#143326] text-white text-xs font-semibold hover:bg-[#1B4332] whitespace-nowrap cursor-pointer"
              >
                {signingIn ? 'Entrando...' : 'Entrar'}
              </button>
            )}
          </div>
        </header>

        {/* Active View Surface */}
        <main className="flex-1 overflow-y-auto">
          {view === 'home' && (
            <HomeView
              onNavigate={setView}
              onStartNewPattern={startNewBlankProject}
              onTriggerCamera={() => {
                setScanMode('camera');
                setView('scan');
              }}
              onTriggerUpload={() => {
                setScanMode('upload');
                setView('scan');
              }}
              onStartManualDraft={startNewBlankProject}
              recentProjects={projects}
              onOpenProject={handleOpenProject}
            />
          )}

          {view === 'scan' && (
            <ScanStudio initialMode={scanMode} onSendToEditor={handleSendScannedToEditor} />
          )}

          {view === 'editor' && (
            <PatternEditor
              projectName={projectName}
              onProjectNameChange={setProjectName}
              pieces={pieces}
              onPiecesChange={handlePiecesChange}
              gradingSizes={gradingSizes}
              onGradingSizesChange={setGradingSizes}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSave={handleSaveProject}
              saving={saving}
              saveStatus={saveStatus}
              referenceImageUrl={referenceImageUrl}
              onGoExport={() => setView('export')}
              planAllowsGrading={plan !== 'free'}
              planAllowsSeam={plan !== 'free'}
            />
          )}

          {view === 'lingerie' && (
            <LingerieCatalogView onSelectTemplate={handleSelectLingerieTemplate} />
          )}

          {view === 'library' && (
            <LibraryView
              projects={projects}
              loading={projectsLoading}
              isSignedIn={Boolean(user)}
              plan={plan}
              onSignIn={signInWithGoogle}
              onNewProject={startNewBlankProject}
              onOpenProject={handleOpenProject}
              onDuplicateProject={handleDuplicateProject}
              onDeleteProject={handleDeleteProject}
              onRenameProject={handleRenameProject}
              onRestoreVersion={handleRestoreVersion}
            />
          )}

          {view === 'measurements' && (
            <MeasurementsView isSignedIn={Boolean(user)} onSignIn={signInWithGoogle} />
          )}

          {view === 'export' && (
            <ExportStudio
              projectName={projectName}
              pieces={pieces}
              gradingSizes={gradingSizes}
              plan={plan}
              onGoPlans={() => setView('plans')}
            />
          )}

          {view === 'plans' && (
            <PlansView
              currentPlan={plan}
              onSelectPlan={changePlan}
              isSignedIn={Boolean(user)}
              onSignIn={signInWithGoogle}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StudioApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}

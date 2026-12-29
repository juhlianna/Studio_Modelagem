import React, { useMemo, useState } from 'react';
import {
  Search,
  Copy,
  Trash2,
  History,
  Pencil,
  FolderOpen,
  X,
  Check,
  Scissors,
  Plus,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  PatternCategory,
  PatternProjectRecord,
  PatternVersionRecord,
  PlanTier,
  STANDARD_SIZES,
} from '../types/pattern';
import { listProjectVersions } from '../lib/storage';

interface LibraryViewProps {
  projects: PatternProjectRecord[];
  loading: boolean;
  isSignedIn: boolean;
  plan: PlanTier;
  onSignIn: () => void;
  onNewProject: () => void;
  onOpenProject: (project: PatternProjectRecord) => void;
  onDuplicateProject: (project: PatternProjectRecord) => void;
  onDeleteProject: (projectId: string) => void;
  onRenameProject: (projectId: string, name: string, category: PatternCategory, sizeLabel: string, notes: string) => void;
  onRestoreVersion: (project: PatternProjectRecord, version: PatternVersionRecord) => void;
}

export function LibraryView({
  projects,
  loading,
  isSignedIn,
  plan,
  onSignIn,
  onNewProject,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onRenameProject,
  onRestoreVersion,
}: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [sizeFilter, setSizeFilter] = useState<string>('all');

  const [editingProj, setEditingProj] = useState<PatternProjectRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editCat, setEditCat] = useState<PatternCategory>('base_geral');
  const [editSize, setEditSize] = useState('M');
  const [editNotes, setEditNotes] = useState('');

  const [versionsProj, setVersionsProj] = useState<PatternProjectRecord | null>(null);
  const [versionsList, setVersionsList] = useState<PatternVersionRecord[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (sizeFilter !== 'all' && p.sizeLabel !== sizeFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !CATEGORY_LABELS[p.category].toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [projects, search, catFilter, sizeFilter]);

  const openVersions = async (proj: PatternProjectRecord) => {
    setVersionsProj(proj);
    setVersionsLoading(true);
    try {
      const list = await listProjectVersions(proj.id);
      setVersionsList(list);
    } finally {
      setVersionsLoading(false);
    }
  };

  const openRenameModal = (proj: PatternProjectRecord) => {
    setEditingProj(proj);
    setEditName(proj.name);
    setEditCat(proj.category);
    setEditSize(proj.sizeLabel);
    setEditNotes(proj.notes || '');
  };

  const saveRename = () => {
    if (!editingProj) return;
    onRenameProject(editingProj.id, editName, editCat, editSize, editNotes);
    setEditingProj(null);
  };

  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-6">
      <div className="border-b border-[#DCE7E0] pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#143326]">
            Meus projetos
          </h1>
          <p className="text-sm text-[#3F5A4C]">
            Biblioteca privada na nuvem ·{' '}
            <span className="font-mono tabular-nums">
              {projects.length}
              {plan === 'free' ? '/3' : ''}
            </span>{' '}
            {projects.length === 1 ? 'projeto salvo' : 'projetos salvos'}
          </p>
        </div>

        <button
          onClick={onNewProject}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#143326] text-white text-sm font-semibold hover:bg-[#1B4332] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo molde
        </button>
      </div>

      {!isSignedIn && (
        <div className="bg-white border border-[#DCE7E0] rounded-2xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#EBF2EE] text-[#143326] flex items-center justify-center mx-auto">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-semibold text-[#143326]">
              Entre para acessar sua biblioteca
            </h2>
            <p className="text-sm text-[#668374] max-w-md mx-auto">
              Cada conta tem acesso exclusivo aos seus próprios moldes, histórico de versões e tabelas de medidas.
            </p>
          </div>
          <button
            onClick={onSignIn}
            className="px-6 py-2.5 rounded-xl bg-[#143326] text-white text-sm font-semibold hover:bg-[#1B4332] cursor-pointer"
          >
            Entrar com Google
          </button>
        </div>
      )}

      {isSignedIn && (
        <>
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#668374] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar moldes por nome ou categoria..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#DCE7E0] text-sm text-[#143326] focus:border-[#B89246] outline-none"
              />
            </div>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white border border-[#DCE7E0] text-sm text-[#143326]"
            >
              <option value="all">Todas as categorias</option>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>

            <select
              value={sizeFilter}
              onChange={(e) => setSizeFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white border border-[#DCE7E0] text-sm text-[#143326]"
            >
              <option value="all">Todos os tamanhos</option>
              {STANDARD_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-64 rounded-2xl bg-white border border-[#DCE7E0] animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white border border-[#DCE7E0] rounded-2xl p-12 text-center space-y-2">
              <Scissors className="w-7 h-7 text-[#668374] mx-auto" />
              <p className="text-sm font-medium text-[#143326]">Nenhum projeto encontrado</p>
              <p className="text-xs text-[#668374]">
                Ajuste os filtros ou salve um novo molde a partir do editor.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((proj) => (
                <article
                  key={proj.id}
                  className="bg-white border border-[#DCE7E0] rounded-2xl overflow-hidden flex flex-col hover:border-[#B89246] transition-colors"
                >
                  <button
                    onClick={() => onOpenProject(proj)}
                    className="h-44 bg-[#F4F7F5] border-b border-[#EBF2EE] flex items-center justify-center p-5 cursor-pointer"
                  >
                    {proj.thumbnailSvg ? (
                      <div
                        className="w-full h-full flex items-center justify-center [&>svg]:max-h-full [&>svg]:max-w-full"
                        dangerouslySetInnerHTML={{ __html: proj.thumbnailSvg }}
                      />
                    ) : (
                      <Scissors className="w-7 h-7 text-[#8EA99A]" />
                    )}
                  </button>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <h2 className="text-[15px] font-semibold text-[#143326] truncate">
                        {proj.name}
                      </h2>
                      <p className="text-xs text-[#668374] mt-1">
                        {CATEGORY_LABELS[proj.category]} · Tam. {proj.sizeLabel} ·{' '}
                        <span className="font-mono tabular-nums">{proj.pieceCount}</span>{' '}
                        {proj.pieceCount === 1 ? 'peça' : 'peças'} · v{proj.versionNumber}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-[#EBF2EE]">
                      <button
                        onClick={() => onOpenProject(proj)}
                        className="text-xs font-semibold text-[#143326] hover:text-[#9A7630] cursor-pointer"
                      >
                        Editar molde
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openRenameModal(proj)}
                          title="Renomear / Detalhes"
                          className="p-1.5 rounded-lg text-[#668374] hover:bg-[#F4F7F5] hover:text-[#143326] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openVersions(proj)}
                          title="Versões anteriores"
                          className="p-1.5 rounded-lg text-[#668374] hover:bg-[#F4F7F5] hover:text-[#143326] cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDuplicateProject(proj)}
                          title="Duplicar"
                          className="p-1.5 rounded-lg text-[#668374] hover:bg-[#F4F7F5] hover:text-[#143326] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteProject(proj.id)}
                          title="Excluir"
                          className="p-1.5 rounded-lg text-[#668374] hover:bg-[#FEF2F2] hover:text-[#991B1B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {/* Rename Modal */}
      {editingProj && (
        <div className="fixed inset-0 z-50 bg-[#0D2219]/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DCE7E0] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold text-[#143326]">
                Editar projeto
              </h3>
              <button onClick={() => setEditingProj(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4 text-[#668374]" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-[#3F5A4C]">Nome</span>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE7E0] text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-[#3F5A4C]">Categoria</span>
                  <select
                    value={editCat}
                    onChange={(e) => setEditCat(e.target.value as PatternCategory)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#DCE7E0] bg-white"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-[#3F5A4C]">Tamanho base</span>
                  <input
                    value={editSize}
                    onChange={(e) => setEditSize(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#DCE7E0]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-[#3F5A4C]">Observações</span>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE7E0] resize-none"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setEditingProj(null)}
                className="px-4 py-2 rounded-xl border border-[#DCE7E0] text-xs font-medium text-[#3F5A4C] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={saveRename}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#143326] text-white text-xs font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar alterações
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      {versionsProj && (
        <div className="fixed inset-0 z-50 bg-[#0D2219]/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DCE7E0] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#143326]">
                  Versões anteriores
                </h3>
                <p className="text-xs text-[#668374]">{versionsProj.name}</p>
              </div>
              <button onClick={() => setVersionsProj(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4 text-[#668374]" />
              </button>
            </div>

            {versionsLoading ? (
              <p className="text-xs text-[#668374] py-6 text-center">Carregando histórico...</p>
            ) : versionsList.length === 0 ? (
              <p className="text-xs text-[#668374] py-6 text-center">
                Nenhuma versão anterior encontrada.
              </p>
            ) : (
              <div className="divide-y divide-[#EBF2EE] max-h-72 overflow-y-auto">
                {versionsList.map((ver) => (
                  <div key={ver.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#143326]">
                        {ver.label} · v{ver.versionNumber}
                      </p>
                      <p className="text-xs text-[#668374]">
                        {ver.pieces.length} {ver.pieces.length === 1 ? 'peça' : 'peças'}
                        {ver.createdAt ? ` · ${new Date(ver.createdAt).toLocaleString('pt-BR')}` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        onRestoreVersion(versionsProj, ver);
                        setVersionsProj(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] text-xs font-semibold hover:bg-[#DCE7E0] cursor-pointer"
                    >
                      Recuperar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

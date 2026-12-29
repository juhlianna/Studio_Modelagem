import React from 'react';
import {
  Camera,
  FolderOpen,
  Download,
  FilePlus2,
  ImageUp,
  Library,
  PenTool,
  Ruler,
  ArrowRight,
  Scissors,
} from 'lucide-react';
import { AppView, CATEGORY_LABELS, PatternProjectRecord } from '../types/pattern';

interface HomeViewProps {
  onNavigate: (view: AppView) => void;
  onStartNewPattern: () => void;
  onTriggerCamera: () => void;
  onTriggerUpload: () => void;
  onStartManualDraft: () => void;
  recentProjects: PatternProjectRecord[];
  onOpenProject: (project: PatternProjectRecord) => void;
}

export function HomeView({
  onNavigate,
  onStartNewPattern,
  onTriggerCamera,
  onTriggerUpload,
  onStartManualDraft,
  recentProjects,
  onOpenProject,
}: HomeViewProps) {
  const actions = [
    {
      label: 'Novo molde',
      desc: 'Inicie um projeto em branco com grade em centímetros',
      icon: FilePlus2,
      onClick: onStartNewPattern,
      accent: true,
    },
    {
      label: 'Fotografar molde',
      desc: 'Capture direto pela câmera e corrija a perspectiva',
      icon: Camera,
      onClick: onTriggerCamera,
      accent: false,
    },
    {
      label: 'Importar imagem',
      desc: 'Envie arquivos JPG, PNG ou PDF para vetorização real',
      icon: ImageUp,
      onClick: onTriggerUpload,
      accent: false,
    },
    {
      label: 'Criar molde manualmente',
      desc: 'Desenhe linhas retas, curvas Bézier e piques no editor',
      icon: PenTool,
      onClick: onStartManualDraft,
      accent: false,
    },
    {
      label: 'Biblioteca de moldes',
      desc: 'Bases de lingerie prontas com regras de gradação',
      icon: Library,
      onClick: () => onNavigate('lingerie'),
      accent: false,
    },
    {
      label: 'Meus projetos',
      desc: 'Gerencie, duplique e recupere versões anteriores',
      icon: FolderOpen,
      onClick: () => onNavigate('library'),
      accent: false,
    },
    {
      label: 'Tabela de medidas',
      desc: 'Cadastre medidas corporais de PP a XG e sob medida',
      icon: Ruler,
      onClick: () => onNavigate('measurements'),
      accent: false,
    },
    {
      label: 'Exportar moldes',
      desc: 'Gere PDF 1:1 paginado (A4–A1), SVG e DXF em mm',
      icon: Download,
      onClick: () => onNavigate('export'),
      accent: false,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-10">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-0 bg-white border border-[#DCE7E0] rounded-2xl overflow-hidden items-stretch">
        <div className="lg:col-span-6 p-8 md:p-11 flex flex-col justify-between bg-[#143326] text-white">
          <div className="space-y-4">
            <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#DFC382]">
              Estúdio de modelagem vetorial
            </p>
            <h1 className="font-display text-4xl md:text-5xl font-semibold leading-[1.08] text-balance text-white">
              Do papel ao vetor em escala real.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#DCE7E0] max-w-md">
              Fotografe moldes de costura ou lingerie, calibre em centímetros reais com referência
              de 10 × 10 cm, edite curvas Bézier, gere margens de costura e exporte pronto para imprimir em 1:1.
            </p>
          </div>
          <div className="pt-8 flex flex-wrap items-center gap-3">
            <button
              onClick={onTriggerUpload}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#B89246] text-[#0D2219] text-sm font-semibold hover:bg-[#C9A45C] whitespace-nowrap cursor-pointer"
            >
              <ImageUp className="w-4 h-4" />
              Digitalizar molde
            </button>
            <button
              onClick={() => onNavigate('lingerie')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#367358] text-white text-sm font-medium hover:bg-[#1B4332] whitespace-nowrap cursor-pointer"
            >
              Modelos de lingerie
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[280px] lg:min-h-[380px] bg-[#1B4332]">
          <img
            src="/src/assets/images/atelier_hero_pattern_1798544090861.jpg"
            alt="Mesa de modelagem com moldes de papel de lingerie, tesoura de latão e régua curva francesa"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D2219]/65 via-transparent to-transparent pointer-events-none" />
          <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between text-white">
            <p className="text-xs text-[#EBF2EE] leading-relaxed">
              Calibração em milímetros reais · Contorno vetorial editável · Impressão 100%
            </p>
          </div>
        </div>
      </section>

      {/* 8 Required Home Actions */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between border-b border-[#DCE7E0] pb-3">
          <h2 className="font-display text-2xl font-semibold text-[#143326]">
            Acesso rápido
          </h2>
          <span className="text-xs text-[#668374]">8 ferramentas principais</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {actions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                onClick={item.onClick}
                className={`group text-left p-5 rounded-xl border flex flex-col justify-between min-h-[144px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B89246] ${
                  item.accent
                    ? 'bg-[#143326] border-[#143326] text-white hover:bg-[#1B4332]'
                    : 'bg-white border-[#DCE7E0] text-[#143326] hover:border-[#B89246] hover:bg-[#FCFDFC]'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                      item.accent
                        ? 'bg-[#1B4332] text-[#DFC382]'
                        : 'bg-[#EBF2EE] text-[#143326] group-hover:bg-[#F6EED9] group-hover:text-[#9A7630]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-transform ${
                      item.accent ? 'text-[#DFC382]' : 'text-[#668374]'
                    }`}
                  />
                </div>
                <div className="pt-4">
                  <h3 className="text-[15px] font-semibold leading-snug mb-1">
                    {item.label}
                  </h3>
                  <p
                    className={`text-xs leading-relaxed ${
                      item.accent ? 'text-[#DCE7E0]' : 'text-[#668374]'
                    }`}
                  >
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Lingerie Specialization & Recent Projects */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white border border-[#DCE7E0] rounded-2xl overflow-hidden flex flex-col">
          <div className="h-48 bg-[#EBF2EE] relative overflow-hidden">
            <img
              src="/src/assets/images/lingerie_drafting_card_1798544091425.jpg"
              alt="Renda delicada ao lado de molde de papel de bralette com alfinetes dourados"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs text-[#9A7630] font-medium mb-1">Especialidade do ateliê</p>
              <h3 className="font-display text-2xl font-semibold text-[#143326] mb-2">
                Modelagem de lingerie sob medida
              </h3>
              <p className="text-sm text-[#3F5A4C] leading-relaxed">
                12 bases prontas — calcinhas, sutiã, bralette, top, body, corset, short doll e pijama —
                com cálculo de elasticidade do tecido e gradação anatômica independente por região.
              </p>
            </div>
            <button
              onClick={() => onNavigate('lingerie')}
              className="self-start inline-flex items-center gap-2 text-sm font-semibold text-[#143326] hover:text-[#9A7630] cursor-pointer"
            >
              Explorar catálogo de lingerie
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-[#DCE7E0] rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-[#EBF2EE] pb-3 mb-4">
              <h3 className="font-display text-2xl font-semibold text-[#143326]">
                Projetos recentes
              </h3>
              <button
                onClick={() => onNavigate('library')}
                className="text-xs font-medium text-[#3F5A4C] hover:text-[#143326] cursor-pointer"
              >
                Ver todos
              </button>
            </div>

            {recentProjects.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-[#EBF2EE] text-[#3F5A4C] flex items-center justify-center mx-auto">
                  <Scissors className="w-5 h-5" />
                </div>
                <p className="text-sm font-medium text-[#143326]">
                  Nenhum projeto salvo ainda
                </p>
                <p className="text-xs text-[#668374] max-w-xs mx-auto">
                  Digitalize uma foto, abra uma base de lingerie ou crie um molde manual para começar sua biblioteca.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EBF2EE]">
                {recentProjects.slice(0, 4).map((proj) => (
                  <button
                    key={proj.id}
                    onClick={() => onOpenProject(proj)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 hover:bg-[#F6F8F6] px-2 -mx-2 rounded-lg text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-lg bg-[#F4F7F5] border border-[#DCE7E0] flex items-center justify-center shrink-0 overflow-hidden p-1">
                        {proj.thumbnailSvg ? (
                          <div
                            className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                            dangerouslySetInnerHTML={{ __html: proj.thumbnailSvg }}
                          />
                        ) : (
                          <Scissors className="w-4 h-4 text-[#668374]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#143326] truncate">
                          {proj.name}
                        </p>
                        <p className="text-xs text-[#668374] truncate">
                          {CATEGORY_LABELS[proj.category]} · Tam. {proj.sizeLabel} ·{' '}
                          <span className="tabular-nums">{proj.pieceCount}</span>{' '}
                          {proj.pieceCount === 1 ? 'peça' : 'peças'} · v{proj.versionNumber}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#668374] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pt-5 border-t border-[#EBF2EE] flex flex-wrap items-center justify-between gap-3 text-xs text-[#668374]">
            <span>Fluxo real: Foto / PDF → Perspectiva &amp; Escala → Vetor Bézier → PDF 1:1</span>
            <button
              onClick={() => onNavigate('plans')}
              className="font-medium text-[#9A7630] hover:text-[#143326] cursor-pointer"
            >
              Conhecer planos
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

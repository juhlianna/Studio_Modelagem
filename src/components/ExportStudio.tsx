import React, { useMemo, useState } from 'react';
import { Download, FileCode, FileText, Layers, CheckSquare, Ruler } from 'lucide-react';
import { PatternPiece, PlanTier, SizeCode } from '../types/pattern';
import {
  exportRealScalePdf,
  exportVectorDxf,
  exportVectorSvg,
  getPdfGridPreview,
  PAPER_FORMATS,
  PaperFormatId,
} from '../lib/exportEngine';

interface ExportStudioProps {
  projectName: string;
  pieces: PatternPiece[];
  gradingSizes: SizeCode[];
  plan: PlanTier;
  onGoPlans: () => void;
}

export function ExportStudio({
  projectName,
  pieces,
  gradingSizes,
  plan,
  onGoPlans,
}: ExportStudioProps) {
  const [format, setFormat] = useState<PaperFormatId>('A4');
  const [customW, setCustomW] = useState(250);
  const [customH, setCustomH] = useState(350);
  const [overlapMm, setOverlapMm] = useState(10);

  const [showSeamLine, setShowSeamLine] = useState(true);
  const [showStitchLine, setShowStitchLine] = useState(true);
  const [showNotches, setShowNotches] = useState(true);
  const [showGrainline, setShowGrainline] = useState(true);
  const [showGrading, setShowGrading] = useState(false);
  const [includeInstructions, setIncludeInstructions] = useState(true);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const grid = useMemo(
    () => getPdfGridPreview(pieces, format, overlapMm, customW, customH),
    [pieces, format, overlapMm, customW, customH]
  );

  const handleExportPdf = () => {
    exportRealScalePdf(pieces, {
      projectName,
      format,
      customWidthMm: customW,
      customHeightMm: customH,
      overlapMm,
      showSeamLine,
      showStitchLine,
      showNotches,
      showGrainline,
      showGrading,
      gradingSizes,
      includeInstructions,
    });
    setStatusMsg(`PDF ${format} em escala 1:1 (${grid.totalPages} ${grid.totalPages === 1 ? 'página' : 'páginas'}) baixado.`);
  };

  const handleExportSvg = () => {
    if (plan === 'free') {
      setStatusMsg('Exportação vetorial SVG faz parte do plano Profissional ou Empresarial.');
      return;
    }
    exportVectorSvg(pieces, projectName, showGrading ? gradingSizes : []);
    setStatusMsg('Arquivo SVG em milímetros reais baixado.');
  };

  const handleExportDxf = () => {
    if (plan !== 'enterprise') {
      setStatusMsg('Exportação AutoCAD DXF em milímetros faz parte do plano Empresarial.');
      return;
    }
    exportVectorDxf(pieces, projectName, showGrading ? gradingSizes : []);
    setStatusMsg('Arquivo DXF em milímetros ($INSUNITS=4) baixado.');
  };

  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-6">
      <div className="border-b border-[#DCE7E0] pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#143326]">
            Exportação em escala real 1:1
          </h1>
          <p className="text-sm text-[#3F5A4C]">
            Gere PDF paginado com marcas de alinhamento e quadrado de teste de 5 × 5 cm, ou vetores SVG e DXF em milímetros.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#668374]">
          {pieces.length} {pieces.length === 1 ? 'peça' : 'peças'} · {(grid.patternW / 10).toFixed(1)} ×{' '}
          {(grid.patternH / 10).toFixed(1)} cm
        </span>
      </div>

      {pieces.length === 0 ? (
        <div className="bg-white border border-[#DCE7E0] rounded-2xl p-12 text-center text-sm text-[#668374]">
          Abra ou digitalize um molde antes de exportar.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Options Column */}
          <div className="lg:col-span-5 bg-white border border-[#DCE7E0] rounded-2xl p-6 space-y-5">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-[#143326] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#B89246]" />
                Formato da folha
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(PAPER_FORMATS) as Exclude<PaperFormatId, 'custom'>[]).map((id) => (
                  <button
                    key={id}
                    onClick={() => setFormat(id)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-medium text-left cursor-pointer ${
                      format === id
                        ? 'bg-[#143326] text-white border-[#143326]'
                        : 'bg-white text-[#143326] border-[#DCE7E0] hover:bg-[#F4F7F5]'
                    }`}
                  >
                    {PAPER_FORMATS[id].label}
                  </button>
                ))}
                <button
                  onClick={() => setFormat('custom')}
                  className={`col-span-2 py-2.5 px-3 rounded-xl border text-xs font-medium text-left cursor-pointer ${
                    format === 'custom'
                      ? 'bg-[#143326] text-white border-[#143326]'
                      : 'bg-white text-[#143326] border-[#DCE7E0] hover:bg-[#F4F7F5]'
                  }`}
                >
                  Tamanho personalizado (mm)
                </button>
              </div>

              {format === 'custom' && (
                <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[#668374]">Largura (mm)</span>
                    <input
                      type="number"
                      min={100}
                      max={1500}
                      value={customW}
                      onChange={(e) => setCustomW(Number(e.target.value) || 210)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#668374]">Altura (mm)</span>
                    <input
                      type="number"
                      min={100}
                      max={2000}
                      value={customH}
                      onChange={(e) => setCustomH(Number(e.target.value) || 297)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                    />
                  </label>
                </div>
              )}
            </div>

            <label className="block space-y-1 text-xs">
              <div className="flex justify-between text-[#3F5A4C]">
                <span>Margem de montagem por borda</span>
                <span className="font-mono tabular-nums font-semibold">{overlapMm} mm</span>
              </div>
              <input
                type="range"
                min={6}
                max={25}
                value={overlapMm}
                onChange={(e) => setOverlapMm(Number(e.target.value))}
                className="w-full accent-[#143326]"
              />
            </label>

            <div className="space-y-2 pt-3 border-t border-[#EBF2EE] text-xs">
              <p className="font-semibold text-[#143326] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#B89246]" />
                Elementos incluídos
              </p>
              {[
                ['Linha de corte (externa)', showSeamLine, setShowSeamLine],
                ['Linha de costura (tracejada)', showStitchLine, setShowStitchLine],
                ['Piques e marcações', showNotches, setShowNotches],
                ['Fio do tecido e dobra', showGrainline, setShowGrainline],
                ['Gradação sobreposta', showGrading, setShowGrading],
                ['Instruções de impressão 100%', includeInstructions, setIncludeInstructions],
              ].map(([label, checked, setter]) => (
                <label key={label as string} className="flex items-center gap-2.5 text-[#143326] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked as boolean}
                    onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                    className="accent-[#143326]"
                  />
                  {label as string}
                </label>
              ))}
            </div>

            <div className="space-y-2.5 pt-3 border-t border-[#EBF2EE]">
              <button
                onClick={handleExportPdf}
                className="w-full py-3 px-4 rounded-xl bg-[#143326] text-white text-sm font-semibold hover:bg-[#1B4332] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Baixar PDF {format} ({grid.totalPages} {grid.totalPages === 1 ? 'folha' : 'folhas'})
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={handleExportSvg}
                  className="py-2.5 px-3 rounded-xl border border-[#DCE7E0] bg-white text-[#143326] text-xs font-semibold hover:border-[#143326] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  SVG (mm) {plan === 'free' ? '· Pro' : ''}
                </button>
                <button
                  onClick={handleExportDxf}
                  className="py-2.5 px-3 rounded-xl border border-[#DCE7E0] bg-white text-[#143326] text-xs font-semibold hover:border-[#143326] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5" />
                  DXF (mm) {plan !== 'enterprise' ? '· Empr.' : ''}
                </button>
              </div>
            </div>

            {statusMsg && (
              <div className="p-3 rounded-xl bg-[#EBF2EE] text-[#143326] text-xs flex items-center justify-between gap-2">
                <span>{statusMsg}</span>
                {plan !== 'enterprise' && statusMsg.includes('plano') && (
                  <button
                    onClick={onGoPlans}
                    className="font-semibold text-[#9A7630] underline whitespace-nowrap cursor-pointer"
                  >
                    Ver planos
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Live Tiling Preview */}
          <div className="lg:col-span-7 bg-white border border-[#DCE7E0] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#EBF2EE] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#143326]">
                  Diagrama de paginação ({grid.cols} × {grid.rows})
                </h2>
                <p className="text-xs text-[#668374]">
                  Cada quadrado representa uma folha {format} ({grid.pageW} × {grid.pageH} mm) com marcas de corte e montagem.
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-[#9A7630]">
                {grid.totalPages} {grid.totalPages === 1 ? 'página' : 'páginas'}
              </span>
            </div>

            <div
              className="grid gap-3 bg-[#F4F7F5] p-5 rounded-xl border border-[#EBF2EE]"
              style={{ gridTemplateColumns: `repeat(${Math.min(grid.cols, 6)}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: grid.totalPages }).map((_, idx) => {
                const r = Math.floor(idx / grid.cols) + 1;
                const c = (idx % grid.cols) + 1;
                return (
                  <div
                    key={idx}
                    className="bg-white border border-[#C3D5CA] rounded-md aspect-[210/297] p-2.5 flex flex-col justify-between relative"
                  >
                    <div className="flex justify-between text-[10px] font-mono text-[#668374]">
                      <span>L{r}-C{c}</span>
                      <span>#{idx + 1}</span>
                    </div>
                    {idx === 0 ? (
                      <div className="border border-[#143326] bg-[#F6EED9]/50 w-10 h-10 flex items-center justify-center text-[8px] font-mono text-[#143326]">
                        5×5cm
                      </div>
                    ) : (
                      <div className="border-t border-dashed border-[#DCE7E0]" />
                    )}
                    <div className="text-[9px] text-[#668374] truncate">
                      {format} · 1:1
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-[#F8FAF8] border border-[#EBF2EE] rounded-xl p-4 space-y-2 text-xs text-[#3F5A4C]">
              <p className="font-semibold text-[#143326] flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#B89246]" />
                Checklist para impressão em tamanho real
              </p>
              <ul className="list-disc pl-5 space-y-1 leading-relaxed">
                <li>Selecione <strong>Escala 100% / Tamanho Real</strong> na janela de impressão.</li>
                <li>Desative a opção <strong>Ajustar à página / Redimensionar</strong>.</li>
                <li>Meça o <strong>quadrado de teste de 5 × 5 cm</strong> na página 1 com uma régua antes de cortar o papel.</li>
                <li>Alinhe as cruzes nos cantos de cada folha sobrepondo as margens de montagem.</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React from 'react';
import { ArrowRight } from 'lucide-react';
import { LINGERIE_TEMPLATES, LingerieTemplateDef } from '../lib/lingerieTemplates';
import { generateThumbnailSvg } from '../lib/vectorEngine';

interface LingerieCatalogViewProps {
  onSelectTemplate: (template: LingerieTemplateDef) => void;
}

export function LingerieCatalogView({ onSelectTemplate }: LingerieCatalogViewProps) {
  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-6">
      <div className="border-b border-[#DCE7E0] pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#143326]">
            Modelagem de lingerie
          </h1>
          <p className="text-sm text-[#3F5A4C]">
            12 bases paramétricas prontas em milímetros reais com margem de costura, piques, dobra e gradação PP–XG.
          </p>
        </div>
        <span className="text-xs text-[#668374]">12 modelos disponíveis</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {LINGERIE_TEMPLATES.map((tpl) => {
          const previewPieces = tpl.buildPieces();
          const thumb = generateThumbnailSvg(previewPieces);
          return (
            <div
              key={tpl.category}
              className="bg-white border border-[#DCE7E0] rounded-2xl overflow-hidden flex flex-col hover:border-[#B89246] transition-colors"
            >
              <div className="h-44 bg-[#F4F7F5] border-b border-[#EBF2EE] flex items-center justify-center p-5">
                {thumb && (
                  <div
                    className="w-full h-full flex items-center justify-center [&>svg]:max-h-full [&>svg]:max-w-full"
                    dangerouslySetInnerHTML={{ __html: thumb }}
                  />
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-[#143326]">{tpl.name}</h2>
                  <p className="text-xs text-[#3F5A4C] leading-relaxed">{tpl.subtitle}</p>
                  <p className="text-[11px] text-[#668374] pt-1">
                    {tpl.fabricSuggestion} · Elasticidade ref.{' '}
                    <span className="font-mono tabular-nums">{tpl.defaultStretch}%</span>
                  </p>
                </div>

                <button
                  onClick={() => onSelectTemplate(tpl)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#143326] text-white text-xs font-semibold hover:bg-[#1B4332] flex items-center justify-center gap-2 cursor-pointer"
                >
                  Abrir base no editor
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { PlanTier } from '../types/pattern';

interface PlansViewProps {
  currentPlan: PlanTier;
  onSelectPlan: (tier: PlanTier) => Promise<void>;
  isSignedIn: boolean;
  onSignIn: () => void;
}

const PLAN_ITEMS: {
  id: PlanTier;
  name: string;
  audience: string;
  priceLabel: string;
  features: string[];
}[] = [
  {
    id: 'free',
    name: 'Plano Gratuito',
    audience: 'Para começar a digitalizar moldes',
    priceLabel: 'R$ 0 / mês',
    features: [
      'Até 3 projetos salvos na nuvem',
      'Digitalização por foto e PDF com calibração',
      'Editor vetorial de nós e curvas Bézier',
      'Exportação básica em PDF A4 escala 1:1',
    ],
  },
  {
    id: 'pro',
    name: 'Plano Profissional',
    audience: 'Para modelistas e ateliês independentes',
    priceLabel: 'R$ 49 / mês',
    features: [
      'Projetos ilimitados com histórico de versões',
      'Gradação anatômica completa (PP–XG + sob medida)',
      'Margem de costura automática e por borda',
      'Exportação em PDF (A4–A1) e SVG em milímetros',
    ],
  },
  {
    id: 'enterprise',
    name: 'Plano Empresarial',
    audience: 'Para confecções e equipes de modelagem',
    priceLabel: 'R$ 129 / mês',
    features: [
      'Todos os recursos do Plano Profissional',
      'Exportação AutoCAD DXF em milímetros ($INSUNITS=4)',
      'Biblioteca ampliada e tabelas ilimitadas',
      'Estrutura preparada para gerenciamento de equipe',
    ],
  },
];

export function PlansView({ currentPlan, onSelectPlan, isSignedIn, onSignIn }: PlansViewProps) {
  const [busy, setBusy] = useState<PlanTier | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const handleChoose = async (tier: PlanTier) => {
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    setBusy(tier);
    setMsg(null);
    try {
      await onSelectPlan(tier);
      setMsg(`Plano atualizado para ${PLAN_ITEMS.find((p) => p.id === tier)?.name}.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-6">
      <div className="border-b border-[#DCE7E0] pb-4">
        <h1 className="font-display text-3xl font-semibold text-[#143326]">
          Planos Juhlianna Modelagem Digital
        </h1>
        <p className="text-sm text-[#3F5A4C]">
          Estrutura pronta para Gratuito, Profissional e Empresarial. Alterne o nível ativo para validar os recursos de cada plano.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        {PLAN_ITEMS.map((item) => {
          const isActive = currentPlan === item.id;
          const isPro = item.id === 'pro';
          return (
            <div
              key={item.id}
              className={`rounded-2xl border p-7 flex flex-col justify-between gap-6 ${
                isPro
                  ? 'bg-[#143326] text-white border-[#143326]'
                  : 'bg-white text-[#143326] border-[#DCE7E0]'
              }`}
            >
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold">{item.name}</h2>
                  <p className={`text-xs mt-1 ${isPro ? 'text-[#DCE7E0]' : 'text-[#668374]'}`}>
                    {item.audience}
                  </p>
                </div>

                <p className="font-mono tabular-nums text-2xl font-semibold">
                  {item.priceLabel}
                </p>

                <ul className="space-y-2.5 text-sm pt-2">
                  {item.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isPro ? 'text-[#DFC382]' : 'text-[#143326]'
                        }`}
                      />
                      <span className={isPro ? 'text-[#EBF2EE]' : 'text-[#3F5A4C]'}>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                onClick={() => handleChoose(item.id)}
                disabled={isActive || busy !== null}
                className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-70 ${
                  isPro
                    ? 'bg-[#B89246] text-[#0D2219] hover:bg-[#C9A45C]'
                    : 'bg-[#143326] text-white hover:bg-[#1B4332]'
                }`}
              >
                {isActive
                  ? 'Plano atual'
                  : busy === item.id
                  ? 'Atualizando...'
                  : `Selecionar ${item.name.replace('Plano ', '')}`}
              </button>
            </div>
          );
        })}
      </div>

      {msg && (
        <p className="text-xs font-medium text-[#143326] bg-[#EBF2EE] border border-[#C3D5CA] rounded-xl px-4 py-3">
          {msg}
        </p>
      )}
    </div>
  );
}

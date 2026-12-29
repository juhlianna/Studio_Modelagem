import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { MeasurementRow, MeasurementTableRecord } from '../types/pattern';
import { DEFAULT_MEASUREMENT_ROWS } from '../lib/lingerieTemplates';
import {
  deleteMeasurementTable,
  listMeasurementTables,
  saveMeasurementTable,
} from '../lib/storage';

interface MeasurementsViewProps {
  isSignedIn: boolean;
  onSignIn: () => void;
}

export function MeasurementsView({ isSignedIn, onSignIn }: MeasurementsViewProps) {
  const [tables, setTables] = useState<MeasurementTableRecord[]>([]);
  const [activeId, setActiveId] = useState<string>('default');
  const [name, setName] = useState('Tabela Feminina — Lingerie Padrão');
  const [description, setDescription] = useState('Medidas corporais em centímetros para base e gradação.');
  const [rows, setRows] = useState<MeasurementRow[]>(DEFAULT_MEASUREMENT_ROWS);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [newSizeLabel, setNewSizeLabel] = useState('');

  useEffect(() => {
    if (!isSignedIn) return;
    listMeasurementTables()
      .then((list) => {
        setTables(list);
        if (list.length > 0) {
          setActiveId(list[0].id);
          setName(list[0].name);
          setDescription(list[0].description);
          setRows(list[0].rows);
        }
      })
      .catch(() => {});
  }, [isSignedIn]);

  const updateCell = (idx: number, field: keyof MeasurementRow, value: string) => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'size') return { ...row, size: value };
        return { ...row, [field]: parseFloat(value) || 0 };
      })
    );
  };

  const addRow = () => {
    const label = newSizeLabel.trim().toUpperCase() || `T${rows.length + 1}`;
    const last = rows[rows.length - 1] ?? {
      size: 'M',
      busto: 90,
      torax: 77,
      cintura: 72,
      quadril: 98,
      gancho: 25,
      alturaCorpo: 42,
    };
    setRows([
      ...rows,
      {
        size: label,
        busto: last.busto + 6,
        torax: last.torax + 5,
        cintura: last.cintura + 6,
        quadril: last.quadril + 6,
        gancho: last.gancho + 1,
        alturaCorpo: last.alturaCorpo + 1,
      },
    ]);
    setNewSizeLabel('');
  };

  const handleSave = async () => {
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const isNew = activeId === 'default';
      const saved = await saveMeasurementTable(
        { id: isNew ? '' : activeId, name, description, unit: 'cm', rows },
        isNew
      );
      setTables((prev) => (isNew ? [saved, ...prev] : prev.map((t) => (t.id === saved.id ? saved : t))));
      setActiveId(saved.id);
      setFeedback('Tabela de medidas salva na sua conta.');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao salvar tabela.');
    } finally {
      setSaving(false);
    }
  };

  const createNewTable = () => {
    setActiveId('default');
    setName('Nova tabela personalizada');
    setDescription('');
    setRows(DEFAULT_MEASUREMENT_ROWS.map((r) => ({ ...r })));
    setFeedback(null);
  };

  const handleDelete = async (id: string) => {
    await deleteMeasurementTable(id);
    const next = tables.filter((t) => t.id !== id);
    setTables(next);
    if (next[0]) {
      setActiveId(next[0].id);
      setName(next[0].name);
      setDescription(next[0].description);
      setRows(next[0].rows);
    } else {
      createNewTable();
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 space-y-6">
      <div className="border-b border-[#DCE7E0] pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#143326]">
            Tabela de medidas corporais
          </h1>
          <p className="text-sm text-[#3F5A4C]">
            Referência em centímetros para modelagem sob medida e gradação de tamanhos (PP–XG e personalizados).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={createNewTable}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE7E0] bg-white text-xs font-medium text-[#143326] hover:bg-[#F4F7F5] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova tabela
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#143326] text-white text-xs font-semibold hover:bg-[#1B4332] disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Salvando...' : isSignedIn ? 'Salvar na conta' : 'Entrar para salvar'}
          </button>
        </div>
      </div>

      {tables.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {tables.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setActiveId(t.id);
                setName(t.name);
                setDescription(t.description);
                setRows(t.rows);
                setFeedback(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                activeId === t.id
                  ? 'bg-[#143326] text-white border-[#143326]'
                  : 'bg-white border-[#DCE7E0] text-[#3F5A4C] hover:border-[#143326]'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white border border-[#DCE7E0] rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#3F5A4C]">Nome da tabela</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DCE7E0] text-sm text-[#143326]"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#3F5A4C]">Descrição</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DCE7E0] text-sm text-[#143326]"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#DCE7E0] text-xs text-[#668374]">
                <th className="py-2.5 pr-3 font-semibold">Tamanho</th>
                <th className="py-2.5 px-2 font-semibold text-right">Busto (cm)</th>
                <th className="py-2.5 px-2 font-semibold text-right">Tórax (cm)</th>
                <th className="py-2.5 px-2 font-semibold text-right">Cintura (cm)</th>
                <th className="py-2.5 px-2 font-semibold text-right">Quadril (cm)</th>
                <th className="py-2.5 px-2 font-semibold text-right">Gancho (cm)</th>
                <th className="py-2.5 px-2 font-semibold text-right">Alt. corpo</th>
                <th className="py-2.5 pl-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBF2EE]">
              {rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-[#F8FAF8]">
                  <td className="py-2 pr-3">
                    <input
                      value={row.size}
                      onChange={(e) => updateCell(idx, 'size', e.target.value)}
                      className="w-20 px-2 py-1 rounded border border-transparent hover:border-[#DCE7E0] focus:border-[#B89246] font-semibold text-[#143326] bg-transparent"
                    />
                  </td>
                  {(['busto', 'torax', 'cintura', 'quadril', 'gancho', 'alturaCorpo'] as (keyof MeasurementRow)[]).map(
                    (field) => (
                      <td key={field} className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.5"
                          value={row[field]}
                          onChange={(e) => updateCell(idx, field, e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums text-right text-[#143326] bg-white"
                        />
                      </td>
                    )
                  )}
                  <td className="py-2 pl-2 text-right">
                    <button
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      disabled={rows.length <= 1}
                      className="p-1.5 rounded text-[#668374] hover:text-[#991B1B] disabled:opacity-20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EBF2EE]">
          <div className="flex items-center gap-2">
            <input
              placeholder="Novo tamanho (ex: EXG)"
              value={newSizeLabel}
              onChange={(e) => setNewSizeLabel(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-[#DCE7E0] text-xs"
            />
            <button
              onClick={addRow}
              className="px-3 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] text-xs font-semibold hover:bg-[#DCE7E0] cursor-pointer"
            >
              Adicionar linha
            </button>
          </div>

          <div className="flex items-center gap-3">
            {activeId !== 'default' && (
              <button
                onClick={() => handleDelete(activeId)}
                className="text-xs text-[#991B1B] hover:underline cursor-pointer"
              >
                Excluir tabela
              </button>
            )}
            {feedback && <span className="text-xs font-medium text-[#143326]">{feedback}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

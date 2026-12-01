import React, { useMemo, useState } from 'react';
import { Search, Shuffle, X, Check } from 'lucide-react';
import {
  EFFECT_CATEGORIES,
  STUDIO_EFFECTS_CATALOG,
  StudioEffectPreset,
} from '../audio/effectsCatalog';
import { EffectCategoryId } from '../audio/types';

interface StudioEffectsBrowserProps {
  activeEffectId: string | null;
  fxEnabled: boolean;
  onApplyEffect: (effect: StudioEffectPreset) => void;
  onClearFx: () => void;
  onToggleFxEnabled: () => void;
}

const PAGE_SIZE = 48;

export const StudioEffectsBrowser: React.FC<StudioEffectsBrowserProps> = ({
  activeEffectId,
  fxEnabled,
  onApplyEffect,
  onClearFx,
  onToggleFxEnabled,
}) => {
  const [category, setCategory] = useState<EffectCategoryId>('all');
  const [query, setQuery] = useState<string>('');
  const [page, setPage] = useState<number>(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STUDIO_EFFECTS_CATALOG.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = useMemo(
    () => filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filtered, safePage]
  );

  const activeEffect = useMemo(
    () => STUDIO_EFFECTS_CATALOG.find((e) => e.id === activeEffectId) ?? null,
    [activeEffectId]
  );

  const handleRandomEffect = () => {
    const pool = filtered.length > 0 ? filtered : STUDIO_EFFECTS_CATALOG;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) onApplyEffect(pick);
  };

  return (
    <section
      id="studio-effects-library"
      className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Studio Effects Library
            </h2>
            <span className="text-xs font-mono text-slate-400">
              {filtered.length.toLocaleString()} of {STUDIO_EFFECTS_CATALOG.length.toLocaleString()} effects
            </span>
          </div>
          {activeEffect ? (
            <div className="text-xs text-amber-400 font-mono">
              Loaded: {activeEffect.id} · {activeEffect.name} ({fxEnabled ? 'Active' : 'Bypassed'})
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Select any processor preset to route through the real-time DSP rack and offline WAV export
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeEffect && (
            <>
              <button
                type="button"
                onClick={onToggleFxEnabled}
                className={`px-3 py-1.5 text-xs font-mono rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  fxEnabled
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-[#080A0F] text-slate-400'
                }`}
              >
                {fxEnabled ? 'FX Active' : 'FX Bypassed'}
              </button>
              <button
                type="button"
                onClick={onClearFx}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded border border-slate-700 bg-[#080A0F] text-slate-300 hover:text-slate-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Clear FX
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleRandomEffect}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-700 bg-[#080A0F] text-slate-200 hover:border-amber-500/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Shuffle className="w-3.5 h-3.5 text-amber-400" />
            Random Effect
          </button>
        </div>
      </div>

      {/* Search & Category Filter Row */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative md:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search 1,850 effects (e.g. 1850, bit, plate)..."
            className="w-full pl-8 pr-8 py-1.5 text-xs rounded border border-slate-700 bg-[#080A0F] text-slate-100 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-amber-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPage(0);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Filter Segmented Controls */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {EFFECT_CATEGORIES.map((cat) => {
            const isSel = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategory(cat.id);
                  setPage(0);
                }}
                className={`px-2.5 py-1.5 text-xs rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isSel
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-[#080A0F] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Effects Grid */}
      {pageItems.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded">
          No studio effects match "{query}". Clear the search or switch category.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {pageItems.map((fx) => {
            const isSelected = activeEffectId === fx.id;
            return (
              <button
                key={fx.id}
                type="button"
                onClick={() => onApplyEffect(fx)}
                className={`p-3 rounded border text-left transition-colors cursor-pointer space-y-1 ${
                  isSelected
                    ? 'border-amber-500/70 bg-amber-500/10'
                    : 'border-slate-800 bg-[#080A0F] hover:border-slate-600 hover:bg-[#101521]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-slate-500">
                    {fx.id} · {fx.categoryLabel}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </div>
                <div className="text-xs font-semibold text-slate-100 truncate">{fx.name}</div>
                <div className="text-[11px] font-mono text-slate-400 truncate">{fx.summary}</div>
              </button>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs font-mono text-slate-400">
          <span>
            Showing {safePage * PAGE_SIZE + 1}–
            {Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-3 py-1 rounded border border-slate-700 bg-[#080A0F] text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span>
              Page {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-3 py-1 rounded border border-slate-700 bg-[#080A0F] text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

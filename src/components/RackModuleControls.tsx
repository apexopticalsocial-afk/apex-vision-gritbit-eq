import React from 'react';
import { RotateCcw } from 'lucide-react';
import { EqBandParams, MasteringParams, StudioFxParams } from '../audio/types';

export type SignalChainTab = 'eq' | 'fx' | 'stereo' | 'dynamics' | 'limiter';

interface RackModuleControlsProps {
  params: MasteringParams;
  activeTab: SignalChainTab;
  selectedBandId: string | null;
  onSelectTab: (tab: SignalChainTab) => void;
  onSelectBand: (id: string) => void;
  onUpdateParams: (patch: Partial<MasteringParams>) => void;
  onUpdateFx: (patch: Partial<StudioFxParams>) => void;
  onUpdateBand: (bandId: string, patch: Partial<EqBandParams>) => void;
  onResetAll: () => void;
}

interface SliderRowProps {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
  disabled?: boolean;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
  disabled,
}) => (
  <div className={`space-y-1.5 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <span className="font-mono text-slate-200">{valueText}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="studio-slider w-full"
    />
  </div>
);

export const RackModuleControls: React.FC<RackModuleControlsProps> = ({
  params,
  activeTab,
  selectedBandId,
  onSelectTab,
  onSelectBand,
  onUpdateParams,
  onUpdateFx,
  onUpdateBand,
  onResetAll,
}) => {
  const tabs: { id: SignalChainTab; label: string }[] = [
    { id: 'eq', label: 'EQ' },
    { id: 'fx', label: 'FX Rack' },
    { id: 'stereo', label: 'M/S' },
    { id: 'dynamics', label: 'Comp' },
    { id: 'limiter', label: 'Limit' },
  ];

  const activeBand =
    params.eqBands.find((b) => b.id === selectedBandId) ?? params.eqBands[0];
  const fx = params.fx;

  return (
    <div className="flex flex-col h-full bg-[#0E121B] border border-slate-800/90 rounded-lg overflow-hidden">
      {/* Module Selector Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/90">
        <span className="text-xs font-semibold text-slate-200 tracking-wide">
          Signal Chain
        </span>
        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Reset parameters to neutral"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {/* Segmented Module Tabs */}
      <div className="grid grid-cols-5 gap-1 p-1.5 bg-[#080A0F] border-b border-slate-800/90">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`px-1.5 py-2 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-slate-800 text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Module Controls Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'eq' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">5-Band Parametric EQ</span>
              <button
                type="button"
                onClick={() => onUpdateParams({ eqEnabled: !params.eqEnabled })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                  params.eqEnabled
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
                }`}
              >
                {params.eqEnabled ? 'Active' : 'Bypassed'}
              </button>
            </div>

            {/* Band Selector Matrix */}
            <div className="grid grid-cols-5 gap-1">
              {params.eqBands.map((band, idx) => {
                const isSel = activeBand.id === band.id;
                return (
                  <button
                    key={band.id}
                    type="button"
                    onClick={() => onSelectBand(band.id)}
                    className={`flex flex-col items-center py-2 px-1 rounded border text-center transition-colors cursor-pointer ${
                      isSel
                        ? 'border-amber-500/60 bg-amber-500/10 text-slate-100'
                        : 'border-slate-800 bg-[#080A0F] text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <span className="text-[10px] font-mono text-amber-400">0{idx + 1}</span>
                    <span className="text-[11px] font-medium truncate w-full">{band.label}</span>
                    <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                      {band.gain >= 0 ? '+' : ''}
                      {band.gain.toFixed(1)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Band Detailed Controls */}
            <div className="space-y-3.5 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">
                  {activeBand.label} ({activeBand.type})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBand(activeBand.id, { enabled: !activeBand.enabled })
                  }
                  className="text-xs font-mono text-slate-400 hover:text-amber-300 cursor-pointer"
                >
                  {activeBand.enabled ? 'Band On' : 'Band Off'}
                </button>
              </div>

              <SliderRow
                label="Frequency"
                valueText={
                  activeBand.frequency >= 1000
                    ? `${(activeBand.frequency / 1000).toFixed(2)} kHz`
                    : `${Math.round(activeBand.frequency)} Hz`
                }
                min={30}
                max={16000}
                step={5}
                value={activeBand.frequency}
                disabled={!params.eqEnabled || !activeBand.enabled}
                onChange={(v) => onUpdateBand(activeBand.id, { frequency: v })}
              />

              <SliderRow
                label="Gain"
                valueText={`${activeBand.gain >= 0 ? '+' : ''}${activeBand.gain.toFixed(1)} dB`}
                min={-12}
                max={12}
                step={0.1}
                value={activeBand.gain}
                disabled={!params.eqEnabled || !activeBand.enabled}
                onChange={(v) => onUpdateBand(activeBand.id, { gain: v })}
              />

              <SliderRow
                label="Resonance (Q)"
                valueText={activeBand.q.toFixed(2)}
                min={0.4}
                max={4.0}
                step={0.05}
                value={activeBand.q}
                disabled={!params.eqEnabled || !activeBand.enabled}
                onChange={(v) => onUpdateBand(activeBand.id, { q: v })}
              />
            </div>

            {/* Input Trim & Sub-Sonic Rumble HPF */}
            <div className="space-y-3.5 pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Input & Sub-Sonic HPF</span>
                <button
                  type="button"
                  onClick={() => onUpdateParams({ hpfEnabled: !params.hpfEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    params.hpfEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {params.hpfEnabled ? 'HPF On' : 'HPF Off'}
                </button>
              </div>

              <SliderRow
                label="High-Pass Cutoff"
                valueText={`${Math.round(params.hpfFreq)} Hz`}
                min={18}
                max={60}
                step={1}
                value={params.hpfFreq}
                disabled={!params.hpfEnabled}
                onChange={(v) => onUpdateParams({ hpfFreq: v })}
              />

              <SliderRow
                label="Input Trim"
                valueText={`${params.inputGainDb >= 0 ? '+' : ''}${params.inputGainDb.toFixed(1)} dB`}
                min={-9}
                max={6}
                step={0.1}
                value={params.inputGainDb}
                onChange={(v) => onUpdateParams({ inputGainDb: v })}
              />
            </div>
          </div>
        )}

        {activeTab === 'fx' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">GritBit Studio FX Rack</span>
              <button
                type="button"
                onClick={() => onUpdateFx({ enabled: !fx.enabled })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                  fx.enabled
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
                }`}
              >
                {fx.enabled ? 'Rack On' : 'Rack Off'}
              </button>
            </div>

            {fx.activeEffectName && (
              <div className="text-[11px] font-mono text-amber-400 truncate">
                Preset: {fx.activeEffectName}
              </div>
            )}

            {/* 1. Grit & Bitcrusher */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Grit & Bitcrusher</span>
                <button
                  type="button"
                  onClick={() => onUpdateFx({ enabled: true, gritEnabled: !fx.gritEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    fx.enabled && fx.gritEnabled
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {fx.gritEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <SliderRow
                label="Bit Depth"
                valueText={`${fx.bitDepth} bit`}
                min={3}
                max={16}
                step={1}
                value={fx.bitDepth}
                disabled={!fx.enabled || !fx.gritEnabled}
                onChange={(v) => onUpdateFx({ bitDepth: v })}
              />
              <SliderRow
                label="Clock Downsample"
                valueText={`${fx.downsample}x`}
                min={1}
                max={14}
                step={1}
                value={fx.downsample}
                disabled={!fx.enabled || !fx.gritEnabled}
                onChange={(v) => onUpdateFx({ downsample: v })}
              />
              <SliderRow
                label="Grit Drive / Mix"
                valueText={`${fx.gritDrive}% · ${fx.gritMix}%`}
                min={0}
                max={100}
                step={1}
                value={fx.gritMix}
                disabled={!fx.enabled || !fx.gritEnabled}
                onChange={(v) => onUpdateFx({ gritMix: v })}
              />
            </div>

            {/* 2. 1850 Vintage Horn & Flutter */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">1850 Acoustic Horn</span>
                <button
                  type="button"
                  onClick={() => onUpdateFx({ enabled: true, vintageEnabled: !fx.vintageEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    fx.enabled && fx.vintageEnabled
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {fx.vintageEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <SliderRow
                label="Horn Cutoff"
                valueText={`${fx.vintageToneHz} Hz`}
                min={900}
                max={12000}
                step={100}
                value={fx.vintageToneHz}
                disabled={!fx.enabled || !fx.vintageEnabled}
                onChange={(v) => onUpdateFx({ vintageToneHz: v })}
              />
              <SliderRow
                label="Mechanical Flutter"
                valueText={`${fx.vintageFlutter}%`}
                min={0}
                max={100}
                step={1}
                value={fx.vintageFlutter}
                disabled={!fx.enabled || !fx.vintageEnabled}
                onChange={(v) => onUpdateFx({ vintageFlutter: v })}
              />
              <SliderRow
                label="Vintage Mix"
                valueText={`${fx.vintageMix}%`}
                min={0}
                max={100}
                step={1}
                value={fx.vintageMix}
                disabled={!fx.enabled || !fx.vintageEnabled}
                onChange={(v) => onUpdateFx({ vintageMix: v })}
              />
            </div>

            {/* 3. Studio Reverb */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Studio Reverb</span>
                <button
                  type="button"
                  onClick={() => onUpdateFx({ enabled: true, reverbEnabled: !fx.reverbEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    fx.enabled && fx.reverbEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {fx.reverbEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <SliderRow
                label="Decay Time"
                valueText={`${fx.reverbDecaySec.toFixed(1)}s`}
                min={0.3}
                max={5.0}
                step={0.1}
                value={fx.reverbDecaySec}
                disabled={!fx.enabled || !fx.reverbEnabled}
                onChange={(v) => onUpdateFx({ reverbDecaySec: v })}
              />
              <SliderRow
                label="Reverb Mix"
                valueText={`${fx.reverbMix}%`}
                min={0}
                max={75}
                step={1}
                value={fx.reverbMix}
                disabled={!fx.enabled || !fx.reverbEnabled}
                onChange={(v) => onUpdateFx({ reverbMix: v })}
              />
            </div>

            {/* 4. Stereo Ping-Pong Delay */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Ping-Pong Delay</span>
                <button
                  type="button"
                  onClick={() => onUpdateFx({ enabled: true, delayEnabled: !fx.delayEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    fx.enabled && fx.delayEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {fx.delayEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <SliderRow
                label="Delay Time"
                valueText={`${Math.round(fx.delayTimeMs)} ms`}
                min={45}
                max={650}
                step={5}
                value={fx.delayTimeMs}
                disabled={!fx.enabled || !fx.delayEnabled}
                onChange={(v) => onUpdateFx({ delayTimeMs: v })}
              />
              <SliderRow
                label="Delay Mix"
                valueText={`${fx.delayMix}%`}
                min={0}
                max={65}
                step={1}
                value={fx.delayMix}
                disabled={!fx.enabled || !fx.delayEnabled}
                onChange={(v) => onUpdateFx({ delayMix: v })}
              />
            </div>

            {/* 5. Stereo Modulation */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Stereo Chorus / Mod</span>
                <button
                  type="button"
                  onClick={() => onUpdateFx({ enabled: true, modEnabled: !fx.modEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    fx.enabled && fx.modEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {fx.modEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <SliderRow
                label="LFO Rate"
                valueText={`${fx.modRateHz.toFixed(1)} Hz`}
                min={0.2}
                max={6.0}
                step={0.1}
                value={fx.modRateHz}
                disabled={!fx.enabled || !fx.modEnabled}
                onChange={(v) => onUpdateFx({ modRateHz: v })}
              />
              <SliderRow
                label="Chorus Mix"
                valueText={`${fx.modMix}%`}
                min={0}
                max={80}
                step={1}
                value={fx.modMix}
                disabled={!fx.enabled || !fx.modEnabled}
                onChange={(v) => onUpdateFx({ modMix: v })}
              />
            </div>
          </div>
        )}

        {activeTab === 'stereo' && (
          <div className="space-y-6">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Harmonic Saturation</span>
                <button
                  type="button"
                  onClick={() => onUpdateParams({ warmthEnabled: !params.warmthEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                    params.warmthEnabled
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400'
                  }`}
                >
                  {params.warmthEnabled ? 'Active' : 'Bypassed'}
                </button>
              </div>

              <SliderRow
                label="Analog Tube Drive"
                valueText={`${Math.round(params.warmthDrive)}%`}
                min={0}
                max={100}
                step={1}
                value={params.warmthDrive}
                disabled={!params.warmthEnabled}
                onChange={(v) => onUpdateParams({ warmthDrive: v })}
              />
              <p className="text-[11px] text-slate-400 leading-relaxed">
                4x oversampled asymmetric waveshaping adds even-order warmth and transient density.
              </p>
            </div>

            <div className="space-y-3.5 pt-4 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Mid / Side Imager</span>
                <button
                  type="button"
                  onClick={() => onUpdateParams({ imagerEnabled: !params.imagerEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                    params.imagerEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400'
                  }`}
                >
                  {params.imagerEnabled ? 'Active' : 'Bypassed'}
                </button>
              </div>

              <SliderRow
                label="Stereo Width"
                valueText={`${Math.round(params.stereoWidth * 100)}%`}
                min={0.5}
                max={1.6}
                step={0.02}
                value={params.stereoWidth}
                disabled={!params.imagerEnabled}
                onChange={(v) => onUpdateParams({ stereoWidth: v })}
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-300">Mono Bass Crossover</span>
                <button
                  type="button"
                  onClick={() => onUpdateParams({ monoBassEnabled: !params.monoBassEnabled })}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                    params.monoBassEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {params.monoBassEnabled ? 'Locked Mono' : 'Full Stereo'}
                </button>
              </div>

              <SliderRow
                label="Crossover Frequency"
                valueText={`${Math.round(params.monoBassFreq)} Hz`}
                min={60}
                max={180}
                step={5}
                value={params.monoBassFreq}
                disabled={!params.imagerEnabled || !params.monoBassEnabled}
                onChange={(v) => onUpdateParams({ monoBassFreq: v })}
              />
            </div>
          </div>
        )}

        {activeTab === 'dynamics' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">Bus Glue Compressor</span>
              <button
                type="button"
                onClick={() => onUpdateParams({ compEnabled: !params.compEnabled })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                  params.compEnabled
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
                }`}
              >
                {params.compEnabled ? 'Active' : 'Bypassed'}
              </button>
            </div>

            <SliderRow
              label="Threshold"
              valueText={`${params.compThreshold.toFixed(1)} dB`}
              min={-34}
              max={0}
              step={0.5}
              value={params.compThreshold}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compThreshold: v })}
            />

            <SliderRow
              label="Ratio"
              valueText={`${params.compRatio.toFixed(1)} : 1`}
              min={1.2}
              max={8.0}
              step={0.1}
              value={params.compRatio}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compRatio: v })}
            />

            <SliderRow
              label="Attack"
              valueText={`${Math.round(params.compAttackMs)} ms`}
              min={2}
              max={60}
              step={1}
              value={params.compAttackMs}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compAttackMs: v })}
            />

            <SliderRow
              label="Release"
              valueText={`${Math.round(params.compReleaseMs)} ms`}
              min={40}
              max={400}
              step={5}
              value={params.compReleaseMs}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compReleaseMs: v })}
            />

            <SliderRow
              label="Makeup Gain"
              valueText={`+${params.compMakeupDb.toFixed(1)} dB`}
              min={0}
              max={10}
              step={0.1}
              value={params.compMakeupDb}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compMakeupDb: v })}
            />

            <SliderRow
              label="Parallel Mix"
              valueText={`${Math.round(params.compMix)}%`}
              min={0}
              max={100}
              step={1}
              value={params.compMix}
              disabled={!params.compEnabled}
              onChange={(v) => onUpdateParams({ compMix: v })}
            />
          </div>
        )}

        {activeTab === 'limiter' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">True-Peak Brickwall Limiter</span>
              <button
                type="button"
                onClick={() => onUpdateParams({ limiterEnabled: !params.limiterEnabled })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                  params.limiterEnabled
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
                }`}
              >
                {params.limiterEnabled ? 'Active' : 'Bypassed'}
              </button>
            </div>

            <SliderRow
              label="Input Drive"
              valueText={`+${params.limiterDriveDb.toFixed(1)} dB`}
              min={0}
              max={16}
              step={0.1}
              value={params.limiterDriveDb}
              disabled={!params.limiterEnabled}
              onChange={(v) => onUpdateParams({ limiterDriveDb: v })}
            />

            <SliderRow
              label="Output Ceiling"
              valueText={`${params.limiterCeilingDb.toFixed(1)} dBTP`}
              min={-2.5}
              max={-0.1}
              step={0.1}
              value={params.limiterCeilingDb}
              disabled={!params.limiterEnabled}
              onChange={(v) => onUpdateParams({ limiterCeilingDb: v })}
            />

            <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-800/80">
              4x oversampled soft-knee safety clipper prevents inter-sample clipping above your ceiling during AAC/MP3 transcoding.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

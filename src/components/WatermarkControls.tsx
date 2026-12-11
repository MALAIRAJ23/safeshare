import type { WatermarkConfig } from '../types/safeshare';

interface WatermarkControlsProps {
  config: WatermarkConfig;
  onChange: (next: WatermarkConfig) => void;
  defaultText: string;
}

const WATERMARK_TEXT_PRESETS = [
  'For KYC only',
  'Shared only for verification',
  'Do not copy',
] as const;

const COLOR_PRESETS = [
  { label: 'Dark Slate', value: '#0f172a' },
  { label: 'Crimson', value: '#dc2626' },
  { label: 'Royal Blue', value: '#2563eb' },
  { label: 'Amber', value: '#d97706' },
  { label: 'White', value: '#ffffff' },
] as const;

export function WatermarkControls({
  config,
  onChange,
  defaultText,
}: WatermarkControlsProps) {
  const update = <K extends keyof WatermarkConfig>(key: K, value: WatermarkConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <section className="glass-panel rounded-2xl p-4 sm:p-5" aria-labelledby="watermark-heading">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="watermark-heading" className="text-sm font-semibold text-white">
          Diagonal Watermark
        </h2>
        {config.text !== defaultText && (
          <button
            type="button"
            onClick={() => update('text', defaultText)}
            className="inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs font-medium text-sky-400 transition hover:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:min-h-[32px]"
          >
            Reset text
          </button>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="watermark-text" className="mb-1.5 block text-xs font-medium text-slate-300">
            Watermark Text
          </label>
          <input
            id="watermark-text"
            type="text"
            maxLength={80}
            value={config.text}
            onChange={(e) => update('text', e.target.value)}
            placeholder={defaultText}
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white placeholder-slate-500 transition focus:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          />

          <div className="mt-2.5">
            <span
              id="watermark-presets-label"
              className="mb-1.5 block text-[11px] font-medium text-slate-400"
            >
              Quick presets
            </span>
            <div
              role="group"
              aria-labelledby="watermark-presets-label"
              className="flex flex-wrap gap-2"
            >
              {WATERMARK_TEXT_PRESETS.map((preset) => {
                const selected = config.text === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => update('text', preset)}
                    className={`inline-flex min-h-[44px] items-center rounded-full border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:min-h-[38px] ${
                      selected
                        ? 'border-sky-400/60 bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35'
                        : 'border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-xs">
            <label htmlFor="watermark-opacity" className="font-medium text-slate-300">
              Opacity
            </label>
            <span className="tabular-nums text-slate-400">
              {Math.round(config.opacity * 100)}%
            </span>
          </div>
          <input
            id="watermark-opacity"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(config.opacity * 100)}
            aria-valuetext={`${Math.round(config.opacity * 100)} percent`}
            onChange={(e) => update('opacity', Number(e.target.value) / 100)}
            className="h-11 w-full cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:h-8"
          />
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-xs">
            <label htmlFor="watermark-angle" className="font-medium text-slate-300">
              Angle
            </label>
            <span className="tabular-nums text-slate-400">{config.angle}°</span>
          </div>
          <input
            id="watermark-angle"
            type="range"
            min={-60}
            max={60}
            step={1}
            value={config.angle}
            aria-valuetext={`${config.angle} degrees`}
            onChange={(e) => update('angle', Number(e.target.value))}
            className="h-11 w-full cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:h-8"
          />
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-xs">
            <label htmlFor="watermark-size" className="font-medium text-slate-300">
              Text Size
            </label>
            <span className="tabular-nums text-slate-400">{config.size}</span>
          </div>
          <input
            id="watermark-size"
            type="range"
            min={14}
            max={64}
            step={1}
            value={config.size}
            aria-valuetext={`${config.size}`}
            onChange={(e) => update('size', Number(e.target.value))}
            className="h-11 w-full cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:h-8"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span id="watermark-color-label" className="font-medium text-slate-300">
              Color
            </span>
            <span className="font-mono text-[11px] uppercase text-slate-400">{config.color}</span>
          </div>
          <div
            role="group"
            aria-labelledby="watermark-color-label"
            className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          >
            {COLOR_PRESETS.map((preset) => {
              const selected = config.color.toLowerCase() === preset.value.toLowerCase();
              return (
                <button
                  key={preset.value}
                  type="button"
                  title={preset.label}
                  aria-label={`Set watermark color to ${preset.label}`}
                  aria-pressed={selected}
                  onClick={() => update('color', preset.value)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  <span
                    aria-hidden="true"
                    className={`h-7 w-7 rounded-full border transition ${
                      selected
                        ? 'scale-110 border-sky-400 ring-2 ring-sky-400/40'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.value }}
                  />
                </button>
              );
            })}
            <label
              title="Custom color"
              className="relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/70 px-3 text-xs text-slate-300 transition hover:border-white/30 focus-within:ring-2 focus-within:ring-sky-400 sm:min-h-[36px]"
            >
              <span>Custom</span>
              <input
                type="color"
                aria-label="Custom watermark color"
                value={config.color}
                onChange={(e) => update('color', e.target.value)}
                className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0 focus:outline-none"
              />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}

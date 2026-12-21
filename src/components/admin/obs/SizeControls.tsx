import { Minus, Plus, RotateCcw } from 'lucide-react';
import { OBS_SIZES, SIZE_MAX, SIZE_MIN, type ObsSizeId } from '@/obs/types';
import { clampSize } from '@/obs/state';
import { useObsStore } from '@/obs/useObsStore';
import { SectionCard } from '@/components/admin/fields';
import { cn } from '@/lib/utils';

const STEP = 0.05;

/** Size of each element of the overlay. Each one grows or shrinks from its own corner, so it never moves. */
export function SizeControls() {
  const sizes = useObsStore((s) => s.state.sizes);
  const update = useObsStore((s) => s.update);
  const set = (id: ObsSizeId, v: number) => update((s) => ({ ...s, sizes: { ...s.sizes, [id]: clampSize(v) } }));
  const allDefault = OBS_SIZES.every((x) => sizes[x.id] === 1);
  const resetAll = () => update((s) => ({ ...s, sizes: Object.fromEntries(OBS_SIZES.map((x) => [x.id, 1])) as typeof s.sizes }));

  return (
    <SectionCard
      title="Mida dels elements"
      actions={
        <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={resetAll} disabled={allDefault}>
          <RotateCcw size={14} /> Tot al 100%
        </button>
      }
    >
      <p className="mb-4 text-xs text-slate-400">
        Cada element creix o s’encongeix des del seu racó, sense moure’s del lloc. El que hi ha a sota o al costat s’aparta sol. Clica el percentatge per tornar-lo al 100%.
      </p>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {OBS_SIZES.map((x) => {
          const v = sizes[x.id];
          const changed = v !== 1;
          return (
            <div key={x.id} title={x.hint}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`obs-size-${x.id}`} className="truncate text-sm font-bold text-white">
                  {x.label}
                </label>
                <span className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`${x.label}: més petit`}
                    onClick={() => set(x.id, v - STEP)}
                    disabled={v <= SIZE_MIN}
                    className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-slate-300 transition hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-30"
                  >
                    <Minus size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={`${x.label}: torna al 100%`}
                    onClick={() => set(x.id, 1)}
                    className={cn('w-12 rounded-md text-center text-sm font-black tabular-nums transition hover:bg-white/5', changed ? 'text-amber-300' : 'text-slate-400')}
                  >
                    {Math.round(v * 100)}%
                  </button>
                  <button
                    type="button"
                    aria-label={`${x.label}: més gran`}
                    onClick={() => set(x.id, v + STEP)}
                    disabled={v >= SIZE_MAX}
                    className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-slate-300 transition hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-30"
                  >
                    <Plus size={12} />
                  </button>
                </span>
              </div>
              <input
                id={`obs-size-${x.id}`}
                type="range"
                min={SIZE_MIN}
                max={SIZE_MAX}
                step={STEP}
                value={v}
                onChange={(e) => set(x.id, Number(e.target.value))}
                className="mt-1.5 w-full accent-amber-400"
              />
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}

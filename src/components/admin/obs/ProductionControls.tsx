import { useState } from 'react';
import { Clapperboard, Loader2, Sparkles, TriangleAlert } from 'lucide-react';
import { SectionCard } from '@/components/admin/fields';
import { Toggle } from '@/components/admin/obs/Toggle';
import type { useObsActions } from '@/components/admin/obs/useObsActions';
import { useScenes } from '@/components/admin/obs/useScenes';
import { cn } from '@/lib/utils';

type Actions = ReturnType<typeof useObsActions>;

/** OBS scenes, switched behind the logo transition. */
export function ProductionControls({ actions }: { actions: Actions }) {
  const { exec, execOn, scenes, current, goScene: switchScene } = useScenes(actions);
  const [withTransition, setWithTransition] = useState(true);

  const goScene = (scene: string) => switchScene(scene, withTransition);

  return (
    <SectionCard
      title="Realització"
      actions={
        <span className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-black uppercase tracking-wider', execOn ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-slate-400')}>
          {exec?.busy ? <Loader2 size={12} className="animate-spin" /> : <span className={cn('h-2 w-2 rounded-full', execOn ? 'bg-emerald-400' : 'bg-slate-500')} />}
          {exec?.busy ?? (execOn ? 'La capa controla OBS' : 'Capa sense control d’OBS')}
        </span>
      }
    >
      {!execOn && (
        <div className="mb-4 flex gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] p-3 text-xs leading-relaxed text-amber-100">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-amber-300" />
          <span>
            Per fer transicions i posar els vídeos del dau des de qualsevol dispositiu (també el mòbil), la capa d’OBS ha de poder controlar OBS: a l’ordinador d’OBS, connecta OBS a
            <strong> «Connexió amb OBS»</strong> i prem <strong>«Afegeix la capa a l’escena actual»</strong> (o copia l’enllaç amb control). {exec?.error && <em className="block text-amber-300">OBS diu: {exec.error}</em>}
          </span>
        </div>
      )}

      {/* Scenes */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="label !mb-0 flex items-center gap-1.5">
          <Clapperboard size={12} /> Escenes
        </p>
        <div className="flex items-center gap-3">
          <Toggle small checked={withTransition} onChange={setWithTransition} label="Amb la transició del logo" />
          <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={actions.sting}>
            <Sparkles size={13} /> Només transició
          </button>
        </div>
      </div>
      {scenes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-xs text-slate-500">Quan OBS estigui connectat hi veuràs les escenes.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {scenes.map((name) => (
            <button
              key={name}
              onClick={() => goScene(name)}
              className={cn('truncate rounded-xl border px-3 py-2.5 text-left text-sm font-bold transition', current === name ? 'border-red-500 bg-red-500/15 text-white shadow-red' : 'border-white/10 text-slate-300 hover:border-amber-400/50')}
            >
              {current === name && <span className="mr-1.5 inline-block h-2 w-2 animate-pulse-live rounded-full bg-red-500" />}
              {name}
            </button>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

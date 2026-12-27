import { useState } from 'react';
import { ChevronDown, Coffee, Flag, Hourglass, Mic, Play, Settings2, Timer, type LucideIcon } from 'lucide-react';
import type { ObsState } from '@/obs/types';
import { SCREEN_DEFAULTS, pauseClock, summaryEvents } from '@/obs/state';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useObsStore } from '@/obs/useObsStore';
import { useUiStore } from '@/store/useUiStore';
import { SectionCard } from '@/components/admin/fields';
import { Toggle } from '@/components/admin/obs/Toggle';
import { useMusic, useScenes } from '@/components/admin/obs/useScenes';
import { autoNotify } from '@/components/admin/obs/autoNotify';
import type { useObsActions } from '@/components/admin/obs/useObsActions';
import { cn, uid } from '@/lib/utils';
import { VIDEO_LEAD_MS, halftimeItems, kickoffItem, totalSeconds } from '@/lib/videos';

type Actions = ReturnType<typeof useObsActions>;

interface Situation {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  color: string;
}

export const SITUATIONS: Situation[] = [
  { id: 'prepartit', label: 'Prepartit', hint: 'Pantalla «Comencem aviat» i barra inferior', icon: Hourglass, color: '#38BDF8' },
  { id: 'partit', label: 'Partit', hint: 'Marcador en pantalla, fora pantalles (des de Prepartit, amb la intro del directe si l’has triada)', icon: Play, color: '#22C55E' },
  { id: 'temps-mort', label: 'Temps mort', hint: 'Atura el rellotge i deixa el marcador en pantalla', icon: Timer, color: '#F59E0B' },
  { id: 'descans', label: 'Descans', hint: 'Pantalla de descans (i els vídeos del descans automàtic, si està activat)', icon: Coffee, color: '#A855F7' },
  { id: 'entrevista', label: 'Entrevista', hint: 'Treu el marcador i posa el rètol d’entrevista', icon: Mic, color: '#EF4444' },
  { id: 'final', label: 'Final', hint: 'Atura el rellotge i posa el resultat final amb els golejadors a la pantalla', icon: Flag, color: '#FBBF24' },
];

/** One tap per moment of the match: changes the OBS scene (with the logo transition) and sets the graphics. */
export function SituationsControls({ actions }: { actions: Actions }) {
  const sit = useObsStore((s) => s.state.situations);
  const toast = useUiStore((s) => s.toast);
  const { scenes, current, goScene, canSwitch } = useScenes(actions);
  const music = useMusic(actions);
  const [config, setConfig] = useState(false);

  const setSit = (patch: Partial<ObsState['situations']>) => actions.update((s) => ({ ...s, situations: { ...s.situations, ...patch } }));

  const apply = (x: Situation) => {
    const now = Date.now();
    const st = useObsStore.getState().state;
    if (x.id === 'descans' && st.scoreboard.period !== 'DESC') actions.setPeriod('DESC');
    if (x.id === 'final' && st.scoreboard.period !== 'FINAL') actions.setPeriod('FINAL');
    if (x.id === 'partit' && st.scoreboard.period === 'DESC') actions.setPeriod('2T');

    actions.update((s) => {
      const hidden = { main: { ...s.main, visible: false }, interview: { ...s.interview, visible: false }, screen: { ...s.screen, visible: false } };
      // Any new situation stops a video on air; «Descans» may start the half-time videos.
      const base: ObsState = { ...s, ...hidden, situations: { ...s.situations, active: x.id }, videos: { ...s.videos, playing: null } };
      switch (x.id) {
        case 'prepartit':
          return {
            ...base,
            scoreboard: { ...s.scoreboard, visible: false },
            ticker: { ...s.ticker, visible: s.ticker.items.some((t) => t.trim()) },
            screen: { ...s.screen, visible: true, kind: 'starting', title: SCREEN_DEFAULTS.starting.title, subtitle: SCREEN_DEFAULTS.starting.subtitle },
          };
        case 'partit': {
          // From «Prepartit», the live intro (if chosen) plays first, over the match scene.
          const intro = s.situations.active === 'prepartit' ? kickoffItem(s.videos) : null;
          return {
            ...base,
            scoreboard: { ...s.scoreboard, visible: true },
            lower: { ...s.lower, visible: false },
            videos: { ...s.videos, playing: intro ? { id: uid('play'), at: now + VIDEO_LEAD_MS, items: [intro] } : null },
          };
        }
        case 'temps-mort':
          return { ...base, scoreboard: { ...s.scoreboard, visible: true, clock: pauseClock(s.scoreboard.clock, now) } };
        case 'descans': {
          const items = halftimeItems(s.videos);
          return {
            ...base,
            screen: { ...s.screen, visible: true, kind: 'halftime', title: SCREEN_DEFAULTS.halftime.title, subtitle: SCREEN_DEFAULTS.halftime.subtitle },
            videos: { ...s.videos, playing: items.length ? { id: uid('play'), at: now + VIDEO_LEAD_MS, items } : null },
          };
        }
        case 'entrevista':
          return { ...base, scoreboard: { ...s.scoreboard, visible: false }, lower: { ...s.lower, visible: false }, interview: { ...s.interview, visible: !!s.interview.name.trim(), id: uid('iv') } };
        case 'final': {
          // The final result, with scorers and cards of the match loaded on the scoreboard, big on screen.
          const sb = s.scoreboard;
          const linked = sb.matchId ? useLeagueStore.getState().matches.find((m) => m.id === sb.matchId) : undefined;
          const summary =
            sb.home && sb.away
              ? { visible: true, id: uid('g'), at: now, hideAt: null, graphic: { kind: 'summary' as const, title: 'Final', home: sb.home, away: sb.away, homeScore: sb.homeScore, awayScore: sb.awayScore, events: linked ? summaryEvents(linked) : [] } }
              : base.main;
          return { ...base, main: summary, scoreboard: { ...sb, visible: true, clock: pauseClock(sb.clock, now) } };
        }
        default:
          return base;
      }
    });

    // Music on before the match, at half-time and at the end; off while playing or talking.
    // At half-time with videos, the music waits until they are over (it would sound on top of them).
    const breakItems = x.id === 'descans' ? halftimeItems(st.videos) : [];
    if (st.music.auto && music.canControl) {
      const want = x.id === 'prepartit' || (x.id === 'descans' && !breakItems.length) || x.id === 'final';
      if (want !== st.music.on) music.setOn(want).catch((e: unknown) => toast(e instanceof Error ? e.message : 'Música: error.', 'error'));
      if (breakItems.length) {
        const playId = useObsStore.getState().state.videos.playing?.id;
        window.setTimeout(() => {
          const now2 = useObsStore.getState().state;
          if (now2.situations.active === 'descans' && now2.videos.playing?.id === playId) music.setOn(true).catch(() => {});
        }, VIDEO_LEAD_MS + totalSeconds(breakItems) * 1000 + 500);
      }
    }
    if (breakItems.length) toast(`Descans: sonen ${breakItems.length} ${breakItems.length === 1 ? 'vídeo' : 'vídeos'} i després la pantalla de descans.`, 'info');
    if (x.id === 'prepartit' && st.situations.active !== 'prepartit') autoNotify('start', useObsStore.getState().state);
    if (x.id === 'final' && st.situations.active !== 'final') autoNotify('final', useObsStore.getState().state);
    if (x.id === 'final' && (!st.scoreboard.home || !st.scoreboard.away)) toast('Tria els dos equips al marcador perquè surti el resultat final.', 'info');
    if (x.id === 'entrevista' && !st.interview.name.trim()) toast('Escriu qui parla a «Mode entrevista» i el rètol sortirà.', 'info');
    const scene = sit.scenes[x.id];
    if (scene && canSwitch) goScene(scene, sit.transition);
    else if (sit.transition) actions.sting();
  };

  return (
    <SectionCard
      title="Situacions del partit"
      actions={<Toggle small checked={sit.transition} onChange={(v) => setSit({ transition: v })} label="Amb la transició del logo" />}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {SITUATIONS.map((x) => {
          const on = sit.active === x.id;
          const scene = sit.scenes[x.id];
          return (
            <button
              key={x.id}
              onClick={() => apply(x)}
              title={x.hint}
              className={cn('relative flex min-h-[96px] flex-col items-start justify-between gap-2 overflow-hidden rounded-2xl border p-3 text-left transition active:scale-[0.98]', on ? 'shadow-glow' : 'border-white/10 hover:border-white/30')}
              style={{ borderColor: on ? x.color : undefined, background: `linear-gradient(150deg, ${x.color}${on ? '55' : '22'}, rgba(8,11,17,.6) 70%)` }}
            >
              <span className="flex w-full items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: x.color }}>
                  <x.icon size={19} color="#0b0f17" strokeWidth={2.6} />
                </span>
                {on && <span className="h-2.5 w-2.5 animate-pulse-live rounded-full bg-red-500" />}
              </span>
              <span>
                <span className="block font-display text-lg font-black uppercase leading-none text-white">{x.label}</span>
                <span className={cn('mt-1 block truncate text-[10px] font-bold uppercase tracking-wider', scene ? (current === scene ? 'text-red-300' : 'text-slate-400') : 'text-slate-600')}>
                  {scene ? `🎬 ${scene}` : 'Sense escena'}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-500">Cada botó canvia l’escena d’OBS amb la transició del logo i posa els gràfics que toquen (marcador, pantalla, entrevista…).</p>

      <button className="mt-4 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-white" onClick={() => setConfig((v) => !v)}>
        <ChevronDown size={14} className={cn('transition', config && 'rotate-180')} /> <Settings2 size={13} /> Escena d’OBS de cada situació
      </button>
      {config && (
        <div className="mt-3 space-y-2">
          {scenes.length === 0 && <p className="text-xs text-amber-200">Connecta OBS per triar les escenes de la llista (o escriu-ne el nom exacte).</p>}
          {SITUATIONS.map((x) => (
            <label key={x.id} className="grid grid-cols-[110px_1fr] items-center gap-2 text-sm font-bold text-slate-300">
              {x.label}
              {scenes.length > 0 ? (
                <select className="input !py-2" value={sit.scenes[x.id] ?? ''} onChange={(e) => setSit({ scenes: { ...sit.scenes, [x.id]: e.target.value } })}>
                  <option value="">— No canviïs d’escena —</option>
                  {[...new Set([...scenes, ...(sit.scenes[x.id] ? [sit.scenes[x.id]] : [])])].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="input !py-2" value={sit.scenes[x.id] ?? ''} onChange={(e) => setSit({ scenes: { ...sit.scenes, [x.id]: e.target.value } })} placeholder="Nom de l’escena d’OBS" />
              )}
            </label>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

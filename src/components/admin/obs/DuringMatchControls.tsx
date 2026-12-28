import { useMemo, useState } from 'react';
import { EyeOff, Send } from 'lucide-react';
import type { ObsNoteTone } from '@/obs/types';
import { NOTE_ICONS, NOTE_TONES } from '@/obs/notes';
import { buildNoteOptions, type NoteContent } from '@/obs/noteData';
import { useObsStore } from '@/obs/useObsStore';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { useNow } from '@/hooks/useNow';
import { SectionCard } from '@/components/admin/fields';
import type { useObsActions } from '@/components/admin/obs/useObsActions';
import { cn, uid } from '@/lib/utils';

type Actions = ReturnType<typeof useObsActions>;

const DURATIONS = [
  [8, '8 s'],
  [12, '12 s'],
  [20, '20 s'],
  [0, 'Manual'],
] as const;

const TONE_RING: Record<ObsNoteTone, string> = {
  gold: 'border-amber-400/40 hover:border-amber-400',
  red: 'border-red-500/40 hover:border-red-500',
  blue: 'border-blue-500/40 hover:border-blue-500',
  green: 'border-emerald-500/40 hover:border-emerald-500',
};

const TONE_TEXT: Record<ObsNoteTone, string> = { gold: 'text-amber-300', red: 'text-red-400', blue: 'text-blue-400', green: 'text-emerald-400' };

/** Icons offered for a custom notice (the stats ones keep theirs). */
const CUSTOM_ICONS = ['megaphone', 'play', 'timer', 'flame', 'heart', 'users', 'party', 'trophy', 'goal'];

/** «Durant el partit»: small stats notices under the scoreboard (scorers, top scorer, MVP king, next match…), one tap each. */
export function DuringMatchControls({ actions }: { actions: Actions }) {
  const note = useObsStore((s) => s.state.note);
  const sb = useObsStore((s) => s.state.scoreboard);
  const matches = useLeagueStore((s) => s.matches);
  const teams = useLeagueStore((s) => s.teams);
  const players = useLeagueStore((s) => s.players);
  const toast = useUiStore((s) => s.toast);
  const now = useNow(1000);

  const [seconds, setSeconds] = useState(12);
  const [custom, setCustom] = useState<NoteContent>({ icon: 'megaphone', title: '', text: '', tone: 'gold' });

  const options = useMemo(() => buildNoteOptions({ sb, matches, teams, players }), [sb, matches, teams, players]);

  const onAir = note.visible && !!note.title.trim() && (!note.hideAt || now < note.hideAt);
  const left = onAir && note.hideAt ? Math.max(0, Math.ceil((note.hideAt - now) / 1000)) : null;

  const show = (n: NoteContent) => {
    if (!n.title.trim()) return toast('Escriu el text gran de l’avís.', 'error');
    actions.update((s) => ({ ...s, note: { visible: true, id: uid('n'), ...n, title: n.title.trim(), text: n.text.trim(), hideAt: seconds > 0 ? Date.now() + seconds * 1000 : null } }));
  };
  const hide = () => actions.update((s) => ({ ...s, note: { ...s.note, visible: false } }));

  return (
    <SectionCard
      title="Durant el partit"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            S’amaga
            <select className="input !w-auto !py-1.5" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {DURATIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <button className="btn-danger !py-2" disabled={!onAir} onClick={hide}>
            <EyeOff size={15} /> Amaga
          </button>
        </div>
      }
    >
      <p className="mb-3 text-xs text-slate-400">Detalls petits sota el marcador, amb les dades de la lliga al moment. Toca’n un i surt a l’instant; s’amaga sol al temps triat. No treu la votació ni la carta en joc.</p>

      {onAir && (
        <p className="mb-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-white">
          <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest">En antena</span>
          <span className="min-w-0 flex-1 truncate font-bold">{note.title}</span>
          {left !== null && <span className="shrink-0 tabular-nums text-xs text-slate-400">{left} s</span>}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2" data-note-options>
        {options.map((o) => {
          const Icon = NOTE_ICONS[o.icon];
          const live = onAir && !!o.note && note.title === o.note.title && note.text === o.note.text;
          return (
            <button
              key={o.id}
              type="button"
              disabled={!o.note}
              title={o.hint}
              onClick={() => o.note && show(o.note)}
              className={cn('flex items-center gap-2 rounded-xl border bg-white/[0.03] px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40', TONE_RING[o.tone], live && 'bg-white/10 ring-1 ring-white/40')}
            >
              <Icon size={17} className={cn('shrink-0', TONE_TEXT[o.tone])} />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-bold text-white">{o.label}</span>
                <span className="block truncate text-[11px] text-slate-500">{o.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Anything else */}
      <div className="mt-4 space-y-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
        <p className="text-[11px] font-black uppercase tracking-widest text-slate-500">Avís personalitzat</p>
        <input className="input !py-2" value={custom.title} maxLength={60} onChange={(e) => setCustom((c) => ({ ...c, title: e.target.value }))} placeholder="Text gran (p. ex. Rècord de gols!)" aria-label="Text gran de l’avís" />
        <input className="input !py-2" value={custom.text} maxLength={90} onChange={(e) => setCustom((c) => ({ ...c, text: e.target.value }))} placeholder="Línia petita (opcional)" aria-label="Línia petita de l’avís" />
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={!custom.icon} onClick={() => setCustom((c) => ({ ...c, icon: '' }))} className={cn('rounded-lg border px-2 py-1.5 text-[11px] font-bold transition', !custom.icon ? 'border-amber-400 text-amber-200' : 'border-white/10 text-slate-500 hover:text-white')}>
            Sense icona
          </button>
          {CUSTOM_ICONS.map((id) => {
            const Icon = NOTE_ICONS[id];
            return (
              <button key={id} type="button" aria-label={`Icona ${id}`} aria-pressed={custom.icon === id} onClick={() => setCustom((c) => ({ ...c, icon: id }))} className={cn('grid h-8 w-8 place-items-center rounded-lg border transition', custom.icon === id ? 'border-amber-400 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-400 hover:text-white')}>
                <Icon size={15} />
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {NOTE_TONES.map((t) => (
            <button key={t.id} type="button" aria-label={`Color ${t.label}`} aria-pressed={custom.tone === t.id} onClick={() => setCustom((c) => ({ ...c, tone: t.id }))} className={cn('h-7 w-7 rounded-full border-2 transition', custom.tone === t.id ? 'scale-110 border-white' : 'border-transparent opacity-70 hover:opacity-100')} style={{ background: t.swatch }} />
          ))}
          <button type="button" className="btn-gold ml-auto !py-2" disabled={!custom.title.trim()} onClick={() => show({ ...custom, items: undefined })}>
            <Send size={15} /> Mostra
          </button>
        </div>
      </div>
    </SectionCard>
  );
}

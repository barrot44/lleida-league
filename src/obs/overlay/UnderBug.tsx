import { motion } from 'framer-motion';
import { BellRing, Crown, Smartphone, Star, Target } from 'lucide-react';
import type { ObsNote, ObsNoteItem, ObsNoteTone, ObsStripItem } from '@/obs/types';
import { NOTE_ICONS } from '@/obs/notes';
import { isPrediction, ranked, useTally, type MvpPoll } from '@/lib/mvp';
import { CandidateMark } from '@/components/vote/CandidateMark';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { QrCode } from '@/components/ui/QrCode';
import { POSITION_LABEL } from '@/config/site';
import { EASE_OUT, FitLine, GOLD_GRADIENT, PANEL_BG, alpha, goldText } from '@/obs/overlay/kit';
import { dorsalLabel } from '@/lib/utils';

/** Same width as the scoreboard above it, so both read as one block. */
export const STRIP_W = 834;

const shell = {
  initial: { y: -24, opacity: 0, clipPath: 'inset(0 0 100% 0)' },
  animate: { y: 0, opacity: 1, clipPath: 'inset(0 0 0% 0)', transition: { duration: 0.5, ease: EASE_OUT } },
  exit: { y: -16, opacity: 0, transition: { duration: 0.3 } },
};

type PollItem = Extract<ObsStripItem, { kind: 'poll' }>;
type PlayerItem = Extract<ObsStripItem, { kind: 'player' }>;
type AppItem = Extract<ObsStripItem, { kind: 'app' }>;

function PollStrip({ it }: { it: PollItem }) {
  const tally = useTally(it.pollId, 2500);
  const poll: MvpPoll = { id: it.pollId, matchId: null, title: it.title, candidates: it.candidates, status: it.closed ? 'closed' : 'open', createdAt: '' };
  const { rows: all, total } = ranked(poll, tally);
  const prediction = isPrediction(poll);
  // Predictions keep the order of the answers; the MVP vote shows the top 4.
  const rows = prediction ? [...all].sort((a, b) => a.i - b.i) : all.slice(0, 4);
  const leader = all[0] && all[0].votes > 0 ? all[0].c.id : null;
  return (
    <div className="flex overflow-hidden rounded-2xl border border-amber-400/30" style={{ width: STRIP_W, background: PANEL_BG, boxShadow: '0 18px 50px -12px rgba(0,0,0,.85)' }}>
      <div className="min-w-0 flex-1 px-5 py-4">
        <p className="flex items-center gap-3 leading-none">
          <span className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[15px] font-black uppercase tracking-[0.2em] text-slate-950" style={{ background: GOLD_GRADIENT }}>
            {prediction ? <Target size={15} /> : <Crown size={15} />} {it.closed ? 'Resultat' : prediction ? 'Porra' : 'Vota l’MVP'}
          </span>
          <span className="truncate text-[26px] font-black uppercase text-white">{it.title}</span>
          <span className="ml-auto shrink-0 text-[16px] font-bold uppercase tracking-[0.18em] text-slate-400">
            {total} {total === 1 ? 'vot' : 'vots'}
          </span>
        </p>
        <ul className="mt-3 space-y-2">
          {rows.map((r) => {
            const win = it.closed && r.c.id === leader;
            const color = r.c.primaryColor;
            return (
              <li key={r.c.id} className="flex items-center gap-3">
                <CandidateMark c={r.c} size={34} />
                <span className="w-[210px] shrink-0 truncate text-[22px] font-black uppercase leading-none text-white">
                  {win && <Crown size={18} className="mr-1 inline -translate-y-0.5 text-amber-300" />}
                  {r.c.option ? r.c.name : r.c.nickname || r.c.name}
                </span>
                <span className="relative h-[14px] min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
                  <motion.span
                    className="absolute inset-y-0 left-0 rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${r.pct}%` }}
                    transition={{ duration: 0.8, ease: EASE_OUT }}
                    style={{ background: win ? GOLD_GRADIENT : `linear-gradient(90deg, ${alpha(color, 0.75)}, ${color})`, boxShadow: `0 0 14px ${alpha(win ? '#FBBF24' : color, 0.7)}` }}
                  />
                </span>
                <span className="digital w-[78px] shrink-0 text-right text-[30px] leading-none" style={win || r.c.id === leader ? goldText : { color: '#fff' }}>
                  {r.pct}%
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {!it.closed && (
        <div className="flex w-[150px] shrink-0 flex-col items-center justify-center gap-1.5 border-l border-white/10 bg-white/[0.04] px-3">
          <span className="rounded-lg bg-white p-1.5">
            <QrCode value={it.voteUrl} size={104} border={1} />
          </span>
          <span className="flex items-center gap-1 text-[13px] font-black uppercase tracking-[0.14em] text-amber-300">
            <Smartphone size={13} /> Vota
          </span>
          <span className="text-center text-[11px] font-bold leading-tight text-slate-300">o amb l’enllaç de la descripció del directe</span>
        </div>
      )}
    </div>
  );
}

function PlayerStrip({ it }: { it: PlayerItem }) {
  const p = it.player;
  const color = it.team.primaryColor;
  const stats: [string, number][] = [
    ['Partits', it.stats.matchesPlayed],
    ['Victòries', it.stats.won ?? 0],
    ['Gols', it.stats.goals],
    ['MVP', it.stats.mvpAwards],
  ];
  return (
    <div className="overflow-hidden rounded-2xl border border-amber-400/30" style={{ width: STRIP_W, background: `linear-gradient(90deg, ${alpha(color, 0.45)}, rgba(8,11,17,.95) 45%)`, boxShadow: '0 18px 50px -12px rgba(0,0,0,.85)' }}>
      <div className="flex items-center gap-5 px-5 py-4">
        <span className="relative shrink-0 rounded-full p-[4px]" style={{ background: GOLD_GRADIENT }}>
          <PlayerAvatar player={p} team={it.team} size={104} />
          <span className="absolute -bottom-1 -right-1 grid h-9 w-9 place-items-center rounded-full bg-slate-950 font-display text-[18px] font-black text-amber-300 ring-2 ring-amber-400">{dorsalLabel(p.dorsal)}</span>
        </span>
        <div className="min-w-0 flex-1 leading-none">
          <p className="flex items-center gap-2 text-[16px] font-black uppercase tracking-[0.24em] text-amber-300">
            <Star size={15} fill="currentColor" /> {it.title}
          </p>
          <p className="mt-2 truncate text-[46px] font-black uppercase leading-[0.95] text-white">{p.nickname || p.name}</p>
          <p className="mt-2 flex items-center gap-2 text-[18px] font-bold uppercase tracking-[0.14em] text-slate-300">
            <TeamCrest team={it.team} size={22} /> {it.team.shortName} · {POSITION_LABEL[p.position]}
            {it.matchLine && <span className="truncate normal-case tracking-normal text-amber-200">· {it.matchLine.replace(/^En aquest partit: /, '')}</span>}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {stats.map(([label, v]) => (
            <span key={label} className="flex w-[66px] flex-col items-center rounded-xl bg-black/40 py-2">
              <span className="digital text-[32px] leading-none text-white">{v}</span>
              <span className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Invitation to switch on the phone alerts: app icon, the message and a QR to the live page. */
function AppStrip({ it }: { it: AppItem }) {
  return (
    <div className="flex items-center overflow-hidden rounded-2xl border border-amber-400/30" style={{ width: STRIP_W, background: PANEL_BG, boxShadow: '0 18px 50px -12px rgba(0,0,0,.85)' }}>
      <div className="flex min-w-0 flex-1 items-center gap-5 px-5 py-4">
        <span className="relative shrink-0">
          <img src="/icons/icon-192.png" alt="" className="h-[92px] w-[92px] rounded-[22px] border border-white/15 object-cover" />
          <motion.span
            className="absolute -right-2.5 -top-2.5 grid h-10 w-10 place-items-center rounded-full text-slate-950 ring-4 ring-[#080b11]"
            style={{ background: GOLD_GRADIENT }}
            animate={{ rotate: [0, -16, 14, -10, 8, 0] }}
            transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 1.6 }}
          >
            <BellRing size={20} strokeWidth={2.6} />
          </motion.span>
        </span>
        <div className="min-w-0 flex-1 leading-none">
          <p className="flex items-center gap-2 text-[15px] font-black uppercase tracking-[0.24em] text-amber-300">
            <Smartphone size={15} /> L’app de la Lleida League
          </p>
          <p className="mt-2 text-[38px] font-black uppercase leading-[0.95]" style={goldText}>
            {it.title}
          </p>
          {it.text && <p className="mt-2 text-[19px] font-semibold leading-snug text-slate-200">{it.text}</p>}
        </div>
      </div>
      <div className="flex w-[150px] shrink-0 flex-col items-center justify-center gap-1.5 self-stretch border-l border-white/10 bg-white/[0.04] px-3 py-3">
        <span className="rounded-lg bg-white p-1.5">
          <QrCode value={it.url} size={104} border={1} />
        </span>
        <span className="text-[13px] font-black uppercase tracking-[0.14em] text-amber-300">Escaneja</span>
      </div>
    </div>
  );
}

/** Compact graphic under the scoreboard. */
export function UnderBug({ item }: { item: ObsStripItem }) {
  return <motion.div {...shell}>{item.kind === 'poll' ? <PollStrip it={item} /> : item.kind === 'app' ? <AppStrip it={item} /> : <PlayerStrip it={item} />}</motion.div>;
}

const NOTE_TONE: Record<ObsNoteTone, { bg: string; border: string; fg: string }> = {
  gold: { bg: GOLD_GRADIENT, border: 'rgba(251,191,36,.45)', fg: '#0b0f19' },
  red: { bg: 'linear-gradient(135deg, #f87171 0%, #dc2626 100%)', border: 'rgba(239,68,68,.55)', fg: '#ffffff' },
  blue: { bg: 'linear-gradient(135deg, #60a5fa 0%, #2563eb 100%)', border: 'rgba(59,130,246,.55)', fg: '#ffffff' },
  green: { bg: 'linear-gradient(135deg, #34d399 0%, #059669 100%)', border: 'rgba(16,185,129,.55)', fg: '#ffffff' },
};

const FORM: Record<'W' | 'D' | 'L', { letter: string; bg: string }> = {
  W: { letter: 'V', bg: '#10b981' },
  D: { letter: 'E', bg: '#64748b' },
  L: { letter: 'D', bg: '#ef4444' },
};

/** Inside width of a notice: the strip minus its borders and side padding. */
const NOTE_INNER = STRIP_W - 2 - 40;
const ICON_W = 78;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** A face (or a crest) with a name and a figure in gold. */
function NoteChip({ it, width }: { it: ObsNoteItem; width: number }) {
  const nameMax = width - 20 - 54 - 10;
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border-l-4 bg-white/[0.05] px-2.5 py-2" style={{ borderColor: it.team.primaryColor }}>
      <span className="grid h-[54px] w-[54px] shrink-0 place-items-center">{it.player ? <PlayerAvatar player={it.player} team={it.team} size={54} /> : <TeamCrest team={it.team} size={44} />}</span>
      <div className="min-w-0 leading-none">
        <p className="text-[22px] font-black uppercase text-white">
          <FitLine text={it.label} fallback={it.player ? firstName(it.label) : it.team.shortName} max={nameMax} />
        </p>
        {it.value && (
          <p className="mt-1 text-[17px] font-bold" style={goldText}>
            <FitLine text={it.value} max={nameMax} />
          </p>
        )}
        {it.form && it.form.length > 0 && (
          <span className="mt-1.5 flex gap-1">
            {it.form.map((f, i) => (
              <span key={i} className="grid h-[24px] w-[24px] place-items-center rounded-md text-[14px] font-black text-white" style={{ background: FORM[f].bg }}>
                {FORM[f].letter}
              </span>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** Small notice from «Durant el partit»: an icon block, a big title, an optional line and, for stats, faces or crests. */
export function NoteBug({ note }: { note: ObsNote }) {
  const tone = NOTE_TONE[note.tone] ?? NOTE_TONE.gold;
  const Icon = NOTE_ICONS[note.icon] as (typeof NOTE_ICONS)[string] | undefined;
  const inner = NOTE_INNER - (Icon ? ICON_W : 0);
  const items = note.items ?? [];
  const cols = Math.min(items.length, 3);
  const chipW = cols ? (inner - 12 * (cols - 1)) / cols : 0;
  return (
    <motion.div {...shell}>
      <div className="flex items-stretch overflow-hidden rounded-2xl border" style={{ width: items.length ? STRIP_W : undefined, maxWidth: STRIP_W, borderColor: tone.border, background: PANEL_BG, boxShadow: '0 18px 50px -12px rgba(0,0,0,.85)' }}>
        {Icon && (
          <span className="grid shrink-0 place-items-center" style={{ width: ICON_W, background: tone.bg, color: tone.fg }}>
            <Icon size={40} strokeWidth={2.4} />
          </span>
        )}
        <div className="min-w-0 flex-1 px-5 py-3 font-display leading-none">
          <p className={items.length ? 'text-[32px] font-black uppercase text-white' : 'text-[36px] font-black uppercase text-white'}>
            <FitLine text={note.title} max={inner} />
          </p>
          {note.text && (
            <p className="mt-1.5 text-[20px] font-bold text-slate-300">
              <FitLine text={note.text} max={inner} />
            </p>
          )}
          {items.length > 0 && (
            <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {items.map((it, i) => (
                <NoteChip key={i} it={it} width={chipW} />
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

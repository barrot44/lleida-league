import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarClock } from 'lucide-react';
import type { Bracket, Match, Team } from '@/types';
import { STAGES, bracketView, type SideView, type TieView } from '@/lib/bracket';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { cn, formatDateShort } from '@/lib/utils';

/** Final phase of a competition: a bracket tree on wide screens, one round at a time on phones. */

const CARD_H = 124;
const GAP_Y = 22;
const COL_W = 258;
const GAP_X = 60;
const HEAD = 44;

function when(v: TieView) {
  const date = v.match?.date ?? v.tie.date;
  const time = v.match?.time ?? v.tie.time;
  return [date ? formatDateShort(date) : '', time ?? ''].filter(Boolean).join(' · ');
}

function TeamRow({ side, teams, score, state, seedTag }: { side: SideView; teams: Map<string, Team>; score: number | null; state: 'win' | 'lose' | 'none'; seedTag?: string }) {
  const team = side.teamId ? teams.get(side.teamId) : undefined;
  return (
    <div className={cn('flex h-[38px] items-center gap-2.5 rounded-xl px-2.5 transition', state === 'win' && 'bg-amber-400/[0.12]', state === 'lose' && 'opacity-45')}>
      {team ? (
        <TeamCrest team={team} size={26} className="shrink-0" />
      ) : (
        <span className="grid h-[29px] w-[26px] shrink-0 place-items-center rounded-lg border border-dashed border-white/20 text-[10px] font-black text-slate-500">?</span>
      )}
      <span className="min-w-0 flex-1 leading-tight">
        {team ? (
          <span className={cn('block truncate text-[14px] font-bold', state === 'win' ? 'text-amber-200' : 'text-white')}>{team.name}</span>
        ) : (
          <span className="block truncate text-[13px] font-semibold italic text-slate-500">{side.source}</span>
        )}
        {team && seedTag && <span className="block truncate text-[10px] font-bold uppercase tracking-wider text-slate-500">{seedTag}</span>}
      </span>
      {score !== null && <span className={cn('w-6 shrink-0 text-right font-display text-xl font-black tabular-nums', state === 'win' ? 'text-amber-300' : 'text-slate-300')}>{score}</span>}
    </div>
  );
}

function TieCard({ v, teams, className }: { v: TieView; teams: Map<string, Team>; className?: string }) {
  const m = v.match;
  const started = m && m.status !== 'scheduled';
  const hs = started ? m.homeScore : null;
  const as = started ? m.awayScore : null;
  const done = !!v.winnerId;
  const state = (id: string | null) => (!done || !id ? 'none' : id === v.winnerId ? 'win' : 'lose');
  // «1r classificat» under the team while it comes from the table.
  const tag = (s: SideView, kind: string) => (kind === 'seed' ? `${s.source}${s.provisional ? ' · provisional' : ''}` : undefined);
  const date = when(v);
  return (
    <div className={cn('rounded-2xl border bg-pitch-900/80 p-1.5 shadow-card backdrop-blur', m?.status === 'live' ? 'border-red-500/50' : done ? 'border-amber-400/25' : 'border-white/10', className)} style={{ height: CARD_H }}>
      <div className="flex h-[30px] items-center justify-between gap-2 px-2.5 text-[10px] font-black uppercase tracking-widest">
        <span className="text-amber-300">{v.code}</span>
        {m?.status === 'live' ? (
          <span className="inline-flex items-center gap-1.5 text-red-300">
            <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-red-500" /> En directe
          </span>
        ) : v.tie.penaltyWinner && done && hs === as ? (
          <span className="text-slate-400">Penals {v.tie.penalties || ''}</span>
        ) : m?.status === 'finished' ? (
          <span className="text-emerald-300">Final</span>
        ) : (
          <span className="inline-flex items-center gap-1 truncate text-slate-500">
            {date && <CalendarClock size={11} />} {date || 'Per programar'}
          </span>
        )}
      </div>
      <TeamRow side={v.home} teams={teams} score={hs} state={state(v.home.teamId)} seedTag={tag(v.home, v.tie.home.kind)} />
      <div className="mt-1">
        <TeamRow side={v.away} teams={teams} score={as} state={state(v.away.teamId)} seedTag={tag(v.away, v.tie.away.kind)} />
      </div>
    </div>
  );
}

interface Placed {
  v: TieView;
  x: number;
  y: number;
}

/** Positions of the cards: the first round stacked, every later tie centred on the ties that feed it. */
function layout(rounds: { stage: string; ties: TieView[] }[]) {
  const placed = new Map<string, Placed>();
  const unit = CARD_H + GAP_Y;
  rounds.forEach((r, col) => {
    const x = col * (COL_W + GAP_X);
    const wanted = r.ties.map((v, i) => {
      const feeders = [v.tie.home, v.tie.away].flatMap((s) => (s.kind === 'winner' && placed.get(s.tieId) ? [placed.get(s.tieId)!.y] : []));
      return { v, y: feeders.length ? feeders.reduce((a, b) => a + b, 0) / feeders.length : i * unit, i };
    });
    wanted.sort((a, b) => a.y - b.y || a.i - b.i);
    let floor = -Infinity;
    for (const w of wanted) {
      const y = Math.max(w.y, floor);
      placed.set(w.v.tie.id, { v: w.v, x, y });
      floor = y + unit;
    }
  });
  return placed;
}

export function BracketBoard({ bracket, teams, matches }: { bracket: Bracket; teams: Team[]; matches: Match[] }) {
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const view = useMemo(() => bracketView(bracket, teams, matches), [bracket, teams, matches]);
  const main = view.rounds.filter((r) => r.round.stage !== 'third');
  const third = view.rounds.find((r) => r.round.stage === 'third');
  const [tab, setTab] = useState(() => {
    // Phones open on the round being played.
    const i = view.rounds.findIndex((r) => r.ties.some((t) => !t.winnerId));
    return view.rounds[Math.max(0, i)]?.round.id ?? '';
  });

  const placed = useMemo(() => layout(main.map((r) => ({ stage: r.round.stage, ties: r.ties }))), [main]);
  const all = [...placed.values()];
  const finalPos = all.find((p) => p.v.round.stage === 'final');
  const thirdY = third && finalPos ? finalPos.y + CARD_H + 70 : 0;
  const height = Math.max(CARD_H, ...all.map((p) => p.y + CARD_H), third ? thirdY + CARD_H : 0);
  const width = main.length * COL_W + Math.max(0, main.length - 1) * GAP_X;
  const mid = (p: Placed) => p.y + CARD_H / 2 + 15;

  if (!view.rounds.length) return null;

  return (
    <div className="space-y-5">
      {!view.leagueOver && (
        <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-400">
          La fase de lliga encara es juga: els equips que surten per posició són <span className="font-bold text-slate-200">provisionals</span> i canvien amb la classificació.
        </p>
      )}

      {/* Wide screens: the whole tree */}
      <div className="hidden overflow-x-auto pb-2 md:block">
        <div className="relative mx-auto" style={{ width, height: height + HEAD }}>
          {main.map((r, col) => (
            <p key={r.round.id} className="absolute top-0 text-center text-xs font-black uppercase tracking-[0.22em] text-slate-400" style={{ left: col * (COL_W + GAP_X), width: COL_W }}>
              {STAGES[r.round.stage].label}
            </p>
          ))}
          <svg className="pointer-events-none absolute left-0" style={{ top: HEAD }} width={width} height={height} aria-hidden>
            {all.flatMap((p) =>
              (['home', 'away'] as const).flatMap((s) => {
                const src = p.v.tie[s];
                const from = src.kind === 'winner' ? placed.get(src.tieId) : undefined;
                if (!from) return [];
                const x1 = from.x + COL_W;
                const y1 = mid(from);
                const x2 = p.x;
                const y2 = p.y + 30 + (s === 'home' ? 19 : 61);
                const xm = x1 + GAP_X / 2;
                const lit = !!from.v.winnerId;
                return [<path key={`${p.v.tie.id}-${s}`} d={`M${x1} ${y1} H${xm} V${y2} H${x2}`} fill="none" stroke={lit ? 'rgba(251,191,36,.55)' : 'rgba(255,255,255,.14)'} strokeWidth={2} strokeLinejoin="round" />];
              }),
            )}
          </svg>
          {all.map((p) => (
            <motion.div key={p.v.tie.id} className="absolute" style={{ left: p.x, top: HEAD + p.y, width: COL_W }} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, delay: (p.x / (COL_W + GAP_X)) * 0.08 }}>
              <TieCard v={p.v} teams={teamMap} className={p.v.round.stage === 'final' ? 'ring-1 ring-amber-400/40' : undefined} />
            </motion.div>
          ))}
          {third && finalPos && third.ties[0] && (
            <div className="absolute" style={{ left: finalPos.x, top: HEAD + thirdY - 26, width: COL_W }}>
              <p className="mb-2 text-center text-xs font-black uppercase tracking-[0.22em] text-slate-400">{STAGES.third.label}</p>
              <TieCard v={third.ties[0]} teams={teamMap} />
            </div>
          )}
        </div>
      </div>

      {/* Phones: one round at a time */}
      <div className="md:hidden">
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
          {view.rounds.map((r) => (
            <button key={r.round.id} role="tab" aria-selected={tab === r.round.id} onClick={() => setTab(r.round.id)} className={cn('shrink-0 rounded-full border px-4 py-2 text-xs font-black uppercase tracking-widest transition', tab === r.round.id ? 'border-amber-400 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-400')}>
              {STAGES[r.round.stage].short}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          {(view.rounds.find((r) => r.round.id === tab) ?? view.rounds[0]).ties.map((v) => (
            <TieCard key={v.tie.id} v={v} teams={teamMap} />
          ))}
        </div>
      </div>
    </div>
  );
}

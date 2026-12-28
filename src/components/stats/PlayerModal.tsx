import { useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, Loader2 } from 'lucide-react';
import { POSITION_LABEL } from '@/config/site';
import { Modal } from '@/components/ui/Modal';
import { LeagueCard } from '@/components/cards/LeagueCard';
import { editionOf } from '@/lib/cardArt';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { useLeagueView } from '@/hooks/useLeagueView';
import { decimal, dorsalLabel, formatDay } from '@/lib/utils';
import type { Player, Team } from '@/types';
import type { Edition } from '@/lib/cardArt';
import { teamResults } from '@/lib/standings';
import { roundShort } from '@/lib/bracket';

/** Result of the team in a match: Victòria, Empat, Derrota. */
const RESULT_LABEL = { W: 'V', D: 'E', L: 'D' } as const;
const RESULT_TITLE = { W: 'Victòria', D: 'Empat', L: 'Derrota' } as const;
const RESULT_COLOR = { W: '#10B981', D: '#64748B', L: '#EF4444' } as const;

/** Renders a large copy of the card off-screen and saves it as a PNG. */
function CardDownload({ player, team, edition }: { player: Player; team?: Team; edition: Edition }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const toast = useUiStore((s) => s.toast);

  const save = async () => {
    if (!ref.current) return;
    setBusy(true);
    try {
      const { toPng } = await import('html-to-image');
      await toPng(ref.current, { pixelRatio: 1 }).catch(() => undefined);
      const url = await toPng(ref.current, { pixelRatio: 1, cacheBust: true });
      const a = document.createElement('a');
      a.href = url;
      a.download = `carta-${player.name.toLowerCase().replace(/\s+/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Carta descarregada!');
    } catch {
      toast('No s’ha pogut generar la imatge (alguna foto externa pot bloquejar-ho).', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="btn-ghost !py-2 text-xs" onClick={() => void save()} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Descarrega la carta
      </button>
      <div aria-hidden className="pointer-events-none fixed -left-[5000px] top-0">
        <div ref={ref} data-artwork="true" className="p-10" style={{ background: 'transparent' }}>
          <LeagueCard player={player} team={team} edition={edition} size={640} tilt={false} />
        </div>
      </div>
    </>
  );
}

export function PlayerModal({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const player = useLeagueStore((s) => s.players.find((p) => p.id === id));
  const teamCategory = useLeagueStore((s) => s.teams.find((t) => t.id === player?.teamId)?.category);
  const view = useLeagueView(teamCategory ?? 'senior');
  const openModal = useUiStore((s) => s.openModal);

  const info = useMemo(() => {
    if (!player) return null;
    const ranking = [...view.catPlayers].sort((a, b) => b.stats.goals - a.stats.goals || b.stats.mvpAwards - a.stats.mvpAwards || a.name.localeCompare(b.name, 'es'));
    const rank = ranking.findIndex((p) => p.id === player.id) + 1;
    // Last matches of the player's team, with what the player did in each.
    const appearances = teamResults(player.teamId, view.catMatches)
      .slice(-5)
      .reverse()
      .map(({ match: m, result }) => {
        const mine = (t: string) => m.events.filter((e) => e.type === t && e.playerId === player.id).length;
        return { match: m, result, goals: mine('goal'), yellows: mine('yellow_card'), reds: mine('red_card'), mvp: m.mvpPlayerId === player.id };
      });
    return { rank, appearances };
  }, [player, view]);

  if (!player || !info) return null;
  const team = view.teamMap.get(player.teamId);
  const edition = editionOf(player, view.catPlayers);
  const s = player.stats;
  const perGame = s.matchesPlayed > 0 ? decimal(s.goals / s.matchesPlayed, 2) : '0,00';

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title={`Fitxa de ${player.name}`} hideHeader size="lg">
      <div className="grid gap-8 p-6 pt-12 sm:p-8 sm:pt-10 md:grid-cols-[auto_1fr]">
        <div className="mx-auto flex flex-col items-center gap-3">
          <LeagueCard player={player} team={team} edition={edition} size={280} flippable />
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">Toca la carta per girar-la</p>
          <CardDownload player={player} team={team} edition={edition} />
        </div>

        <div className="min-w-0 space-y-6">
          <div>
            {team && (
              <button onClick={() => openModal({ kind: 'team', id: team.id })} className="group inline-flex items-center gap-2 text-sm font-bold text-slate-300 transition hover:text-amber-300">
                <TeamCrest team={team} size={26} /> {team.name} <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
              </button>
            )}
            <h2 className="mt-2 text-4xl leading-none sm:text-5xl">{player.name}</h2>
            <p className="mt-2 text-sm uppercase tracking-widest text-slate-400">
              {POSITION_LABEL[player.position]} · Dorsal {dorsalLabel(player.dorsal)}
              {player.nickname ? ` · “${player.nickname}”` : ''}
            </p>
          </div>

          <dl className="grid grid-cols-4 gap-2">
            {[
              ['Jugats', s.matchesPlayed],
              ['Guanyats', s.won],
              ['Empatats', s.drawn],
              ['Perduts', s.lost],
              ['Gols', s.goals],
              ['MVPs', s.mvpAwards],
              ['Grogues', s.yellowCards],
              ['Vermelles', s.redCards],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white/10 bg-white/[0.04] py-3 text-center">
                <dd className="digital text-3xl text-white">{v}</dd>
                <dt className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{k}</dt>
              </div>
            ))}
          </dl>

          <p className="text-sm text-slate-400">
            Mitjana de <strong className="text-amber-300">{perGame}</strong> gols per partit · Lloc <strong className="text-amber-300">#{info.rank}</strong> a la llista de golejadors.
          </p>

          <div>
            <h3 className="mb-3 text-lg">Darrers partits</h3>
            {info.appearances.length === 0 ? (
              <p className="text-sm text-slate-400">Encara no ha jugat cap partit.</p>
            ) : (
              <ul className="space-y-2">
                {info.appearances.map(({ match, result, goals, yellows, reds, mvp }) => (
                  <li key={match.id}>
                    <button
                      onClick={() => openModal({ kind: 'match', id: match.id })}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-left text-sm transition hover:border-amber-400/40"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate text-slate-300">
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-[10px] font-black text-white" style={{ background: RESULT_COLOR[result] }} title={RESULT_TITLE[result]}>
                          {RESULT_LABEL[result]}
                        </span>
                        {roundShort(match)} · {view.teamMap.get(match.homeTeamId)?.shortName} {match.homeScore}-{match.awayScore} {view.teamMap.get(match.awayTeamId)?.shortName}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
                        {goals > 0 && <span className="text-white">⚽ {goals}</span>}
                        {yellows > 0 && <span>{'🟨'.repeat(yellows)}</span>}
                        {reds > 0 && <span>🟥</span>}
                        {mvp && <span className="font-black text-amber-300">MVP</span>}
                        <span className="hidden sm:inline">{formatDay(match.date)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

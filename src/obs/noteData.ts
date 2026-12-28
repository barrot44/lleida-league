import type { Match, MatchEvent, Player, Team } from '@/types';
import type { ObsNote, ObsNoteItem, ObsNoteTone, ObsScoreboard } from '@/obs/types';
import { teamSnap } from '@/obs/state';
import { computeStandings, teamResults } from '@/lib/standings';
import { CATEGORY_BY_ID } from '@/config/site';
import { formatDay, matchTimestamp, toISODate, toTimeString } from '@/lib/utils';
import { roundLabel } from '@/lib/bracket';

/** The stats notices of «Durant el partit», built from the league data around the match on the scoreboard. */

export type NoteContent = Pick<ObsNote, 'icon' | 'title' | 'text' | 'tone' | 'items'>;

export interface NoteOption {
  id: string;
  /** Button text. */
  label: string;
  /** What it will show, or why it can't yet. */
  hint: string;
  icon: string;
  tone: ObsNoteTone;
  note: NoteContent | null;
}

interface Ctx {
  sb: ObsScoreboard;
  matches: Match[];
  teams: Team[];
  players: Player[];
}

const MAX_ITEMS = 6;
const goalsWord = (n: number) => `${n} ${n === 1 ? 'gol' : 'gols'}`;
const winsWord = (n: number) => `${n} ${n === 1 ? 'victòria' : 'victòries'}`;
const ordinal = (n: number) => `${n}${n === 1 || n === 3 ? 'r' : n === 2 ? 'n' : n === 4 ? 't' : 'è'}`;

const playerItem = (p: Player, t: Team, value: string): ObsNoteItem => ({
  player: { name: p.name, photoUrl: p.photoUrl, dorsal: p.dorsal },
  team: teamSnap(t),
  label: p.name,
  value,
});

const teamItem = (t: Team, value?: string, form?: ObsNoteItem['form']): ObsNoteItem => ({ team: teamSnap(t), label: t.name, value, form });

/** Best of a ranking, ties included (at most `max`). */
function leaders(ps: Player[], key: (p: Player) => number, max: number) {
  const sorted = ps.filter((p) => key(p) > 0).sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name, 'es'));
  const top = sorted[0] ? key(sorted[0]) : 0;
  return sorted.filter((p) => key(p) === top).slice(0, max);
}

export function buildNoteOptions({ sb, matches, teams, players }: Ctx): NoteOption[] {
  const cat = CATEGORY_BY_ID[sb.category];
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const playerById = new Map(players.map((p) => [p.id, p]));
  const home = sb.home ? teamById.get(sb.home.id) : undefined;
  const away = sb.away ? teamById.get(sb.away.id) : undefined;
  const both = home && away ? ([home, away] as const) : null;
  const catTeams = new Set(teams.filter((t) => t.category === sb.category).map((t) => t.id));
  const catPlayers = players.filter((p) => catTeams.has(p.teamId));
  const linked = matches.find((m) => m.id === sb.matchId);
  const needTeams = 'Primer tria els dos equips al marcador';
  const out: NoteOption[] = [];
  const add = (o: Omit<NoteOption, 'note'>, note: Omit<NoteContent, 'icon' | 'tone'> | null) => out.push({ ...o, note: note ? { icon: o.icon, tone: o.tone, ...note } : null });

  // Scorers of this match (own goals marked), home side first.
  {
    const goals = (linked?.events ?? []).filter((e) => e.type === 'goal' || e.type === 'own_goal').sort((a, b) => a.minute - b.minute);
    const groups = new Map<string, { e: MatchEvent; n: number }>();
    for (const e of goals) {
      const k = `${e.type}:${e.playerId || e.playerName}`;
      const g = groups.get(k);
      if (g) g.n++;
      else groups.set(k, { e, n: 1 });
    }
    const forHome = (e: MatchEvent) => (e.type === 'own_goal' ? e.teamId !== linked?.homeTeamId : e.teamId === linked?.homeTeamId);
    const items = [...groups.values()]
      .sort((a, b) => Number(!forHome(a.e)) - Number(!forHome(b.e)))
      .flatMap(({ e, n }) => {
        const t = teamById.get(e.teamId);
        if (!t) return [];
        const p = playerById.get(e.playerId);
        const own = e.type === 'own_goal';
        const name = p?.name ?? e.playerName;
        return [{ player: { name, photoUrl: p?.photoUrl ?? '', dorsal: p?.dorsal ?? 0 }, team: teamSnap(t), label: own ? `${name} (pp)` : name, value: own ? (n > 1 ? `${n} en pròpia` : 'En pròpia') : goalsWord(n) }];
      });
    const extra = items.length - MAX_ITEMS;
    const score = sb.home && sb.away ? `${sb.home.shortName} ${sb.homeScore} - ${sb.awayScore} ${sb.away.shortName}` : '';
    add(
      { id: 'scorers', label: 'Golejadors del partit', icon: 'goal', tone: 'gold', hint: !linked ? 'Enllaça el partit al marcador' : items.length ? items.map((i) => i.label).join(', ') : 'Encara cap golejador apuntat' },
      linked && items.length ? { title: 'Golejadors del partit', text: [score, extra > 0 ? `i ${extra} més` : ''].filter(Boolean).join(' · '), items: items.slice(0, MAX_ITEMS) } : null,
    );
  }

  // Top scorer of the league (ties shown together).
  {
    const top = leaders(catPlayers, (p) => p.stats.goals, 3);
    const items = top.flatMap((p) => (teamById.get(p.teamId) ? [playerItem(p, teamById.get(p.teamId)!, goalsWord(p.stats.goals))] : []));
    add(
      { id: 'pichichi', label: 'Pichichi', icon: 'medal', tone: 'gold', hint: items.length ? `${items.map((i) => i.label).join(', ')} · ${items[0].value}` : 'Encara no hi ha gols a la lliga' },
      items.length ? { title: items.length > 1 ? 'Pichichi · empat' : 'Pichichi', text: `Màxim golejador · ${cat.label}`, items } : null,
    );
  }

  // Top 3 scorers.
  {
    const top = catPlayers
      .filter((p) => p.stats.goals > 0)
      .sort((a, b) => b.stats.goals - a.stats.goals || b.stats.mvpAwards - a.stats.mvpAwards || a.name.localeCompare(b.name, 'es'))
      .slice(0, 3);
    const items = top.flatMap((p, i) => (teamById.get(p.teamId) ? [playerItem(p, teamById.get(p.teamId)!, `${ordinal(i + 1)} · ${goalsWord(p.stats.goals)}`)] : []));
    add(
      { id: 'top3', label: 'Top 3 golejadors', icon: 'trophy', tone: 'gold', hint: items.length ? items.map((i) => i.label).join(', ') : 'Encara no hi ha gols a la lliga' },
      items.length >= 2 ? { title: 'Golejadors de la lliga', text: cat.label, items } : null,
    );
  }

  // Most MVP awards.
  {
    const top = leaders(catPlayers, (p) => p.stats.mvpAwards, 3);
    const items = top.flatMap((p) => (teamById.get(p.teamId) ? [playerItem(p, teamById.get(p.teamId)!, `${p.stats.mvpAwards} MVP`)] : []));
    add(
      { id: 'mvp', label: 'Rei dels MVP', icon: 'crown', tone: 'gold', hint: items.length ? `${items.map((i) => i.label).join(', ')} · ${items[0].value}` : 'Encara no hi ha cap MVP' },
      items.length ? { title: items.length > 1 ? 'Reis dels MVP' : 'Rei dels MVP', text: `Més vegades MVP · ${cat.label}`, items } : null,
    );
  }

  // Top scorer of each team on the scoreboard.
  {
    const items = (both ?? []).flatMap((t) => {
      const best = leaders(
        players.filter((p) => p.teamId === t.id),
        (p) => p.stats.goals,
        1,
      )[0];
      return best ? [playerItem(best, t, `${goalsWord(best.stats.goals)} a la lliga`)] : [];
    });
    add(
      { id: 'teamScorers', label: 'Golejador de cada equip', icon: 'goal', tone: 'blue', hint: !both ? needTeams : items.length ? items.map((i) => i.label).join(' · ') : 'Cap dels dos equips ha marcat' },
      items.length ? { title: 'Golejadors dels equips', text: 'Màxim golejador de cada equip', items } : null,
    );
  }

  const table = computeStandings(teams, matches, sb.category);

  // Both teams in the table.
  {
    const rows = (both ?? []).map((t) => table.find((r) => r.team.id === t.id)).filter((r) => !!r);
    const before = linked && linked.status !== 'finished' ? ' · abans d’aquest partit' : '';
    add(
      { id: 'table', label: 'Classificació dels equips', icon: 'table', tone: 'blue', hint: !both ? needTeams : rows.map((r) => `${r.team.shortName} ${ordinal(r.position)}`).join(' · ') || 'Els equips no són a la taula' },
      rows.length ? { title: 'A la classificació', text: `${cat.label}${before}`, items: rows.map((r) => teamItem(r.team, `${ordinal(r.position)} · ${r.points} pts`)) } : null,
    );
  }

  // Last five results of each team.
  {
    const rows = (both ?? []).map((t) => ({ t, form: teamResults(t.id, matches.filter((m) => m.id !== linked?.id)).slice(-5).map((r) => r.result) }));
    const any = rows.some((r) => r.form.length);
    const letter = { W: 'V', D: 'E', L: 'D' } as const;
    add(
      { id: 'streak', label: 'Ratxa dels equips', icon: 'streak', tone: 'green', hint: !both ? needTeams : any ? rows.map((r) => `${r.t.shortName} ${r.form.map((f) => letter[f]).join('') || '—'}`).join(' · ') : 'Encara no han jugat cap partit' },
      any ? { title: 'Ratxa dels equips', text: 'Últims 5 partits', items: rows.map((r) => teamItem(r.t, r.form.length ? undefined : 'Primer partit', r.form)) } : null,
    );
  }

  // Head to head.
  if (both) {
    const [h, a] = both;
    const games = matches
      .filter((m) => m.id !== linked?.id && m.status === 'finished' && m.homeScore !== null && m.awayScore !== null && ((m.homeTeamId === h.id && m.awayTeamId === a.id) || (m.homeTeamId === a.id && m.awayTeamId === h.id)))
      .sort((x, y) => matchTimestamp(y) - matchTimestamp(x));
    const wins = (id: string) => games.filter((m) => (m.homeTeamId === id ? (m.homeScore as number) > (m.awayScore as number) : (m.awayScore as number) > (m.homeScore as number))).length;
    const last = games[0];
    if (last) {
      const lh = teamById.get(last.homeTeamId)!;
      const la = teamById.get(last.awayTeamId)!;
      const draws = games.length - wins(h.id) - wins(a.id);
      const line = `Últim: ${lh.shortName} ${last.homeScore}-${last.awayScore} ${la.shortName} · ${roundLabel(last)}`;
      add(
        { id: 'h2h', label: 'Cara a cara', icon: 'versus', tone: 'red', hint: line },
        { title: 'Cara a cara', text: draws ? `${line} · ${draws} ${draws === 1 ? 'empat' : 'empats'}` : line, items: [teamItem(h, winsWord(wins(h.id))), teamItem(a, winsWord(wins(a.id)))] },
      );
    } else add({ id: 'h2h', label: 'Cara a cara', icon: 'versus', tone: 'red', hint: 'Primer cop que s’enfronten' }, { title: 'Primer cara a cara', text: 'Mai s’havien enfrontat a la lliga', items: [teamItem(h), teamItem(a)] });
  } else add({ id: 'h2h', label: 'Cara a cara', icon: 'versus', tone: 'red', hint: needTeams }, null);

  // Best attack and best defence of the league.
  {
    const played = table.filter((r) => r.played > 0);
    const attack = [...played].sort((x, y) => y.goalsFor - x.goalsFor)[0];
    const defence = [...played].sort((x, y) => x.goalsAgainst - y.goalsAgainst || y.played - x.played)[0];
    add(
      { id: 'attack', label: 'Millor atac i defensa', icon: 'shield', tone: 'green', hint: attack && defence ? `${attack.team.shortName} · ${defence.team.shortName}` : 'Encara no s’ha jugat cap partit' },
      attack && defence ? { title: 'Millor atac i millor defensa', text: cat.label, items: [teamItem(attack.team, `Atac · ${goalsWord(attack.goalsFor)}`), teamItem(defence.team, `Defensa · ${defence.goalsAgainst} en contra`)] } : null,
    );
  }

  // Cards of this match.
  {
    const cards = (linked?.events ?? []).filter((e) => e.type === 'yellow_card' || e.type === 'red_card');
    const count = (t: Team, type: MatchEvent['type']) => cards.filter((e) => e.teamId === t.id && e.type === type).length;
    const word = (t: Team) => {
      const y = count(t, 'yellow_card');
      const r = count(t, 'red_card');
      return [`${y} ${y === 1 ? 'groga' : 'grogues'}`, r ? `${r} ${r === 1 ? 'vermella' : 'vermelles'}` : ''].filter(Boolean).join(' · ');
    };
    add(
      { id: 'cards', label: 'Targetes del partit', icon: 'cards', tone: 'red', hint: !linked ? 'Enllaça el partit al marcador' : cards.length ? `${cards.length} ${cards.length === 1 ? 'targeta' : 'targetes'}` : 'Encara cap targeta' },
      linked && both && cards.length ? { title: 'Targetes del partit', text: '', items: both.map((t) => teamItem(t, word(t))) } : null,
    );
  }

  // The next game in the calendar after the one on the scoreboard (or from now).
  {
    const today = toISODate(new Date());
    const when = (m: { date: string; time: string }) => `${m.date} ${m.time}`;
    const after = linked ? when(linked) : `${today} ${toTimeString(new Date())}`;
    const m = matches.filter((x) => x.status === 'scheduled' && x.id !== linked?.id && x.date >= today && when(x) > after).sort((x, y) => when(x).localeCompare(when(y)))[0];
    const h = m && teamById.get(m.homeTeamId);
    const a = m && teamById.get(m.awayTeamId);
    const day = m ? (m.date === today ? 'Avui' : formatDay(m.date).replace(',', '')) : '';
    add(
      { id: 'next', label: 'Següent partit', icon: 'calendar', tone: 'blue', hint: m && h && a ? `${h.shortName} vs ${a.shortName} · ${m.time}` : 'No hi ha cap altre partit programat' },
      m && h && a ? { title: 'Següent partit', text: [day, m.time, roundLabel(m), CATEGORY_BY_ID[m.category].short].filter(Boolean).join(' · '), items: [teamItem(h), teamItem(a)] } : null,
    );
  }

  return out;
}

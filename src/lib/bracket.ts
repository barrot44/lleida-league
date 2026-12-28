import type { Bracket, CategoryId, KnockoutRound, KnockoutStage, KnockoutTie, Match, Team, TieSide } from '@/types';
import { computeStandings } from '@/lib/standings';
import { ordinal } from '@/lib/zones';
import { uid } from '@/lib/utils';

/** Final phase (eliminatòries): round names, who plays each tie and who goes through. */

export const STAGES: Record<KnockoutStage, { label: string; short: string; code: string; order: number }> = {
  r16: { label: 'Vuitens de final', short: 'Vuitens', code: 'V', order: 1 },
  qf: { label: 'Quarts de final', short: 'Quarts', code: 'Q', order: 2 },
  sf: { label: 'Semifinals', short: 'Semis', code: 'S', order: 3 },
  third: { label: '3r i 4t lloc', short: '3r lloc', code: '3r', order: 4 },
  final: { label: 'Final', short: 'Final', code: 'F', order: 5 },
};

export const STAGE_IDS = (Object.keys(STAGES) as KnockoutStage[]).sort((a, b) => STAGES[a].order - STAGES[b].order);

/** «Quarts de final» for a knock-out match, «Jornada 4» for the rest. */
export const roundLabel = (m: Pick<Match, 'stage' | 'matchday'>) => (m.stage ? STAGES[m.stage].label : `Jornada ${m.matchday}`);
/** Short version: «Quarts» / «J4». */
export const roundShort = (m: Pick<Match, 'stage' | 'matchday'>) => (m.stage ? STAGES[m.stage].short : `J${m.matchday}`);

/** Name of a matchday among the matches of one competition (the knock-out days keep their round name). */
export function matchdayName(matches: Match[], day: number, short = false) {
  const m = matches.find((x) => x.matchday === day && x.stage);
  return m ? (short ? roundShort(m) : roundLabel(m)) : short ? `J${day}` : `Jornada ${day}`;
}

export const sortedRounds = (b: Bracket) => [...b.rounds].sort((x, y) => STAGES[x.stage].order - STAGES[y.stage].order);

/** «Q2», «S1», «F»: short name of a tie (a round with a single tie is just its code). */
export function tieCode(b: Bracket, tieId: string) {
  for (const r of b.rounds) {
    const i = r.ties.findIndex((t) => t.id === tieId);
    if (i >= 0) return r.ties.length === 1 ? STAGES[r.stage].code : `${STAGES[r.stage].code}${i + 1}`;
  }
  return '?';
}

export interface SideView {
  teamId: string | null;
  /** What to show when the team is still unknown («2n classificat», «Guanyador Q1»). */
  source: string;
  /** From the table while the league phase is still being played. */
  provisional: boolean;
}

export interface TieView {
  tie: KnockoutTie;
  round: KnockoutRound;
  code: string;
  home: SideView;
  away: SideView;
  match?: Match;
  /** Team that went through (once the match is finished, penalties included). */
  winnerId: string | null;
  loserId: string | null;
}

export interface BracketView {
  rounds: { round: KnockoutRound; ties: TieView[] }[];
  championId: string | null;
  /** Every league-phase match of the competition is finished. */
  leagueOver: boolean;
}

export function sourceLabel(b: Bracket, side: TieSide): string {
  switch (side.kind) {
    case 'tbd':
      return 'Per decidir';
    case 'team':
      return 'Equip';
    case 'seed':
      return `${ordinal(side.position)} classificat`;
    case 'winner':
      return `Guanyador ${tieCode(b, side.tieId)}`;
    case 'loser':
      return `Perdedor ${tieCode(b, side.tieId)}`;
  }
}

export function bracketView(b: Bracket, teams: Team[], matches: Match[]): BracketView {
  const league = matches.filter((m) => m.category === b.category && !m.stage);
  const leagueOver = league.length > 0 && league.every((m) => m.status === 'finished');
  const table = computeStandings(teams, matches, b.category);
  const byId = new Map<string, TieView>();
  const tieById = new Map(b.rounds.flatMap((r) => r.ties.map((t) => [t.id, { t, r }] as const)));
  const visiting = new Set<string>();

  const side = (s: TieSide): SideView => {
    const source = sourceLabel(b, s);
    if (s.kind === 'team') return { teamId: teams.some((t) => t.id === s.teamId) ? s.teamId : null, source, provisional: false };
    if (s.kind === 'seed') return { teamId: table[s.position - 1]?.team.id ?? null, source, provisional: !leagueOver };
    if (s.kind === 'winner' || s.kind === 'loser') {
      const v = view(s.tieId);
      return { teamId: v ? (s.kind === 'winner' ? v.winnerId : v.loserId) : null, source, provisional: false };
    }
    return { teamId: null, source, provisional: false };
  };

  function view(id: string): TieView | null {
    const done = byId.get(id);
    if (done) return done;
    const found = tieById.get(id);
    if (!found || visiting.has(id)) return null;
    visiting.add(id);
    const { t, r } = found;
    const match = t.matchId ? matches.find((m) => m.id === t.matchId) : undefined;
    // Once the match exists its teams are the ones that play.
    const home = match ? { ...side(t.home), teamId: match.homeTeamId, provisional: false } : side(t.home);
    const away = match ? { ...side(t.away), teamId: match.awayTeamId, provisional: false } : side(t.away);
    let winnerId: string | null = null;
    if (match && match.status === 'finished' && match.homeScore !== null && match.awayScore !== null) {
      if (match.homeScore > match.awayScore) winnerId = match.homeTeamId;
      else if (match.awayScore > match.homeScore) winnerId = match.awayTeamId;
      else if (t.penaltyWinner) winnerId = t.penaltyWinner === 'home' ? match.homeTeamId : match.awayTeamId;
    }
    const loserId = winnerId ? (winnerId === home.teamId ? away.teamId : home.teamId) : null;
    const v: TieView = { tie: t, round: r, code: tieCode(b, t.id), home, away, match, winnerId, loserId };
    visiting.delete(id);
    byId.set(id, v);
    return v;
  }

  const rounds = sortedRounds(b).map((round) => ({ round, ties: round.ties.map((t) => view(t.id)).filter((v): v is TieView => !!v) }));
  const final = rounds.find((r) => r.round.stage === 'final')?.ties[0];
  return { rounds, championId: final?.winnerId ?? null, leagueOver };
}

/** The bracket of a competition, if it is published (or any, for the admin). */
export const bracketOf = (brackets: Bracket[], category: CategoryId, onlyPublished = true) => brackets.find((b) => b.category === category && (!onlyPublished || b.published));

// ───────────────────────── Templates ─────────────────────────

const seed = (position: number): TieSide => ({ kind: 'seed', position });
const winner = (t: KnockoutTie): TieSide => ({ kind: 'winner', tieId: t.id });
const newTie = (home: TieSide, away: TieSide): KnockoutTie => ({ id: uid('k'), home, away });
const round = (stage: KnockoutStage, ties: KnockoutTie[]): KnockoutRound => ({ id: uid('r'), stage, ties });

/** Next round: the winners of consecutive ties play each other. */
const winnersOf = (ties: KnockoutTie[]) => Array.from({ length: Math.ceil(ties.length / 2) }, (_, i) => newTie(winner(ties[2 * i]), ties[2 * i + 1] ? winner(ties[2 * i + 1]) : { kind: 'tbd' }));

/** Classic seeding: 1 meets the last, and 1 and 2 can only meet in the final. */
const SEEDED: Record<number, [number, number][]> = {
  4: [
    [1, 4],
    [2, 3],
  ],
  8: [
    [1, 8],
    [4, 5],
    [2, 7],
    [3, 6],
  ],
  16: [
    [1, 16],
    [8, 9],
    [4, 13],
    [5, 12],
    [2, 15],
    [7, 10],
    [3, 14],
    [6, 11],
  ],
};

export type TemplateId = 'sf' | 'qf' | 'r16' | 'top4r16' | 'blank';

export const TEMPLATES: { id: TemplateId; label: string; hint: string }[] = [
  { id: 'sf', label: 'Semifinals i final', hint: 'Els 4 primers: 1r contra 4t i 2n contra 3r' },
  { id: 'top4r16', label: 'Vuitens (5è–12è), quarts, semis i final', hint: 'Del 5è al 12è juguen vuitens; els 4 primers esperen a quarts' },
  { id: 'qf', label: 'Quarts, semis i final', hint: 'Els 8 primers: 1r–8è, 4t–5è, 2n–7è, 3r–6è' },
  { id: 'r16', label: 'Vuitens, quarts, semis i final', hint: 'Els 16 primers' },
  { id: 'blank', label: 'En blanc', hint: 'Una final buida: afegeix les rondes i tria-ho tot a mà' },
];

/** The template that matches how a competition's table works (its coloured zones). */
export function suggestedTemplate(category: CategoryId): TemplateId {
  if (category === 'cadet') return 'top4r16';
  if (category === 'infantil') return 'sf';
  return 'sf';
}

export function buildTemplate(category: CategoryId, id: TemplateId, withThird: boolean): Bracket {
  const rounds: KnockoutRound[] = [];
  let last: KnockoutTie[] = [];
  const push = (stage: KnockoutStage, ties: KnockoutTie[]) => {
    rounds.push(round(stage, ties));
    last = ties;
  };
  if (id === 'top4r16') {
    // 8–9, 5–12, 7–10, 6–11; their winners meet the top four in the quarter-finals.
    const pre = [newTie(seed(8), seed(9)), newTie(seed(5), seed(12)), newTie(seed(7), seed(10)), newTie(seed(6), seed(11))];
    push('r16', pre);
    push('qf', [newTie(seed(1), winner(pre[0])), newTie(seed(4), winner(pre[1])), newTie(seed(2), winner(pre[2])), newTie(seed(3), winner(pre[3]))]);
  } else if (id === 'r16' || id === 'qf' || id === 'sf') {
    const n = id === 'r16' ? 16 : id === 'qf' ? 8 : 4;
    push(id, SEEDED[n].map(([a, b]) => newTie(seed(a), seed(b))));
  }
  if (id === 'blank') {
    push('final', [newTie({ kind: 'tbd' }, { kind: 'tbd' })]);
    return { category, rounds, published: false };
  }
  // Halve until two ties are left: those are the semi-finals (`fixStages` names every round from the end).
  while (last.length > 2) push('qf', winnersOf(last));
  const semis = last;
  if (withThird && semis.length === 2) rounds.push(round('third', [newTie({ kind: 'loser', tieId: semis[0].id }, { kind: 'loser', tieId: semis[1].id })]));
  rounds.push(round('final', [newTie(winner(semis[0]), semis[1] ? winner(semis[1]) : { kind: 'tbd' })]));
  return { category, rounds: fixStages(rounds), published: false };
}

/** Names the rounds by their distance to the final (the one before is the semis, then quarts, then vuitens). */
function fixStages(rounds: KnockoutRound[]): KnockoutRound[] {
  const main = rounds.filter((r) => r.stage !== 'third' && r.stage !== 'final');
  const names: KnockoutStage[] = ['sf', 'qf', 'r16'];
  main.reverse().forEach((r, i) => (r.stage = names[Math.min(i, names.length - 1)]));
  return rounds;
}

/** A fresh empty tie for a round added by hand. */
export const emptyTie = (): KnockoutTie => newTie({ kind: 'tbd' }, { kind: 'tbd' });
export const emptyRound = (stage: KnockoutStage): KnockoutRound => round(stage, [emptyTie()]);

/** Matchday number given to the matches of a round, so the calendar groups them after the league phase. */
export function stageMatchday(b: Bracket, matches: Match[], stage: KnockoutStage) {
  const league = matches.filter((m) => m.category === b.category && !m.stage).map((m) => m.matchday);
  const base = league.length ? Math.max(...league) : 0;
  const order = sortedRounds(b).findIndex((r) => r.stage === stage);
  return base + 1 + Math.max(0, order);
}

// Encoding of a side in a <select> value.
export const sideValue = (s: TieSide) => (s.kind === 'tbd' ? 'tbd' : s.kind === 'team' ? `team:${s.teamId}` : s.kind === 'seed' ? `seed:${s.position}` : `${s.kind}:${s.tieId}`);
export function parseSide(v: string): TieSide {
  const [k, x] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
  if (k === 'team') return { kind: 'team', teamId: x };
  if (k === 'seed') return { kind: 'seed', position: Number(x) || 1 };
  if (k === 'winner' || k === 'loser') return { kind: k, tieId: x };
  return { kind: 'tbd' };
}

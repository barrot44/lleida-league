import type { Match, Player, Team } from '@/types';
import { CATEGORY_BY_ID, SITE } from '@/config/site';
import { formatDateLong } from '@/lib/utils';

/** Ready-to-paste YouTube titles and description for a match (stream, highlights, goals, MVP, short). */

export const YT_TITLE_MAX = 100;
const PUBLIC_URL = 'https://www.lleidaleague.com';

export interface YtTitle {
  id: 'live' | 'summary' | 'goals' | 'mvp' | 'short' | 'matchday';
  label: string;
  title: string;
}

/** «Junior League · Infantil» → «Junior League Infantil». */
const catName = (m: Pick<Match, 'category'>) => CATEGORY_BY_ID[m.category].label.replace(' · ', ' ');
const hashtag = (s: string) => `#${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '')}`;

/** Full team names when they fit, the three-letter codes when they do not. */
function fit(make: (home: string, away: string) => string, home?: Team, away?: Team) {
  const full = make(home?.name ?? 'Local', away?.name ?? 'Visitant');
  if (full.length <= YT_TITLE_MAX) return full;
  return make(home?.shortName ?? 'LOC', away?.shortName ?? 'VIS').slice(0, YT_TITLE_MAX);
}

export function youtubeTitles(m: Match, teams: Team[], players: Player[]): YtTitle[] {
  const home = teams.find((t) => t.id === m.homeTeamId);
  const away = teams.find((t) => t.id === m.awayTeamId);
  const cat = catName(m);
  const played = m.status !== 'scheduled' && m.homeScore != null && m.awayScore != null;
  const vs = (h: string, a: string) => (played ? `${h} ${m.homeScore}-${m.awayScore} ${a}` : `${h} vs ${a}`);
  const mvp = m.mvpPlayerId ? players.find((p) => p.id === m.mvpPlayerId) : undefined;

  const list: YtTitle[] = [
    { id: 'live', label: 'Directe', title: fit((h, a) => `🔴 DIRECTE · ${h} vs ${a} · Jornada ${m.matchday} · ${cat}`, home, away) },
    { id: 'summary', label: 'Resum', title: fit((h, a) => `${vs(h, a)} · Resum Jornada ${m.matchday} · ${cat}`, home, away) },
    { id: 'goals', label: 'Gols', title: fit((h, a) => `⚽ Tots els gols · ${vs(h, a)} · Jornada ${m.matchday}`, home, away) },
  ];
  if (mvp) list.push({ id: 'mvp', label: 'MVP', title: fit((h, a) => `🏆 ${mvp.name}, MVP del ${h}-${a} · Jornada ${m.matchday}`, home, away) });
  list.push(
    { id: 'short', label: 'Short', title: fit((h, a) => `${vs(h, a)} 🔥 #Shorts #LleidaLeague`, home, away) },
    { id: 'matchday', label: 'Jornada sencera', title: `🔴 DIRECTE · Jornada ${m.matchday} · ${cat} · ${SITE.name}`.slice(0, YT_TITLE_MAX) },
  );
  return list;
}

export function youtubeDescription(m: Match, teams: Team[], players: Player[]): string {
  const home = teams.find((t) => t.id === m.homeTeamId);
  const away = teams.find((t) => t.id === m.awayTeamId);
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? '';
  const played = m.status !== 'scheduled' && m.homeScore != null && m.awayScore != null;
  const mvp = m.mvpPlayerId ? players.find((p) => p.id === m.mvpPlayerId) : undefined;
  const goals = [...m.events]
    .filter((e) => e.type === 'goal' || e.type === 'own_goal')
    .sort((a, b) => a.minute - b.minute)
    .map((e) => `${e.minute}' ${e.playerName}${e.type === 'own_goal' ? ' (pp)' : ''} · ${teamName(e.teamId)}`);
  const lines = [
    `${played ? '⚽' : '🔴'} ${home?.name ?? 'Local'} ${played ? `${m.homeScore}-${m.awayScore}` : 'vs'} ${away?.name ?? 'Visitant'} · Jornada ${m.matchday} · ${catName(m)}`,
    `📅 ${formatDateLong(m.date)}${m.time ? ` · ${m.time}` : ''}${m.venue ? ` · 📍 ${m.venue}` : ''}`,
    '',
    ...(goals.length ? ['Gols:', ...goals, ''] : []),
    ...(mvp ? [`🏆 MVP: ${mvp.name}`, ''] : []),
    `📊 Classificació, resultats i estadístiques: ${PUBLIC_URL}/classificacio`,
    ...SITE.socials.filter((s) => s.id !== 'youtube').map((s) => `📲 ${s.label}: ${s.url}`),
    '',
    [...SITE.hashtags, '#FutbolSala', hashtag(catName(m)), home && hashtag(home.name), away && hashtag(away.name)].filter(Boolean).join(' '),
  ];
  return lines.join('\n');
}

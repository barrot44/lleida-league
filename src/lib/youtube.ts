import type { Match, Player, Team } from '@/types';
import { CATEGORY_BY_ID, SITE } from '@/config/site';
import { roundLabel } from '@/lib/bracket';

/** Ready-to-paste YouTube text: the title of each live stream, one description for all of them,
 *  and video titles per match (summary, goals, MVP…) used to name the videos of the website. */

export const YT_TITLE_MAX = 100;
const PUBLIC_URL = 'https://www.lleidaleague.com';

export interface YtTitle {
  id: 'live' | 'summary' | 'goals' | 'mvp' | 'short' | 'matchday';
  label: string;
  title: string;
}

/** «Junior League · Infantil» → «Junior League Infantil». */
const catName = (m: Pick<Match, 'category'>) => CATEGORY_BY_ID[m.category].label.replace(' · ', ' ');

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
    { id: 'live', label: 'Directe', title: fit((h, a) => `🔴 DIRECTE · ${h} vs ${a} · ${roundLabel(m)} · ${cat}`, home, away) },
    { id: 'summary', label: 'Resum', title: fit((h, a) => `${vs(h, a)} · Resum ${roundLabel(m)} · ${cat}`, home, away) },
    { id: 'goals', label: 'Gols', title: fit((h, a) => `⚽ Tots els gols · ${vs(h, a)} · ${roundLabel(m)}`, home, away) },
  ];
  if (mvp) list.push({ id: 'mvp', label: 'MVP', title: fit((h, a) => `🏆 ${mvp.name}, MVP del ${h}-${a} · ${roundLabel(m)}`, home, away) });
  list.push(
    { id: 'short', label: 'Short', title: fit((h, a) => `${vs(h, a)} 🔥 #Shorts #LleidaLeague`, home, away) },
    { id: 'matchday', label: 'Jornada sencera', title: `🔴 DIRECTE · ${roundLabel(m)} · ${cat} · ${SITE.name}`.slice(0, YT_TITLE_MAX) },
  );
  return list;
}

/** Title of the YouTube live stream of a match: «🔴 DIRECTE · Home vs Away · Jornada 3 · Junior League Cadet». */
export function youtubeLiveTitle(m: Match, teams: Team[]): string {
  const home = teams.find((t) => t.id === m.homeTeamId);
  const away = teams.find((t) => t.id === m.awayTeamId);
  return fit((h, a) => `🔴 DIRECTE · ${h} vs ${a} · ${roundLabel(m)} · ${catName(m)}`, home, away);
}

/** One description for every live stream: how to vote for the MVP (the QR on screen or the link) and where to follow the league. */
export function youtubeLiveDescription(): string {
  return [
    `🔴 ${SITE.name} en directe · Futbol sala a Lleida`,
    '',
    '🏆 Vota l’MVP del partit!',
    `Escaneja el QR que surt a la pantalla o entra a ${PUBLIC_URL}/vota`,
    '',
    `⚽ Marcador i gols en directe: ${PUBLIC_URL}/directe`,
    `📊 Classificació, resultats i estadístiques: ${PUBLIC_URL}/classificacio`,
    `📅 Calendari i resultats: ${PUBLIC_URL}/calendari`,
    '',
    ...SITE.socials.filter((s) => s.id !== 'youtube').map((s) => `📲 ${s.label}: ${s.url}`),
    '',
    [...SITE.hashtags, '#FutbolSala', '#Directe'].join(' '),
  ].join('\n');
}

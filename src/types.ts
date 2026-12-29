export type CategoryId = 'senior' | 'juvenil' | 'infantil' | 'cadet' | 'femenina';

/** Competitions shown together under one name: the Junior League is played in two age groups (Infantil and Cadet). */
export type CategoryGroupId = 'junior';

/** The palmarès keeps the champions of the old single Junior League (before it was split). */
export type ChampionCategory = CategoryId | 'junior';

export type Position = 'Portero' | 'Cierre' | 'Ala' | 'Pívot';

export type MatchStatus = 'scheduled' | 'live' | 'finished';

export type MatchEventType = 'goal' | 'yellow_card' | 'red_card' | 'own_goal';

export type NewsBadge = 'Oficial' | 'Mercat' | 'Sanció';

/** What the league counts for each player: goals, MVPs, cards and the team's results in the matches played. */
export interface PlayerStats {
  goals: number;
  yellowCards: number;
  redCards: number;
  mvpAwards: number;
  matchesPlayed: number;
  won: number;
  drawn: number;
  lost: number;
}

export interface Player {
  id: string;
  name: string;
  nickname?: string;
  dorsal: number;
  position: Position;
  teamId: string;
  /** Empty string → an avatar is generated from the team colors. */
  photoUrl: string;
  /** The photo as it was before its background was removed (kept to undo it). */
  photoOriginalUrl?: string;
  /** Derived total (match events + manual adjustments). Recomputed by the store, never edit directly. */
  stats: PlayerStats;
  /** Manual corrections added on top of what the match events say (can be negative). */
  adjustments: PlayerStats;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  presidentName: string;
  /** Empty string → a crest is generated from the team colors. */
  logoUrl: string;
  /** The crest as it was before its background was removed (kept to undo it). */
  logoOriginalUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  category: CategoryId;
  history: string;
  /** Starting balance of the virtual currency ("Lleidalitos"). The current balance adds the ledger. Optional: only competitions that use it. */
  lleidalitos?: number;
  /** Optional photo of the president (presidents face-off on the live stream). */
  presidentPhotoUrl?: string;
}

export interface MatchEvent {
  id: string;
  minute: number;
  type: MatchEventType;
  playerId: string;
  playerName: string;
  /** Team of the player who performed the action. For `own_goal` the goal is credited to the opponent. */
  teamId: string;
}

export interface Match {
  id: string;
  category: CategoryId;
  matchday: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
  status: MatchStatus;
  /** ISO date `YYYY-MM-DD` (local). */
  date: string;
  /** `HH:mm` (local). */
  time: string;
  venue: string;
  liveMinute?: number;
  mvpPlayerId?: string;
  events: MatchEvent[];
  /** Knock-out round (final phase). Set = it doesn't count for the table and shows the round name instead of «Jornada N». */
  stage?: KnockoutStage;
}

/** Rounds of the final phase, in order. */
export type KnockoutStage = 'r16' | 'qf' | 'sf' | 'third' | 'final';

/** Who plays one side of a tie: a fixed team, a table position, or the winner / loser of an earlier tie. */
export type TieSide =
  | { kind: 'tbd' }
  | { kind: 'team'; teamId: string }
  | { kind: 'seed'; position: number }
  | { kind: 'winner'; tieId: string }
  | { kind: 'loser'; tieId: string };

export interface KnockoutTie {
  id: string;
  home: TieSide;
  away: TieSide;
  /** The calendar match of this tie (created from the final-phase editor). */
  matchId?: string;
  /** Planned date, time and venue before the match exists. */
  date?: string;
  time?: string;
  venue?: string;
  /** Level after the match: who went through on penalties, and the shoot-out score («4-3»). */
  penaltyWinner?: 'home' | 'away';
  penalties?: string;
}

export interface KnockoutRound {
  id: string;
  stage: KnockoutStage;
  ties: KnockoutTie[];
}

/** Final phase of one competition, built by hand in the admin. */
export interface Bracket {
  category: CategoryId;
  rounds: KnockoutRound[];
  /** Shown on the website. */
  published: boolean;
}

export interface GalleryItem {
  id: string;
  title: string;
  matchday?: number;
  imageUrl: string;
  /** Small copy (640 px) shown in the grids; the full `imageUrl` only loads when the photo is opened. */
  thumbUrl?: string;
  category: CategoryId | 'general';
  teamId?: string;
  date: string;
  caption: string;
  tags: string[];
}

export interface NewsItem {
  id: string;
  headline: string;
  summary: string;
  date: string;
  badge: NewsBadge;
  category?: CategoryId;
}

export interface Champion {
  id: string;
  category: ChampionCategory;
  /** Edition number (1st, 2nd…). */
  edition: number;
  year: number;
  /** Free text: champions may belong to teams that no longer exist in the app. */
  team: string;
}

export interface Sponsor {
  id: string;
  name: string;
  url?: string;
  logoUrl?: string;
}

export interface Referee {
  id: string;
  name: string;
  role: string;
}

export interface VideoItem {
  id: string;
  title: string;
  /** YouTube, TikTok or Instagram link, or a video file uploaded to the «videos» bucket. */
  url: string;
  /** Thumbnail of an uploaded video file. */
  posterUrl?: string;
  /** Uploaded file recorded upright (9:16). */
  vertical?: boolean;
  category: CategoryId | 'general';
  matchday?: number;
  /** Optional link to a match so the video also shows on its match sheet. */
  matchId?: string;
  date: string;
}

export type LleidalitoKind = 'ajuda' | 'premi' | 'fitxatge' | 'compra' | 'ajust';

/** One movement of the virtual currency. `amount` is signed: positive = income, negative = spending. */
export interface LleidalitoTx {
  id: string;
  teamId: string;
  amount: number;
  concept: string;
  kind: LleidalitoKind;
  date: string;
  matchId?: string;
}

export type GateMode = 'off' | 'countdown' | 'maintenance';

export interface GateSettings {
  mode: GateMode;
  /** ISO instant (UTC): countdown target, or the estimated return time while in maintenance. Empty = none. */
  launchAt: string;
  /** Custom texts. Empty = use the defaults of the mode. */
  title: string;
  message: string;
  /** Countdown only: let visitors in by themselves when the countdown reaches zero. */
  autoOpen: boolean;
  /** Countdown only: texts of the phone notification sent (once) when it reaches zero. Empty = defaults. */
  pushTitle?: string;
  pushBody?: string;
}

export interface SiteSettings {
  gate: GateSettings;
}

export interface LeagueData {
  teams: Team[];
  players: Player[];
  matches: Match[];
  gallery: GalleryItem[];
  news: NewsItem[];
  champions: Champion[];
  sponsors: Sponsor[];
  referees: Referee[];
  videos: VideoItem[];
  lleidalitoTx: LleidalitoTx[];
  /** Final phase (eliminatòries) of each competition. */
  brackets: Bracket[];
  settings: SiteSettings;
}

/** Colour of a band of the table: straight through, a previous round, or out. */
export type ZoneTone = 'qualify' | 'second' | 'out';

/** A band of table positions (inclusive). No `to` = down to the last team. */
export interface StandingZone {
  from: number;
  to?: number;
  label: string;
  tone: ZoneTone;
}

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  short: string;
  /** Number of top positions that qualify for the play-off (position 1 is highlighted in gold). */
  playoffSpots: number;
  /** Number of bottom positions flagged as the danger zone. */
  relegationSpots: number;
  /** Knock-out bands (replace the play-off / danger zones when set). */
  zones?: StandingZone[];
  accent: string;
  /** Shown together with the other competitions of the same group (e.g. Junior → Infantil / Cadet). */
  group?: CategoryGroupId;
}

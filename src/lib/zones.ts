import type { CategoryMeta, ZoneTone } from '@/types';

/** A band of the table as it applies to a table of `total` teams. */
export interface ZoneBand {
  from: number;
  to: number;
  tone: ZoneTone;
  /** Legend text, e.g. «Semifinals (1r–4t)». */
  legend: string;
  /** Old style danger zone (shows a warning sign next to the team). */
  warn?: boolean;
}

/** Catalan ordinal: 1r, 2n, 3r, 4t, 5è… */
export function ordinal(n: number) {
  return n === 1 ? '1r' : n === 2 ? '2n' : n === 3 ? '3r' : n === 4 ? '4t' : `${n}è`;
}

const range = (from: number, to: number) => (from === to ? ordinal(from) : `${ordinal(from)}–${ordinal(to)}`);

/** The coloured bands of a category's table (only the ones some team falls in). */
export function zoneBands(cat: CategoryMeta, total: number): ZoneBand[] {
  if (cat.zones) {
    return cat.zones
      .map((z) => ({ from: z.from, to: Math.min(z.to ?? total, total), tone: z.tone, label: z.label }))
      .filter((z) => z.from <= z.to)
      .map((z) => ({ from: z.from, to: z.to, tone: z.tone, legend: `${z.label} (${range(z.from, z.to)})` }));
  }
  const bands: ZoneBand[] = [];
  if (cat.playoffSpots > 1) bands.push({ from: 1, to: Math.min(cat.playoffSpots, total), tone: 'qualify', legend: `Play-off d’ascens (top ${cat.playoffSpots})` });
  if (cat.relegationSpots > 0 && total > cat.playoffSpots + cat.relegationSpots) {
    bands.push({ from: total - cat.relegationSpots + 1, to: total, tone: 'out', legend: `Zona de perill (darrers ${cat.relegationSpots})`, warn: true });
  }
  return bands;
}

export function bandAt(position: number, bands: ZoneBand[]): ZoneBand | undefined {
  return bands.find((b) => position >= b.from && position <= b.to);
}

/** Colours shared by the web table, the OBS graphic and the social images. */
export const TONE_HEX: Record<ZoneTone, string> = { qualify: '#10B981', second: '#38BDF8', out: '#EF4444' };
/** Lighter versions, for numbers and text on dark backgrounds. */
export const TONE_TEXT: Record<ZoneTone, string> = { qualify: '#34D399', second: '#7DD3FC', out: '#F87171' };

import { AlertTriangle, Ban, CalendarClock, Flame, HeartPulse, Megaphone, PartyPopper, Play, Repeat, Shirt, Target, Timer, Users, type LucideIcon } from 'lucide-react';
import type { ObsNoteTone } from '@/obs/types';

/** Small notices shown under the scoreboard during the match («Durant el partit»). */

export const NOTE_ICONS: Record<string, LucideIcon> = {
  play: Play,
  timer: Timer,
  target: Target,
  alert: AlertTriangle,
  shirt: Shirt,
  heart: HeartPulse,
  swap: Repeat,
  ban: Ban,
  calendar: CalendarClock,
  flame: Flame,
  users: Users,
  megaphone: Megaphone,
  party: PartyPopper,
};

export const NOTE_TONES: { id: ObsNoteTone; label: string; swatch: string }[] = [
  { id: 'gold', label: 'Daurat', swatch: '#FBBF24' },
  { id: 'red', label: 'Vermell', swatch: '#EF4444' },
  { id: 'blue', label: 'Blau', swatch: '#3B82F6' },
  { id: 'green', label: 'Verd', swatch: '#10B981' },
];

export interface NotePreset {
  id: string;
  title: string;
  text: string;
  icon: keyof typeof NOTE_ICONS;
  tone: ObsNoteTone;
  /** The team chosen in the panel is added to the text (penalty, change…). */
  team?: boolean;
}

/** One tap = on air. «Pròxim partit» is built from the calendar by the panel. */
export const NOTE_PRESETS: NotePreset[] = [
  { id: 'second', title: 'Segona part', text: 'Comença la segona meitat del partit', icon: 'play', tone: 'gold' },
  { id: 'last2', title: 'Últims 2 minuts', text: 'Tot per decidir', icon: 'timer', tone: 'red' },
  { id: 'last1', title: 'Últim minut', text: 'Queda un minut per al final', icon: 'timer', tone: 'red' },
  { id: 'penalty', title: 'Penal!', text: '', icon: 'target', tone: 'red', team: true },
  { id: 'double', title: 'Doble penal', text: 'Sisena falta: llançament des de 10 metres', icon: 'target', tone: 'red', team: true },
  { id: 'five', title: '5 faltes', text: 'La pròxima falta és doble penal', icon: 'alert', tone: 'gold', team: true },
  { id: 'goalie', title: 'Porter-jugador', text: 'Ataquen amb cinc jugadors de camp', icon: 'shirt', tone: 'blue', team: true },
  { id: 'change', title: 'Canvi', text: '', icon: 'swap', tone: 'blue', team: true },
  { id: 'injury', title: 'Lesió', text: 'Partit aturat', icon: 'heart', tone: 'red' },
  { id: 'resume', title: 'Es reprèn el partit', text: 'Tornem-hi!', icon: 'play', tone: 'green' },
  { id: 'disallowed', title: 'Gol anul·lat', text: '', icon: 'ban', tone: 'red', team: true },
  { id: 'tight', title: 'Partit igualat', text: 'Qualsevol dels dos el pot guanyar', icon: 'flame', tone: 'gold' },
  { id: 'crowd', title: 'Gràcies per venir!', text: 'Quin ambient a la grada', icon: 'users', tone: 'gold' },
  { id: 'follow', title: 'Segueix-nos', text: '@lleidaleague a Instagram i TikTok', icon: 'megaphone', tone: 'gold' },
];

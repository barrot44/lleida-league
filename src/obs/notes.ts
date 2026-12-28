import { AlertTriangle, CalendarClock, Crown, Flame, Goal, HeartPulse, ListOrdered, Medal, Megaphone, PartyPopper, Play, Shield, Swords, Timer, TrendingUp, Trophy, Users, type LucideIcon } from 'lucide-react';
import type { ObsNoteTone } from '@/obs/types';

/** Small notices shown under the scoreboard during the match («Durant el partit»). */

export const NOTE_ICONS: Record<string, LucideIcon> = {
  goal: Goal,
  medal: Medal,
  crown: Crown,
  trophy: Trophy,
  table: ListOrdered,
  streak: TrendingUp,
  versus: Swords,
  shield: Shield,
  calendar: CalendarClock,
  cards: AlertTriangle,
  play: Play,
  timer: Timer,
  heart: HeartPulse,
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

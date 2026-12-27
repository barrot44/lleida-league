import { useState } from 'react';
import { Check, Copy, ImageDown, SquarePlay } from 'lucide-react';
import type { Match } from '@/types';
import { CATEGORY_BY_ID } from '@/config/site';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { YT_TITLE_MAX, youtubeLiveDescription, youtubeLiveTitle } from '@/lib/youtube';
import { LiveThumbnailModal } from '@/components/admin/LiveThumbnail';
import { cn } from '@/lib/utils';

/** «2026-12-28» → «28/12». */
const dayMonth = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / no permission: a hidden textarea still works.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

interface Props {
  matches: Match[];
  /** The match on the scoreboard right now, marked in the list. */
  currentId?: string;
  className?: string;
}

/** The title of the YouTube live of each match (one click copies) and one description, the same for every live. */
export function YoutubeTitles({ matches, currentId, className }: Props) {
  const teams = useLeagueStore((s) => s.teams);
  const toast = useUiStore((s) => s.toast);
  const [copied, setCopied] = useState<string | null>(null);
  const [thumbFor, setThumbFor] = useState<Match | null>(null);
  const teamOf = (id: string) => teams.find((t) => t.id === id);
  const thumbHome = thumbFor && teamOf(thumbFor.homeTeamId);
  const thumbAway = thumbFor && teamOf(thumbFor.awayTeamId);

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
      toast(key === 'desc' ? 'Descripció copiada.' : 'Títol copiat.');
    } else toast('No s’ha pogut copiar. Selecciona el text i copia’l a mà.', 'error');
  };

  return (
    <section className={cn('rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4', className)} data-yt-titles>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg">
          <SquarePlay size={18} className="text-red-500" /> Títols per a YouTube
        </h3>
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => void copy('desc', youtubeLiveDescription())}>
          {copied === 'desc' ? <Check size={14} /> : <Copy size={14} />} Copia la descripció
        </button>
      </div>
      <p className="mb-3 text-xs text-slate-500">
        Un títol i una miniatura per a cada directe. La descripció és la mateixa per a tots: diu que l’MVP es vota amb el QR de la pantalla o amb l’enllaç.
      </p>
      {matches.length === 0 ? (
        <p className="rounded-xl bg-black/20 px-3 py-3 text-sm text-slate-500">No hi ha cap partit pendent. Quan n’hi hagi de programats, aquí sortirà el títol de cada directe.</p>
      ) : (
        <ul className="space-y-1.5">
          {matches.map((m) => {
            const title = youtubeLiveTitle(m, teams);
            const key = `live-${m.id}`;
            return (
              <li key={m.id} className={cn('flex items-center gap-2 rounded-xl bg-black/20 py-1.5 pl-3 pr-1.5', m.id === currentId && 'ring-1 ring-red-500/50')}>
                <span className="w-24 shrink-0 leading-tight">
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">{CATEGORY_BY_ID[m.category].short}</span>
                  <span className={cn('block text-[10px] font-bold', m.id === currentId ? 'text-red-400' : 'text-slate-600')}>
                    {m.id === currentId ? 'Al marcador' : [dayMonth(m.date), m.time].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="min-w-0 flex-1 select-all truncate text-sm text-white" title={title}>
                  {title}
                </span>
                <span className={cn('shrink-0 text-[10px] tabular-nums', title.length > YT_TITLE_MAX - 10 ? 'text-amber-300' : 'text-slate-600')}>{title.length}</span>
                <button
                  type="button"
                  className="btn-ghost shrink-0 !px-2.5 !py-2 text-xs"
                  aria-label={`Miniatura del directe ${title}`}
                  title="Miniatura per a YouTube (1280 × 720)"
                  disabled={!teamOf(m.homeTeamId) || !teamOf(m.awayTeamId)}
                  onClick={() => setThumbFor(m)}
                >
                  <ImageDown size={14} /> <span className="hidden sm:inline">Miniatura</span>
                </button>
                <button type="button" className="btn-ghost shrink-0 !p-2" aria-label={`Copia el títol del directe ${title}`} onClick={() => void copy(key, title)}>
                  {copied === key ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {thumbFor && thumbHome && thumbAway && <LiveThumbnailModal match={thumbFor} home={thumbHome} away={thumbAway} open onClose={() => setThumbFor(null)} />}
    </section>
  );
}

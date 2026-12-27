import { useState } from 'react';
import { Check, Copy, SquarePlay } from 'lucide-react';
import type { Match } from '@/types';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { YT_TITLE_MAX, youtubeDescription, youtubeTitles } from '@/lib/youtube';
import { cn } from '@/lib/utils';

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

/** Titles (and a description) for the YouTube channel, made from this match. One click copies. */
export function YoutubeTitles({ match, className }: { match: Match; className?: string }) {
  const teams = useLeagueStore((s) => s.teams);
  const players = useLeagueStore((s) => s.players);
  const toast = useUiStore((s) => s.toast);
  const [copied, setCopied] = useState<string | null>(null);
  const titles = youtubeTitles(match, teams, players);

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
      toast(key === 'desc' ? 'Descripció copiada.' : 'Títol copiat.');
    } else toast('No s’ha pogut copiar. Selecciona el text i copia’l a mà.', 'error');
  };

  return (
    <section className={cn('rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg">
          <SquarePlay size={18} className="text-red-500" /> Títols per a YouTube
        </h3>
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => void copy('desc', youtubeDescription(match, teams, players))}>
          {copied === 'desc' ? <Check size={14} /> : <Copy size={14} />} Copia la descripció
        </button>
      </div>
      <ul className="space-y-1.5">
        {titles.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-xl bg-black/20 py-1.5 pl-3 pr-1.5">
            <span className="w-24 shrink-0 text-[10px] font-black uppercase tracking-widest text-slate-500">{t.label}</span>
            <span className="min-w-0 flex-1 select-all truncate text-sm text-white" title={t.title}>
              {t.title}
            </span>
            <span className={cn('shrink-0 text-[10px] tabular-nums', t.title.length > YT_TITLE_MAX - 10 ? 'text-amber-300' : 'text-slate-600')}>{t.title.length}</span>
            <button type="button" className="btn-ghost shrink-0 !p-2" aria-label={`Copia el títol: ${t.label}`} onClick={() => void copy(t.id, t.title)}>
              {copied === t.id ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

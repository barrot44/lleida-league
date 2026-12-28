import { useMemo, useRef, useState } from 'react';
import { FileVideo, Loader2, Pencil, Save, Trash2, Video, X } from 'lucide-react';
import type { CategoryId, VideoItem } from '@/types';
import { Field, SectionCard } from '@/components/admin/fields';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SmartImage } from '@/components/ui/SmartImage';
import { CATEGORIES, CATEGORY_BY_ID } from '@/config/site';
import { useLookups } from '@/hooks/useLeagueView';
import { PROVIDER_LABEL, parseVideo } from '@/lib/video';
import { formatDateShort, matchTimestamp, toISODate, uid } from '@/lib/utils';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { compressVideo } from '@/lib/compress';
import { deleteVideoFile, uploadVideo } from '@/lib/videos';
import { uploadImage } from '@/lib/upload';
import { youtubeTitles } from '@/lib/youtube';
import { roundShort } from '@/lib/bracket';

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const titleFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

const blank = (): VideoItem => ({ id: uid('v'), title: '', url: '', category: 'senior', date: toISODate(new Date()) });

export function VideoManager() {
  const videos = useLeagueStore((s) => s.videos);
  const matches = useLeagueStore((s) => s.matches);
  const teams = useLeagueStore((s) => s.teams);
  const players = useLeagueStore((s) => s.players);
  const upsertVideo = useLeagueStore((s) => s.upsertVideo);
  const deleteVideo = useLeagueStore((s) => s.deleteVideo);
  const toast = useUiStore((s) => s.toast);
  const { teamMap } = useLookups();

  const [form, setForm] = useState<VideoItem>(blank);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<VideoItem | null>(null);
  const patch = (p: Partial<VideoItem>) => setForm((f) => ({ ...f, ...p }));
  const parsed = parseVideo(form.url);
  // Titles made from the linked match (same as the YouTube ones, without the live / short ones).
  const linkedMatch = form.matchId ? matches.find((m) => m.id === form.matchId) : undefined;
  const suggestions = linkedMatch ? youtubeTitles(linkedMatch, teams, players).filter((t) => t.id === 'summary' || t.id === 'goals' || t.id === 'mvp') : [];
  const pickMatch = (matchId: string | undefined) => {
    const m = matchId ? matches.find((x) => x.id === matchId) : undefined;
    const auto = m ? youtubeTitles(m, teams, players).find((t) => t.id === 'summary')?.title : undefined;
    const prevAuto = linkedMatch ? youtubeTitles(linkedMatch, teams, players).map((t) => t.title) : [];
    // Fill the title when it is empty, a file name or a previous suggestion; never over one typed by hand.
    const replace = !form.title.trim() || prevAuto.includes(form.title) || (parsed.provider === 'file' && !/·/.test(form.title));
    patch({ matchId, ...(auto && replace ? { title: auto } : {}) });
  };

  // Video file from this device: compressed here, then uploaded to the «videos» bucket with a thumbnail.
  const fileRef = useRef<HTMLInputElement>(null);
  const [up, setUp] = useState<{ stage: 'compress' | 'upload'; p: number; name: string } | null>(null);
  const [info, setInfo] = useState('');
  const pickFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name)) return toast('Tria un fitxer de vídeo.', 'error');
    setInfo('');
    try {
      setUp({ stage: 'compress', p: 0, name: file.name });
      const c = await compressVideo(file, { onProgress: (p) => setUp({ stage: 'compress', p, name: file.name }) });
      setUp({ stage: 'upload', p: 0, name: file.name });
      const url = await uploadVideo(c.file, (p) => setUp({ stage: 'upload', p, name: file.name }));
      const posterUrl = c.poster ? await uploadImage(new File([c.poster], 'portada.webp', { type: 'image/webp' }), 'photo', 'videos').catch(() => undefined) : undefined;
      patch({ url, posterUrl, vertical: c.height > c.width, title: form.title.trim() || titleFromFile(file.name) });
      const size = c.untouched ? `${mb(c.file.size)} (ja era lleuger)` : `${mb(file.size)} → ${mb(c.file.size)}`;
      setInfo(`${size} · ${Math.min(c.width, c.height)}p · ${Math.floor(c.seconds / 60)}:${String(Math.round(c.seconds % 60)).padStart(2, '0')}`);
      toast('Vídeo pujat. Revisa el títol i prem «Afegeix el vídeo».');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No s’ha pogut pujar el vídeo.', 'error');
    } finally {
      setUp(null);
    }
  };

  const candidates = useMemo(
    () =>
      form.category === 'general'
        ? []
        : matches
            .filter((m) => m.category === form.category && (!form.matchday || m.matchday === form.matchday))
            .sort((a, b) => matchTimestamp(a) - matchTimestamp(b)),
    [matches, form.category, form.matchday],
  );

  const reset = () => {
    setForm(blank());
    setEditing(false);
    setInfo('');
  };

  const save = () => {
    if (up) return toast('Espera que acabi de pujar el vídeo.', 'error');
    if (!/^(https?:\/\/|blob:)/i.test(form.url.trim())) return toast('Enganxa l’enllaç complet del vídeo (https://…) o puja’n un.', 'error');
    if (!form.title.trim()) return toast('Posa un títol al vídeo.', 'error');
    const before = videos.find((v) => v.id === form.id);
    // A different file replaced an uploaded one: the old file goes.
    if (before && before.url !== form.url.trim() && parseVideo(before.url).provider === 'file') void deleteVideoFile(before.url).catch(() => {});
    const isFile = parseVideo(form.url).provider === 'file';
    upsertVideo({ ...form, url: form.url.trim(), title: form.title.trim(), posterUrl: isFile ? form.posterUrl : undefined, vertical: isFile ? form.vertical : undefined });
    toast(editing ? 'Vídeo actualitzat.' : 'Vídeo afegit!');
    reset();
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title={editing ? 'Edita el vídeo' : 'Afegeix un vídeo o resum'}
        actions={
          editing && (
            <button className="btn-ghost !py-1.5 text-xs" onClick={reset}>
              <X size={14} /> Cancel·la l’edició
            </button>
          )
        }
      >
        <div className="grid gap-6 md:grid-cols-[260px_1fr]">
          <div className="space-y-3">
          <div className="aspect-video overflow-hidden rounded-2xl border border-white/10 bg-pitch/60">
            {up ? (
              <div className="grid h-full place-items-center px-4 text-center text-xs text-slate-300">
                <span className="space-y-2">
                  <Loader2 size={26} className="mx-auto animate-spin text-amber-400" />
                  <span className="block font-bold">{up.stage === 'compress' ? 'Comprimint' : 'Pujant'}… {Math.round(up.p * 100)}%</span>
                  <span className="mx-auto block h-1.5 w-40 overflow-hidden rounded-full bg-white/10">
                    <span className="block h-full bg-amber-400 transition-all" style={{ width: `${up.p * 100}%` }} />
                  </span>
                  <span className="block truncate text-slate-500">{up.name}</span>
                </span>
              </div>
            ) : parsed.provider === 'file' ? (
              <video key={form.url} src={form.url} poster={form.posterUrl} controls playsInline preload="metadata" className="h-full w-full bg-black object-contain" />
            ) : parsed.thumbnail ? (
              <SmartImage key={parsed.thumbnail} src={parsed.thumbnail} alt="Previsualització" seed={form.id} className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full place-items-center px-3 text-center text-xs text-slate-500">
                <span>
                  <Video size={30} className="mx-auto mb-2" />
                  {form.url ? `${PROVIDER_LABEL[parsed.provider]}${parsed.embedUrl ? ' · es reproduirà dins la web' : ' · s’obrirà en una pestanya nova'}` : 'La miniatura apareix en enganxar l’enllaç'}
                </span>
              </div>
            )}
          </div>
          <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} aria-label="Vídeo des del dispositiu" />
          <button type="button" className="btn-ghost w-full" disabled={!!up} onClick={() => fileRef.current?.click()}>
            <FileVideo size={16} /> {up ? 'Treballant…' : 'Puja un vídeo'}
          </button>
          <p className="text-[11px] leading-snug text-slate-500">{info || 'Es comprimeix sol abans de pujar-lo (MP4 a 720p, màxim 45 MB). Millor des de Chrome o Edge.'}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Enllaç del vídeo" className="sm:col-span-2" hint="YouTube (vídeo, short o directe), TikTok o Instagram (reel). O puja’n un des del dispositiu i s’omple sol.">
              <input className="input" value={form.url} onChange={(e) => patch({ url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" />
            </Field>
            <Field label="Títol" className="sm:col-span-2">
              <input className="input" value={form.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Resum de la jornada 7 · Senior" />
              {suggestions.length > 0 && (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {suggestions.map((s) => (
                    <button key={s.id} type="button" onClick={() => patch({ title: s.title })} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${form.title === s.title ? 'border-amber-400/70 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-300 hover:border-amber-400/50'}`} title={s.title}>
                      {s.label}
                    </button>
                  ))}
                </span>
              )}
            </Field>
            <Field label="Categoria">
              <select className="input" value={form.category} onChange={(e) => patch({ category: e.target.value as CategoryId | 'general', matchId: undefined })}>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
                <option value="general">General</option>
              </select>
            </Field>
            <Field label="Jornada (opcional)">
              <input type="number" min={1} className="input" value={form.matchday ?? ''} onChange={(e) => patch({ matchday: e.target.value ? Number(e.target.value) : undefined, matchId: undefined })} />
            </Field>
            {form.category !== 'general' && (
              <Field label="Partit (opcional)" className="sm:col-span-2" hint="Si el lligues a un partit, el vídeo també apareixerà a la seva fitxa.">
                <select className="input" value={form.matchId ?? ''} onChange={(e) => pickMatch(e.target.value || undefined)}>
                  <option value="">—</option>
                  {candidates.map((m) => (
                    <option key={m.id} value={m.id}>
                      {roundShort(m)} · {teamMap.get(m.homeTeamId)?.shortName} vs {teamMap.get(m.awayTeamId)?.shortName} · {formatDateShort(m.date)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Data">
              <input type="date" className="input" value={form.date} onChange={(e) => patch({ date: e.target.value })} />
            </Field>
            <div className="flex items-end">
              <button className="btn-gold" onClick={save}>
                <Save size={16} /> {editing ? 'Desa els canvis' : 'Afegeix el vídeo'}
              </button>
            </div>
          </div>
        </div>
      </SectionCard>

      <div>
        <p className="label">{videos.length} vídeos publicats</p>
        <ul className="space-y-2">
          {[...videos]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((v) => {
              const p = parseVideo(v.url);
              return (
                <li key={v.id} className="card flex items-center gap-4 p-3">
                  <div className="aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-pitch">
                    {p.thumbnail || v.posterUrl ? <SmartImage src={(p.thumbnail || v.posterUrl) as string} alt="" seed={v.id} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-[10px] font-bold text-slate-500">{PROVIDER_LABEL[p.provider]}</div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-white">{v.title}</p>
                    <p className="truncate text-xs text-slate-500">
                      {v.category === 'general' ? 'General' : CATEGORY_BY_ID[v.category].short}
                      {v.matchday ? ` · J${v.matchday}` : ''} · {formatDateShort(v.date)} · {PROVIDER_LABEL[p.provider]}
                    </p>
                  </div>
                  <button
                    className="btn-ghost !p-2.5"
                    aria-label={`Edita ${v.title}`}
                    onClick={() => {
                      setForm(v);
                      setEditing(true);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  <button className="btn-danger !p-2.5" aria-label={`Elimina ${v.title}`} onClick={() => setRemoving(v)}>
                    <Trash2 size={15} />
                  </button>
                </li>
              );
            })}
        </ul>
      </div>

      <ConfirmDialog
        open={!!removing}
        title="Elimina el vídeo"
        message={`Vols treure «${removing?.title ?? ''}» de la web?${removing && parseVideo(removing.url).provider === 'file' ? ' El fitxer pujat també s’esborrarà.' : ''}`}
        confirmLabel="Elimina"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) {
            deleteVideo(removing.id);
            if (parseVideo(removing.url).provider === 'file') void deleteVideoFile(removing.url).catch(() => {});
          }
          setRemoving(null);
          toast('Vídeo eliminat.');
        }}
      />
    </div>
  );
}

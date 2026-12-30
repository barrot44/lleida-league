import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Clapperboard, Coffee, Link2, ListChecks, Loader2, Maximize2, Megaphone, Play, Square, Trash2, Upload, Volume1 } from 'lucide-react';
import type { ObsVideoItem } from '@/obs/types';
import { useObsStore } from '@/obs/useObsStore';
import { useUiStore } from '@/store/useUiStore';
import { useNow } from '@/hooks/useNow';
import { useExecStatus } from '@/components/admin/obs/useScenes';
import { SectionCard } from '@/components/admin/fields';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { useObsActions } from '@/components/admin/obs/useObsActions';
import { supabaseEnabled } from '@/lib/supabase';
import { Toggle } from '@/components/admin/obs/Toggle';
import { compressVideo } from '@/lib/compress';
import { MAX_VIDEO_MB, VIDEO_LEAD_MS, alwaysFull, deleteVideoFile, fmtSeconds, halftimeItems, newVideoItem, readDuration, totalSeconds, uploadVideo, videoPosition } from '@/lib/videos';
import { cn, uid } from '@/lib/utils';

type Actions = ReturnType<typeof useObsActions>;
type Kind = ObsVideoItem['kind'];

const LEVELS = [0.25, 0.5, 0.75, 1];

/** Tiny drawing of each layout, so the choice reads at a glance. */
function LayoutIcon({ split }: { split: boolean }) {
  return (
    <span className="relative block h-9 w-16 shrink-0 overflow-hidden rounded-md border border-white/20 bg-slate-900">
      {split ? (
        <>
          <span className="absolute left-[3px] top-[3px] h-[22px] w-[40px] rounded-[3px] bg-amber-400/80" />
          <span className="absolute bottom-[3px] right-[3px] h-[12px] w-[18px] rounded-[2px] border border-amber-200 bg-sky-500/80" />
        </>
      ) : (
        <span className="absolute inset-[3px] rounded-[3px] bg-amber-400/80" />
      )}
    </span>
  );
}

const titleFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Vídeo';

/** Full-screen videos for the live (intros, promos) and sponsor ads, played by the overlay inside OBS. */
export function VideoControls({ actions }: { actions: Actions }) {
  const toast = useUiStore((s) => s.toast);
  const videos = useObsStore((s) => s.state.videos);
  const now = useNow(500);
  const exec = useExecStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('video');
  const [upload, setUpload] = useState<{ name: string; p: number; compressing?: boolean } | null>(null);
  const [link, setLink] = useState('');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ObsVideoItem | null>(null);
  /** Ticked rows, played with «Seleccionats» in the order of the lists. */
  const [picked, setPicked] = useState<string[]>([]);

  const set = (fn: (v: typeof videos) => typeof videos) => actions.update((s) => ({ ...s, videos: fn(s.videos) }));
  const play = (items: ObsVideoItem[]) => set((v) => ({ ...v, playing: { id: uid('play'), at: Date.now() + VIDEO_LEAD_MS, items } }));
  const stop = () => set((v) => ({ ...v, playing: null }));

  const playing = videos.playing;
  const pos = videoPosition(playing, now);
  const onAir = !!playing && (pos !== null || now < playing.at);
  const current = playing && pos ? playing.items[pos.index] : null;
  const total = playing ? totalSeconds(playing.items) : 0;

  const lib = videos.library;
  const ads = lib.filter((v) => v.kind === 'ad');
  const clips = lib.filter((v) => v.kind === 'video');
  const order = [...clips, ...ads];
  const selected = order.filter((v) => picked.includes(v.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const ht = videos.halftime;
  const htItems = halftimeItems(videos);
  const setHt = (patch: Partial<typeof ht>) => set((v) => ({ ...v, halftime: { ...v.halftime, ...patch } }));
  const count = (items: ObsVideoItem[]) => `${items.length} · ${fmtSeconds(totalSeconds(items))}`;

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      try {
        setUpload({ name: file.name, p: 0 });
        let src = file;
        // Too heavy for the bucket: compressed here first, keeping 1080p for the big screen.
        if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
          setUpload({ name: file.name, p: 0, compressing: true });
          src = (await compressVideo(file, { maxMB: 48, maxLongSide: 1920, maxBitrate: 6_000_000, onProgress: (p) => setUpload({ name: file.name, p, compressing: true }) })).file;
        }
        const seconds = await readDuration(src);
        const url = await uploadVideo(src, (p) => setUpload({ name: file.name, p }));
        const item = newVideoItem(titleFromFile(file.name), url, kind, seconds);
        set((v) => ({ ...v, library: [...v.library, item] }));
        toast(`«${item.title}» afegit (${fmtSeconds(seconds)}).`);
      } catch (e) {
        toast(e instanceof Error ? e.message : 'No s’ha pogut afegir el vídeo.', 'error');
      }
    }
    setUpload(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const addLink = async () => {
    const url = link.trim();
    if (!/^https?:\/\//i.test(url)) return toast('Enganxa un enllaç directe a un fitxer de vídeo (https://…mp4).', 'error');
    setAdding(true);
    try {
      const seconds = await readDuration(url);
      const name = decodeURIComponent(url.split('?')[0].split('/').pop() || 'Vídeo');
      set((v) => ({ ...v, library: [...v.library, newVideoItem(titleFromFile(name), url, kind, seconds)] }));
      setLink('');
      toast('Vídeo afegit.');
    } catch (e) {
      toast(e instanceof Error ? `${e.message} (cal un enllaç directe al fitxer, no una pàgina de YouTube).` : 'No s’ha pogut afegir.', 'error');
    } finally {
      setAdding(false);
    }
  };

  const move = (id: string, dir: -1 | 1) =>
    set((v) => {
      const list = [...v.library];
      const i = list.findIndex((x) => x.id === id);
      // Swap with the nearest item of the same kind, so each list keeps its own order.
      let j = i + dir;
      while (j >= 0 && j < list.length && list[j].kind !== list[i].kind) j += dir;
      if (i < 0 || j < 0 || j >= list.length) return v;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...v, library: list };
    });

  const rename = (id: string, title: string) => set((v) => ({ ...v, library: v.library.map((x) => (x.id === id ? { ...x, title } : x)) }));
  const toggleFull = (id: string) => set((v) => ({ ...v, library: v.library.map((x) => (x.id === id ? { ...x, full: !alwaysFull(x) } : x)) }));

  const remove = async (item: ObsVideoItem) => {
    set((v) => ({ ...v, library: v.library.filter((x) => x.id !== item.id) }));
    setPicked((p) => p.filter((x) => x !== item.id));
    try {
      await deleteVideoFile(item.url);
      toast('Vídeo esborrat.', 'info');
    } catch {
      toast('Tret de la llista (el fitxer no s’ha pogut esborrar del servidor).', 'info');
    }
  };

  const row = (item: ObsVideoItem, i: number, list: ObsVideoItem[]) => {
    const live = current?.id === item.id && onAir;
    const on = picked.includes(item.id);
    return (
      <li key={item.id} className={cn('flex items-center gap-2 rounded-2xl border px-3 py-2', live ? 'border-red-500/50 bg-red-500/[0.08]' : on ? 'border-amber-400/50 bg-amber-400/[0.06]' : 'border-white/10 bg-white/[0.03]')}>
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-label={`Selecciona ${item.title}`}
          onClick={() => toggle(item.id)}
          className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 transition', on ? 'border-amber-400 bg-amber-400 text-slate-950' : 'border-white/25 hover:border-amber-300')}
        >
          {on && <Check size={14} strokeWidth={3} />}
        </button>
        {item.kind === 'ad' ? <Megaphone size={16} className="shrink-0 text-amber-300" /> : <Clapperboard size={16} className="shrink-0 text-cyan-300" />}
        <input className="min-w-0 flex-1 bg-transparent text-sm font-bold text-white outline-none focus:text-amber-200" value={item.title} onChange={(e) => rename(item.id, e.target.value)} aria-label="Nom del vídeo" />
        {videos.split && (
          <button
            type="button"
            role="switch"
            aria-checked={alwaysFull(item)}
            onClick={() => toggleFull(item.id)}
            title={alwaysFull(item) ? 'Surt sempre a pantalla completa (prem per posar-lo amb la càmera)' : 'Surt amb la càmera petita (prem perquè surti a pantalla completa)'}
            aria-label={`${item.title}: sempre a pantalla completa`}
            data-full-toggle
            className={cn('flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition', alwaysFull(item) ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-200' : 'border-white/10 text-slate-500 hover:text-white')}
          >
            <Maximize2 size={12} /> {alwaysFull(item) ? 'Pantalla completa' : 'Amb càmera'}
          </button>
        )}
        <span className="shrink-0 font-mono text-xs text-slate-400">{fmtSeconds(item.seconds)}</span>
        <button className="btn-ghost !p-1.5" disabled={i === 0} onClick={() => move(item.id, -1)} aria-label={`Puja ${item.title}`}>
          <ArrowUp size={14} />
        </button>
        <button className="btn-ghost !p-1.5" disabled={i === list.length - 1} onClick={() => move(item.id, 1)} aria-label={`Baixa ${item.title}`}>
          <ArrowDown size={14} />
        </button>
        <button className="btn-ghost !p-1.5 hover:!text-red-300" onClick={() => setRemoving(item)} aria-label={`Esborra ${item.title}`}>
          <Trash2 size={14} />
        </button>
        <button className={cn('btn !px-3 !py-1.5 text-xs', live ? 'bg-red-500 text-white' : 'btn-gold')} onClick={() => play([item])}>
          <Play size={13} /> {live ? 'En antena' : 'Emet'}
        </button>
      </li>
    );
  };

  return (
    <SectionCard
      title="Anuncis i vídeos"
      actions={
        onAir ? (
          <button className="btn-danger !py-2" onClick={stop}>
            <Square size={15} /> Atura
          </button>
        ) : undefined
      }
    >
      {onAir && playing && (
        <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/[0.07] p-3">
          <p className="flex items-center gap-2 text-sm font-bold text-white">
            <span className="h-2 w-2 animate-pulse-live rounded-full bg-red-500" />
            {current ? current.title : 'Comença…'}
            {playing.items.length > 1 && pos && <span className="text-xs font-semibold text-slate-400">({pos.index + 1} de {playing.items.length})</span>}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500" style={{ width: `${pos ? ((total - pos.left) / Math.max(1, total)) * 100 : 0}%` }} />
          </div>
          <p className="mt-1 text-right font-mono text-xs text-slate-400">queden {fmtSeconds(pos?.left ?? total)}</p>
        </div>
      )}

      <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3" data-ad-layout>
        <p className="label">Com surten els vídeos i anuncis</p>
        <div role="radiogroup" aria-label="Com surten els vídeos i anuncis" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              [false, 'Pantalla completa', 'El vídeo tapa tota la pantalla'],
              [true, 'Anunci + càmera', 'Vídeo gran i la càmera petita a baix a la dreta'],
            ] as const
          ).map(([split, label, hint]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={videos.split === split}
              onClick={() => set((v) => ({ ...v, split }))}
              className={cn('flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition', videos.split === split ? 'border-amber-400 bg-amber-400/15' : 'border-white/10 hover:border-white/25')}
            >
              <LayoutIcon split={split} />
              <span className="leading-tight">
                <span className={cn('block text-sm font-black', videos.split === split ? 'text-amber-200' : 'text-slate-200')}>{label}</span>
                <span className="block text-[11px] text-slate-500">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        {videos.split && (
          <p className={cn('mt-2 text-[11px] leading-relaxed', exec?.connected ? 'text-emerald-300/90' : 'text-amber-200/90')}>
            {exec?.connected
              ? 'OBS està connectat: mentre surt qualsevol vídeo o anunci, OBS posa tota la imatge de la càmera, petita, dins el requadre. Les intros (i els que marquis amb «Pantalla completa») surten sempre a tota la pantalla.'
              : 'Perquè al requadre petit hi surti tota la imatge de la càmera, la capa d’OBS ha d’estar connectada: a «Connexió amb OBS», connecta’t des de l’ordinador d’OBS i prem «Afegeix la capa a l’escena actual». Si no, al requadre només es veu la cantonada de baix a la dreta de la càmera.'}
          </p>
        )}
      </div>

      {lib.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="btn-gold" onClick={() => play(order)}>
              <Play size={16} /> Reprodueix-ho tot · {count(order)}
            </button>
            <button className={cn('btn', selected.length ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300' : 'btn-ghost')} disabled={!selected.length} onClick={() => play(selected)}>
              <ListChecks size={16} /> {selected.length ? `Seleccionats · ${count(selected)}` : 'Marca’n per reproduir-los'}
            </button>
          </div>
          {ads.length > 0 && (
            <button className="btn-ghost w-full !py-2 text-xs" onClick={() => play(ads)}>
              <Megaphone size={14} /> Només la tanda d’anuncis · {count(ads)}
            </button>
          )}
          <div className="flex justify-end gap-3 text-[11px] font-bold uppercase tracking-wider">
            <button className="text-slate-400 hover:text-white" onClick={() => setPicked(order.map((v) => v.id))}>
              Marca’ls tots
            </button>
            <button className="text-slate-400 hover:text-white disabled:opacity-40" disabled={!picked.length} onClick={() => setPicked([])}>
              Desmarca’ls
            </button>
          </div>
        </div>
      )}

      <div className="mb-3 rounded-2xl border border-amber-400/30 bg-amber-400/[0.06] p-3">
        <Toggle checked={videos.kickoff.auto} onChange={(v) => set((x) => ({ ...x, kickoff: { ...x.kickoff, auto: v, id: x.kickoff.id ?? clips[0]?.id ?? null } }))} label="Intro del directe en començar el partit" hint="En passar de «Prepartit» a «Partit» (Situacions del partit) sona aquest vídeo i després queda el partit." />
        {videos.kickoff.auto && (
          <select className="input mt-3 !py-2 text-sm" value={videos.kickoff.id ?? ''} onChange={(e) => set((x) => ({ ...x, kickoff: { ...x.kickoff, id: e.target.value || null } }))} aria-label="Vídeo de la intro">
            <option value="">— Tria el vídeo —</option>
            {lib.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title} · {fmtSeconds(v.seconds)}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mb-4 rounded-2xl border border-purple-400/30 bg-purple-400/[0.06] p-3">
        <Toggle checked={ht.auto} onChange={(v) => setHt({ auto: v })} label="Descans automàtic" hint="En prémer «Descans» (Situacions del partit) sonen sols; després queda la pantalla de descans." />
        {ht.auto && (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(
                [
                  ['ads', 'Només els anuncis'],
                  ['all', 'Tots els vídeos'],
                  ['picked', 'Els marcats'],
                ] as const
              ).map(([m, label]) => (
                <button key={m} onClick={() => setHt(m === 'picked' ? { mode: m, ids: picked.length ? picked : ht.ids } : { mode: m })} className={cn('rounded-lg border px-3 py-1.5 text-xs font-bold transition', ht.mode === m ? 'border-purple-300 bg-purple-400/20 text-purple-100' : 'border-white/10 text-slate-400 hover:text-white')}>
                  {label}
                </button>
              ))}
              {ht.mode === 'picked' && (
                <button className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white disabled:opacity-40" disabled={!picked.length} onClick={() => setHt({ ids: picked })}>
                  Desa els marcats ara ({picked.length})
                </button>
              )}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-purple-100/80">
              <Coffee size={13} /> Al descans: {htItems.length ? `${htItems.map((v) => v.title).join(' → ')} · ${fmtSeconds(totalSeconds(htItems))}` : 'cap vídeo (tria’n o marca’n)'}
            </p>
          </>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <p className="label flex items-center gap-1.5">
            <Clapperboard size={13} /> Vídeos (intro, promos…)
          </p>
          {clips.length ? <ul className="space-y-1.5">{clips.map((v, i) => row(v, i, clips))}</ul> : <p className="text-xs text-slate-500">Encara no n’hi ha cap.</p>}
        </div>
        <div>
          <p className="label flex items-center gap-1.5">
            <Megaphone size={13} /> Anuncis de patrocinadors
          </p>
          {ads.length ? <ul className="space-y-1.5">{ads.map((v, i) => row(v, i, ads))}</ul> : <p className="text-xs text-slate-500">Encara no n’hi ha cap. A la tanda surten tots seguits, en aquest ordre.</p>}
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-white/10 bg-pitch/50 p-3">
        <div className="mb-3 flex gap-1.5">
          {(
            [
              ['video', 'Vídeo', Clapperboard],
              ['ad', 'Anunci de patrocinador', Megaphone],
            ] as const
          ).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setKind(k)} className={cn('flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition', kind === k ? 'border-amber-400 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-400 hover:text-white')}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        <input ref={fileRef} type="file" accept="video/mp4,video/webm,video/quicktime" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />
        <button
          className="flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-white/15 px-4 py-6 text-sm text-slate-300 transition hover:border-amber-400/60 hover:text-amber-100 disabled:opacity-60"
          disabled={!!upload}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void addFiles(e.dataTransfer.files);
          }}
        >
          {upload ? (
            <>
              <Loader2 size={22} className="animate-spin text-amber-300" />
              <span className="font-bold">{upload.compressing ? 'Comprimint' : 'Pujant'} «{upload.name}»… {Math.round(upload.p * 100)}%</span>
              <span className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                <span className="block h-full bg-amber-400" style={{ width: `${upload.p * 100}%` }} />
              </span>
            </>
          ) : (
            <>
              <Upload size={22} className="text-amber-300" />
              <span className="font-bold">Puja {kind === 'ad' ? 'un anunci' : 'un vídeo'} (MP4; si passa de {MAX_VIDEO_MB} MB es comprimeix sol)</span>
              <span className="text-xs text-slate-500">Toca per triar-lo o arrossega’l aquí. En pots triar diversos alhora.</span>
            </>
          )}
        </button>
        <div className="mt-3 flex gap-2">
          <input className="input !py-2 text-xs" value={link} onChange={(e) => setLink(e.target.value)} placeholder="O enganxa un enllaç directe a un .mp4" aria-label="Enllaç del vídeo" />
          <button className="btn-ghost shrink-0 !py-2 text-xs" disabled={adding || !link.trim()} onClick={() => void addLink()}>
            {adding ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Afegeix
          </button>
        </div>
        {!supabaseEnabled && <p className="mt-2 text-xs text-amber-200">Mode local: el vídeo només funciona en aquest navegador fins que el tanquis.</p>}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
          <Volume1 size={14} /> Volum
        </span>
        {LEVELS.map((v) => (
          <button key={v} onClick={() => set((x) => ({ ...x, volume: v }))} className={cn('rounded-lg border px-2.5 py-1 text-xs font-bold', videos.volume === v ? 'border-amber-400 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-400')}>
            {Math.round(v * 100)}%
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        Surten a la capa d’OBS, per sobre de tot. Perquè el so vagi al directe, a OBS obre les propietats de la font de navegador i marca <strong>«Controla l’àudio mitjançant OBS»</strong>. A la vista prèvia d’aquí només hi surt el títol: així el vídeo no es descarrega un altre cop a cada aparell.
      </p>

      <ConfirmDialog
        open={!!removing}
        title="Esborrar aquest vídeo?"
        message={`«${removing?.title ?? ''}» desapareixerà de la llista${removing?.url.includes('/storage/v1/object/public/videos/') ? ' i s’esborrarà el fitxer del servidor' : ''}.`}
        confirmLabel="Esborra’l"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const v = removing;
          setRemoving(null);
          if (v) void remove(v);
        }}
      />
    </SectionCard>
  );
}

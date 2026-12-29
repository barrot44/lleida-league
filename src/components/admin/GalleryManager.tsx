import { useRef, useState } from 'react';
import { Gauge, ImagePlus, Images, Loader2, Pencil, Save, Trash2, Upload, X } from 'lucide-react';
import type { CategoryId, GalleryItem } from '@/types';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SmartImage } from '@/components/ui/SmartImage';
import { Field, ImageInput, SectionCard } from '@/components/admin/fields';
import { CATEGORIES, CATEGORY_BY_ID } from '@/config/site';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { toISODate, uid } from '@/lib/utils';
import { isStoredPhoto, thumbFromUrl, uploadPhoto } from '@/lib/upload';
import { thumbOf } from '@/lib/images';

const blank = (): GalleryItem => ({
  id: uid('g'),
  title: '',
  imageUrl: '',
  category: 'general',
  date: toISODate(new Date()),
  caption: '',
  tags: [],
});

/** «IMG_2034.jpg» → «IMG 2034». */
const titleFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Foto';

/** Many photos at once: they share category, matchday, team, date, title and tags. */
function BulkUpload() {
  const teams = useLeagueStore((s) => s.teams);
  const upsertGallery = useLeagueStore((s) => s.upsertGallery);
  const toast = useUiStore((s) => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [meta, setMeta] = useState({ title: '', category: 'general' as CategoryId | 'general', matchday: undefined as number | undefined, teamId: undefined as string | undefined, date: toISODate(new Date()), tags: '' });
  const [run, setRun] = useState<{ done: number; total: number; failed: string[] } | null>(null);
  const [drag, setDrag] = useState(false);
  const patch = (p: Partial<typeof meta>) => setMeta((m) => ({ ...m, ...p }));

  const start = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
    if (fileRef.current) fileRef.current.value = '';
    if (!files.length) return toast('Tria una o més imatges (JPG, PNG o WebP).', 'error');
    const tags = meta.tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
    const failed: string[] = [];
    let done = 0;
    let next = 0;
    setRun({ done: 0, total: files.length, failed });
    // Three at a time: quick, without choking a phone connection.
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        const file = files[i];
        try {
          const { imageUrl, thumbUrl } = await uploadPhoto(file, 'galeria');
          const title = meta.title.trim() ? (files.length > 1 ? `${meta.title.trim()} (${i + 1})` : meta.title.trim()) : titleFromFile(file.name);
          upsertGallery({ id: uid('g'), title, imageUrl, thumbUrl, category: meta.category, matchday: meta.matchday, teamId: meta.teamId, date: meta.date, caption: '', tags });
        } catch {
          failed.push(file.name);
        }
        done++;
        setRun({ done, total: files.length, failed: [...failed] });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setRun(null);
    const ok = files.length - failed.length;
    if (failed.length) toast(`${ok} fotos afegides. No s’han pogut pujar: ${failed.slice(0, 4).join(', ')}${failed.length > 4 ? '…' : ''}`, 'error');
    else toast(`${ok} ${ok === 1 ? 'foto afegida' : 'fotos afegides'} a la galeria!`);
  };

  const busy = !!run;
  return (
    <SectionCard title="Puja moltes fotos alhora">
      <div className="grid gap-5 md:grid-cols-[260px_1fr]">
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!busy) void start(e.dataTransfer.files);
          }}
          className={`grid aspect-[4/3] place-items-center rounded-2xl border-2 border-dashed px-4 text-center transition ${drag ? 'border-amber-400 bg-amber-400/10' : 'border-white/15 bg-pitch/60 hover:border-amber-400/60'}`}
        >
          {run ? (
            <span className="space-y-2 text-sm text-slate-300">
              <Loader2 size={30} className="mx-auto animate-spin text-amber-400" />
              <span className="block font-bold">Pujant {Math.min(run.done + 1, run.total)} de {run.total}…</span>
              <span className="mx-auto block h-1.5 w-40 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full bg-amber-400 transition-all" style={{ width: `${(run.done / run.total) * 100}%` }} />
              </span>
            </span>
          ) : (
            <span className="space-y-2 text-sm text-slate-400">
              <Images size={34} className="mx-auto text-amber-400" />
              <span className="block font-bold text-white">Tria o arrossega les fotos</span>
              <span className="block text-xs">Totes les que vulguis de cop. Es redueixen soles abans de pujar-les.</span>
            </span>
          )}
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void start(e.target.files)} aria-label="Fotos per a la galeria" />
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Field label="Títol (opcional)" hint="Buit = el nom de cada fitxer. Amb títol: «Títol (1)», «Títol (2)»…">
            <input className="input" value={meta.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Jornada 5 · Senior" />
          </Field>
          <Field label="Categoria">
            <select className="input" value={meta.category} onChange={(e) => patch({ category: e.target.value as CategoryId | 'general', teamId: undefined })}>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
              <option value="general">General</option>
            </select>
          </Field>
          <Field label="Jornada (opcional)">
            <input type="number" min={1} className="input" value={meta.matchday ?? ''} onChange={(e) => patch({ matchday: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
          <Field label="Equip (opcional)">
            <select className="input" value={meta.teamId ?? ''} onChange={(e) => patch({ teamId: e.target.value || undefined })}>
              <option value="">—</option>
              {teams
                .filter((t) => meta.category === 'general' || t.category === meta.category)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Data">
            <input type="date" className="input" value={meta.date} onChange={(e) => patch({ date: e.target.value })} />
          </Field>
          <Field label="Etiquetes (separades per comes)">
            <input className="input" value={meta.tags} onChange={(e) => patch({ tags: e.target.value })} placeholder="grada, ambient" />
          </Field>
          <div className="sm:col-span-2">
            <button type="button" className="btn-gold" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> {busy ? 'Pujant…' : 'Tria les fotos'}
            </button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

/** Gallery photos still shown full size in the grids (uploaded before the small copies existed). */
const needsThumb = (g: GalleryItem) => !g.thumbUrl && isStoredPhoto(g.imageUrl);

/** Small copy for one photo, saved on the photo as it is NOW (it may have been edited in the meantime). */
async function addThumb(id: string, imageUrl: string) {
  const thumbUrl = await thumbFromUrl(imageUrl);
  const { gallery, upsertGallery } = useLeagueStore.getState();
  const cur = gallery.find((g) => g.id === id);
  if (cur && cur.imageUrl === imageUrl) upsertGallery({ ...cur, thumbUrl });
}

/** Creates the small copies the public gallery needs, three at a time, with progress. */
function ThumbsCard() {
  const gallery = useLeagueStore((s) => s.gallery);
  const toast = useUiStore((s) => s.toast);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const missing = gallery.filter(needsThumb);
  if (!missing.length && !run) return null;

  const start = async () => {
    const list = missing.map((g) => ({ id: g.id, url: g.imageUrl }));
    let next = 0;
    let done = 0;
    let failed = 0;
    setRun({ done: 0, total: list.length });
    const worker = async () => {
      while (next < list.length) {
        const { id, url } = list[next++];
        try {
          await addThumb(id, url);
        } catch {
          failed++;
        }
        setRun({ done: ++done, total: list.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setRun(null);
    if (failed) toast(`Fetes ${list.length - failed} miniatures. ${failed} no s’han pogut fer: torna-ho a provar.`, 'error');
    else toast('Galeria optimitzada: ara la web carrega fotos petites.');
  };

  return (
    <div className="card flex flex-col gap-4 border-amber-400/40 bg-amber-400/[0.06] p-5 sm:flex-row sm:items-center" data-thumbs-card>
      <Gauge size={30} className="shrink-0 text-amber-400" />
      <div className="min-w-0 flex-1 text-sm text-slate-300">
        <p className="font-display text-lg font-black uppercase text-white">Fes la galeria lleugera</p>
        {run ? (
          <>
            <p className="mt-1">Fent miniatures: {run.done} de {run.total}… No tanquis aquesta pàgina.</p>
            <span className="mt-2 block h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-white/10">
              <span className="block h-full bg-amber-400 transition-all" style={{ width: `${(run.done / run.total) * 100}%` }} />
            </span>
          </>
        ) : (
          <p className="mt-1">
            {missing.length === 1 ? '1 foto es carrega' : `${missing.length} fotos es carreguen`} a mida completa a la web pública i gasten molta transferència de Supabase. Crea’n una còpia petita:
            la galeria la farà servir i la foto gran només es carregarà quan algú l’obri.
          </p>
        )}
      </div>
      <button type="button" className="btn-gold shrink-0" disabled={!!run} onClick={() => void start()} data-make-thumbs>
        {run ? <Loader2 size={16} className="animate-spin" /> : <Gauge size={16} />} {run ? 'Optimitzant…' : `Crea les miniatures (${missing.length})`}
      </button>
    </div>
  );
}

export function GalleryManager() {
  const gallery = useLeagueStore((s) => s.gallery);
  const teams = useLeagueStore((s) => s.teams);
  const upsertGallery = useLeagueStore((s) => s.upsertGallery);
  const deleteGallery = useLeagueStore((s) => s.deleteGallery);
  const toast = useUiStore((s) => s.toast);

  const [form, setForm] = useState<GalleryItem>(blank);
  const [tags, setTags] = useState('');
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<GalleryItem | null>(null);
  const patch = (p: Partial<GalleryItem>) => setForm((f) => ({ ...f, ...p }));

  const reset = () => {
    setForm(blank());
    setTags('');
    setEditing(false);
  };

  const save = () => {
    if (!form.imageUrl.trim()) return toast('Enganxa l’URL de la imatge.', 'error');
    if (!form.title.trim()) return toast('Afegeix un títol o peu de foto.', 'error');
    const imageUrl = form.imageUrl.trim();
    const before = gallery.find((g) => g.id === form.id);
    // A new picture needs its own small copy (the old one belonged to the photo it replaced).
    const thumbUrl = before && before.imageUrl === imageUrl ? form.thumbUrl : undefined;
    upsertGallery({
      ...form,
      thumbUrl,
      title: form.title.trim(),
      imageUrl,
      caption: form.caption.trim(),
      tags: tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean),
    });
    toast(editing ? 'Foto actualitzada amb èxit!' : 'Foto afegida a la galeria!');
    if (!thumbUrl && isStoredPhoto(imageUrl)) void addThumb(form.id, imageUrl).catch(() => {});
    reset();
  };

  const edit = (g: GalleryItem) => {
    setForm(g);
    setTags(g.tags.join(', '));
    setEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      {!editing && <ThumbsCard />}
      {!editing && <BulkUpload />}
      <SectionCard
        title={editing ? 'Edita la foto' : 'Afegeix una foto'}
        actions={
          editing && (
            <button className="btn-ghost !py-1.5 text-xs" onClick={reset}>
              <X size={14} /> Cancel·la l’edició
            </button>
          )
        }
      >
        <div className="grid gap-6 md:grid-cols-[260px_1fr]">
          <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-white/10 bg-pitch/60">
            {form.imageUrl ? (
              <SmartImage key={form.imageUrl} src={form.imageUrl} alt="Previsualització" seed={form.id} className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full place-items-center text-slate-600">
                <ImagePlus size={36} />
              </div>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <ImageInput label="Imatge" className="sm:col-span-2" kind="photo" folder="galeria" value={form.imageUrl} onChange={(imageUrl) => patch({ imageUrl })} hint="Puja una foto des d’aquest dispositiu (mòbil o ordinador) o enganxa’n l’enllaç." />
            <Field label="Títol / peu de foto">
              <input className="input" value={form.title} onChange={(e) => patch({ title: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <select className="input" value={form.category} onChange={(e) => patch({ category: e.target.value as CategoryId | 'general', teamId: undefined })}>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
                <option value="general">General</option>
              </select>
            </Field>
            <Field label="Jornada (opcional)">
              <input type="number" min={1} className="input" value={form.matchday ?? ''} onChange={(e) => patch({ matchday: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
            <Field label="Equip (opcional)">
              <select className="input" value={form.teamId ?? ''} onChange={(e) => patch({ teamId: e.target.value || undefined })}>
                <option value="">—</option>
                {teams
                  .filter((t) => form.category === 'general' || t.category === form.category)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Data">
              <input type="date" className="input" value={form.date} onChange={(e) => patch({ date: e.target.value })} />
            </Field>
            <Field label="Etiquetes (separades per comes)">
              <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="grada, ambient" />
            </Field>
            <Field label="Descripció" className="sm:col-span-2">
              <textarea className="input min-h-[72px]" value={form.caption} onChange={(e) => patch({ caption: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <button className="btn-gold" onClick={save}>
                <Save size={16} /> {editing ? 'Desa els canvis' : 'Afegeix a la galeria'}
              </button>
            </div>
          </div>
        </div>
      </SectionCard>

      <div>
        <p className="label">{gallery.length} fotos publicades</p>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
          {[...gallery]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((g) => (
              <li key={g.id} className="group card relative overflow-hidden">
                <div className="aspect-[4/3]">
                  <SmartImage src={thumbOf(g)} alt={g.title} seed={g.id} className="h-full w-full object-cover" />
                </div>
                <div className="p-2.5">
                  <p className="truncate text-sm font-bold text-white">{g.title}</p>
                  <p className="text-[11px] text-slate-500">{g.category === 'general' ? 'General' : CATEGORY_BY_ID[g.category].short}{g.matchday ? ` · J${g.matchday}` : ''}</p>
                </div>
                <div className="absolute right-2 top-2 flex gap-1.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                  <button className="grid h-8 w-8 place-items-center rounded-lg bg-black/70 text-white backdrop-blur hover:text-amber-300" aria-label={`Edita ${g.title}`} onClick={() => edit(g)}>
                    <Pencil size={14} />
                  </button>
                  <button className="grid h-8 w-8 place-items-center rounded-lg bg-black/70 text-red-300 backdrop-blur hover:text-red-200" aria-label={`Elimina ${g.title}`} onClick={() => setRemoving(g)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
        </ul>
      </div>

      <ConfirmDialog
        open={!!removing}
        title="Elimina la foto"
        message={`Vols treure «${removing?.title ?? ''}» de la galeria?`}
        confirmLabel="Elimina la foto"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) deleteGallery(removing.id);
          setRemoving(null);
          toast('Foto eliminada.');
        }}
      />
    </div>
  );
}

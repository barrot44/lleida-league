import { useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Save, Trash2, Undo2, Wand2 } from 'lucide-react';
import type { CategoryId, Team } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { Field, ImageInput } from '@/components/admin/fields';
import { CutoutTools } from '@/components/admin/CutoutTools';
import { cutoutAndUpload } from '@/lib/cutout';
import { CATEGORIES } from '@/config/site';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { uid } from '@/lib/utils';

const blank = (category: CategoryId): Team => ({
  id: uid('team'),
  name: '',
  shortName: '',
  presidentName: '',
  logoUrl: '',
  primaryColor: '#F59E0B',
  secondaryColor: '#111827',
  category,
  history: '',
});

function TeamEditor({ initial, isNew, onClose }: { initial: Team; isNew: boolean; onClose: () => void }) {
  const upsertTeam = useLeagueStore((s) => s.upsertTeam);
  const toast = useUiStore((s) => s.toast);
  const [t, setT] = useState<Team>(initial);
  const patch = (p: Partial<Team>) => setT((d) => ({ ...d, ...p }));

  const save = () => {
    if (!t.name.trim()) return toast('L’equip necessita un nom.', 'error');
    const shortName = (t.shortName.trim() || t.name.replace(/[^A-Za-zÀ-ÿ]/g, '').slice(0, 3)).toUpperCase().slice(0, 3);
    upsertTeam({ ...t, name: t.name.trim(), shortName, presidentName: t.presidentName.trim(), logoUrl: t.logoUrl.trim() });
    toast(isNew ? 'Equip creat amb èxit!' : 'Equip actualitzat amb èxit!');
    onClose();
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={isNew ? 'Nou equip' : 'Edita l’equip'} size="lg">
      <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center gap-3">
          <TeamCrest team={{ ...t, name: t.name || 'Previsualització', shortName: t.shortName || t.name.slice(0, 3) || 'EQP' }} size={120} />
          <p className="text-xs text-slate-500">Previsualització de l’escut</p>
          <CutoutTools mode="logo" url={t.logoUrl} originalUrl={t.logoOriginalUrl} name={t.name ? `escut-${t.name}` : 'escut'} onChange={(logoUrl, logoOriginalUrl) => patch({ logoUrl, logoOriginalUrl })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom" className="sm:col-span-2">
            <input className="input" value={t.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Pardinyes Warriors" />
          </Field>
          <Field label="Sigles (3 lletres)">
            <input className="input uppercase" maxLength={3} value={t.shortName} onChange={(e) => patch({ shortName: e.target.value.toUpperCase() })} placeholder="PAR" />
          </Field>
          <Field label="Categoria">
            <select className="input" value={t.category} onChange={(e) => patch({ category: e.target.value as CategoryId })}>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="President/a" className="sm:col-span-2">
            <input className="input" value={t.presidentName} onChange={(e) => patch({ presidentName: e.target.value })} />
          </Field>
          <Field label="Saldo inicial de Lleidalitos" hint="El saldo actual suma els moviments registrats a Admin → Lleidalitos. Buit = la competició no els fa servir." className="sm:col-span-2">
            <input type="number" min={0} className="input" value={t.lleidalitos ?? ''} onChange={(e) => patch({ lleidalitos: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
          <Field label="Color principal">
            <input type="color" className="h-11 w-full cursor-pointer rounded-xl border border-white/10 bg-pitch/70 p-1" value={t.primaryColor} onChange={(e) => patch({ primaryColor: e.target.value })} />
          </Field>
          <Field label="Color secundari">
            <input type="color" className="h-11 w-full cursor-pointer rounded-xl border border-white/10 bg-pitch/70 p-1" value={t.secondaryColor} onChange={(e) => patch({ secondaryColor: e.target.value })} />
          </Field>
          <ImageInput label="Escut (opcional)" kind="logo" folder="escuts" value={t.logoUrl} onChange={(logoUrl) => patch({ logoUrl, logoOriginalUrl: undefined })} hint="Deixa-ho buit per usar l’escut generat amb els colors de l’equip. «Treu el fons» funciona amb escuts sobre un fons d’un sol color (blanc, negre…)." className="sm:col-span-2" />
          <ImageInput label="Foto del president (opcional)" kind="avatar" folder="presidents" value={t.presidentPhotoUrl ?? ''} onChange={(presidentPhotoUrl) => patch({ presidentPhotoUrl: presidentPhotoUrl || undefined })} hint="Surt al «Cara a cara de presidents» del directe. Sense foto, surt una silueta amb els colors de l’equip." className="sm:col-span-2" />
          <Field label="Història" className="sm:col-span-2">
            <textarea className="input min-h-[96px]" value={t.history} onChange={(e) => patch({ history: e.target.value })} />
          </Field>
        </div>
      </div>
      <div className="flex justify-end gap-3 border-t border-white/10 p-5">
        <button className="btn-ghost" onClick={onClose}>
          Cancel·la
        </button>
        <button className="btn-gold" onClick={save}>
          <Save size={16} /> Desa l’equip
        </button>
      </div>
    </Modal>
  );
}

export function TeamManager() {
  const category = useUiStore((s) => s.category);
  const setCategory = useUiStore((s) => s.setCategory);
  const toast = useUiStore((s) => s.toast);
  const teams = useLeagueStore((s) => s.teams);
  const players = useLeagueStore((s) => s.players);
  const deleteTeam = useLeagueStore((s) => s.deleteTeam);
  const [editing, setEditing] = useState<{ team: Team; isNew: boolean } | null>(null);
  const [removing, setRemoving] = useState<Team | null>(null);

  const list = useMemo(() => teams.filter((t) => t.category === category), [teams, category]);

  // Every crest of this category that still has its background. The original is kept to undo it.
  const upsertTeam = useLeagueStore((s) => s.upsertTeam);
  const pending = list.filter((t) => t.logoUrl && !t.logoOriginalUrl);
  const [askBulk, setAskBulk] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const cutAll = async () => {
    setAskBulk(false);
    const todo = pending.map((t) => t.id);
    let ok = 0;
    const failed: string[] = [];
    for (const [i, id] of todo.entries()) {
      setBulk({ done: i, total: todo.length });
      const cur = useLeagueStore.getState().teams.find((x) => x.id === id);
      if (!cur?.logoUrl || cur.logoOriginalUrl) continue;
      try {
        const url = await cutoutAndUpload(cur.logoUrl, undefined, 'logo');
        const fresh = useLeagueStore.getState().teams.find((x) => x.id === id) ?? cur;
        upsertTeam({ ...fresh, logoUrl: url, logoOriginalUrl: cur.logoUrl });
        ok++;
      } catch {
        failed.push(cur.shortName || cur.name);
      }
    }
    setBulk(null);
    toast(failed.length ? `Fons tret a ${ok} escuts. No s’ha pogut fer a: ${failed.join(', ')} (fons de més d’un color).` : `Fons tret a ${ok} ${ok === 1 ? 'escut' : 'escuts'}.`, failed.length ? 'error' : 'success');
  };

  // Bring back every original crest of this category in one go.
  const cutLogos = list.filter((t) => t.logoOriginalUrl);
  const [askRestore, setAskRestore] = useState(false);
  const restoreAll = () => {
    setAskRestore(false);
    const ids = new Set(cutLogos.map((t) => t.id));
    useLeagueStore.setState((s) => ({
      teams: s.teams.map((t) => (ids.has(t.id) && t.logoOriginalUrl ? { ...t, logoUrl: t.logoOriginalUrl, logoOriginalUrl: undefined } : t)),
    }));
    toast(`${ids.size} ${ids.size === 1 ? 'escut torna' : 'escuts tornen'} a ser l’original.`, 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="label">Categoria</span>
          <select className="input !w-auto" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button className="btn-ghost ml-auto" disabled={!!bulk || pending.length === 0} onClick={() => setAskBulk(true)} title="Treu el fons dels escuts d’aquesta categoria que encara en tenen">
          {bulk ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
          {bulk ? `Traient el fons… ${bulk.done + 1}/${bulk.total}` : `Treu el fons dels escuts (${pending.length})`}
        </button>
        {cutLogos.length > 0 && (
          <button className="btn-ghost" disabled={!!bulk} onClick={() => setAskRestore(true)} title="Torna a posar els escuts originals (amb fons) dels que s’han retallat">
            <Undo2 size={16} /> Escuts originals ({cutLogos.length})
          </button>
        )}
        <button className="btn-gold" onClick={() => setEditing({ team: blank(category), isNew: true })}>
          <Plus size={16} /> Nou equip
        </button>
      </div>

      <ul className="grid gap-3 md:grid-cols-2">
        {list.map((t) => (
          <li key={t.id} className="card-hover flex items-center gap-4 p-4">
            <TeamCrest team={t} size={52} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl font-black uppercase text-white">{t.name}</p>
              <p className="truncate text-xs text-slate-400">
                {t.shortName} · {t.presidentName || 'Sense president'} · {players.filter((p) => p.teamId === t.id).length} jugadors
              </p>
              <div className="mt-1.5 flex gap-1.5">
                <i className="h-3 w-6 rounded-full" style={{ background: t.primaryColor }} />
                <i className="h-3 w-6 rounded-full" style={{ background: t.secondaryColor }} />
              </div>
            </div>
            <button className="btn-ghost !p-2.5" aria-label={`Edita ${t.name}`} onClick={() => setEditing({ team: t, isNew: false })}>
              <Pencil size={15} />
            </button>
            <button className="btn-danger !p-2.5" aria-label={`Elimina ${t.name}`} onClick={() => setRemoving(t)}>
              <Trash2 size={15} />
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="card col-span-full py-12 text-center text-slate-400">Aquesta categoria encara no té equips.</li>}
      </ul>

      {editing && <TeamEditor key={editing.team.id} initial={editing.team} isNew={editing.isNew} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={askBulk}
        title="Treu el fons dels escuts"
        message={`Es traurà el fons dels ${pending.length} escuts d’aquesta categoria que encara en tenen. Funciona amb escuts sobre un fons d’un sol color; els altres es deixen com estan. Els originals es guarden: a cada equip hi ha el botó «Escut original» per tornar-hi.`}
        confirmLabel="Treu el fons"
        danger={false}
        onCancel={() => setAskBulk(false)}
        onConfirm={() => void cutAll()}
      />

      <ConfirmDialog
        open={askRestore}
        title="Torna els escuts originals"
        message={`Els ${cutLogos.length} escuts d’aquesta categoria als quals has tret el fons tornaran a ser l’original, amb el fons. Després pots tornar a prémer «Treu el fons» si vols.`}
        confirmLabel="Torna els originals"
        danger={false}
        onCancel={() => setAskRestore(false)}
        onConfirm={restoreAll}
      />

      <ConfirmDialog
        open={!!removing}
        title="Elimina l’equip"
        message={`S’eliminarà ${removing?.name ?? 'l’equip'} juntament amb els seus jugadors i tots els seus partits. La classificació es recalcularà. Aquesta acció no es pot desfer (tret que restauris una còpia de seguretat).`}
        confirmLabel="Elimina l’equip"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) deleteTeam(removing.id);
          setRemoving(null);
          toast('Equip eliminat.');
        }}
      />
    </div>
  );
}

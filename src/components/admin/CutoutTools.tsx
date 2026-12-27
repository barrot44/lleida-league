import { useState } from 'react';
import { Download, Loader2, Undo2, Wand2 } from 'lucide-react';
import { cutoutAndUpload, downloadPhoto, type CutoutMode, type CutoutProgress } from '@/lib/cutout';
import { useUiStore } from '@/store/useUiStore';

export const progressText = (p: CutoutProgress | null) => (!p ? '' : p.stage === 'model' ? `Preparant el retallador… ${p.percent}%` : 'Traient el fons…');

interface Props {
  /** Current picture. */
  url: string;
  /** The picture before its background was removed (set = already cut out). */
  originalUrl?: string;
  /** File name for «Descarrega». */
  name: string;
  mode: CutoutMode;
  onChange: (url: string, originalUrl: string | undefined) => void;
}

/** Remove the background / bring the original back / save the picture on this device. */
export function CutoutTools({ url, originalUrl, name, mode, onChange }: Props) {
  const toast = useUiStore((s) => s.toast);
  const [progress, setProgress] = useState<CutoutProgress | null>(null);
  const [busy, setBusy] = useState(false);
  if (!url) return null;

  const cut = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const next = await cutoutAndUpload(url, setProgress, mode);
      onChange(next, originalUrl ?? url);
      toast('Fons tret. Desa per guardar-ho.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No s’ha pogut treure el fons.', 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };
  const download = async () => {
    try {
      await downloadPhoto(url, name || (mode === 'logo' ? 'escut' : 'jugador'));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No s’ha pogut descarregar la imatge.', 'error');
    }
  };

  return (
    <div className="flex w-[170px] flex-col gap-1.5">
      {!originalUrl && (
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => void cut()}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} {busy ? progressText(progress) || 'Un moment…' : 'Treu el fons'}
        </button>
      )}
      {originalUrl && (
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => onChange(originalUrl, undefined)}>
          <Undo2 size={14} /> {mode === 'logo' ? 'Escut original' : 'Foto original'}
        </button>
      )}
      <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => void download()}>
        <Download size={14} /> Descarrega
      </button>
    </div>
  );
}

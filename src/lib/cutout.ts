import { uploadImage } from '@/lib/upload';

/**
 * Background removal of player photos, done in the browser: no paid service, nothing leaves the device but the result.
 * Model: MODNet portrait matting (Apache-2.0, `Xenova/modnet`), downloaded once (~25 MB) and then cached by the browser.
 */

export type CutoutProgress = { stage: 'model'; percent: number } | { stage: 'working' };

type Segmenter = (input: string) => Promise<{ toBlob: (type?: string, quality?: number) => Promise<Blob> }>;

let segmenter: Promise<Segmenter> | null = null;
let listeners: ((p: CutoutProgress) => void)[] = [];

function loadSegmenter(): Promise<Segmenter> {
  segmenter ??= (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.allowLocalModels = false;
    const files = new Map<string, { loaded: number; total: number }>();
    const seg = await pipeline('background-removal', 'Xenova/modnet', {
      dtype: 'fp32',
      progress_callback: (e: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (e.status !== 'progress' || !e.file) return;
        files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 });
        const all = [...files.values()];
        const total = all.reduce((a, f) => a + f.total, 0);
        const percent = total ? Math.round((all.reduce((a, f) => a + f.loaded, 0) / total) * 100) : 0;
        listeners.forEach((l) => l({ stage: 'model', percent }));
      },
    });
    return seg as unknown as Segmenter;
  })().catch((e) => {
    segmenter = null;
    throw e;
  });
  return segmenter;
}

/** The photo itself cannot be read (broken link, or another site that does not allow it). */
class PhotoError extends Error {}

/** Fetches any picture (link, uploaded file or data URL) as a same-origin object URL the model can read. */
async function readable(src: string): Promise<{ url: string; free: () => void }> {
  if (src.startsWith('data:') || src.startsWith('blob:')) return { url: src, free: () => {} };
  let res: Response;
  try {
    res = await fetch(src, { mode: 'cors' });
  } catch {
    throw new PhotoError('Aquesta foto és un enllaç d’una altra web que no deixa llegir-la. Descarrega-la, torna-la a pujar amb «Puja foto» i prova-ho de nou.');
  }
  if (!res.ok) throw new PhotoError('No s’ha pogut llegir la foto (enllaç trencat?).');
  const url = URL.createObjectURL(await res.blob());
  return { url, free: () => URL.revokeObjectURL(url) };
}

/** Returns the photo without its background, as a PNG with transparency. */
export async function removeBackground(src: string, onProgress?: (p: CutoutProgress) => void): Promise<Blob> {
  if (onProgress) listeners.push(onProgress);
  try {
    const seg = await loadSegmenter();
    onProgress?.({ stage: 'working' });
    const { url, free } = await readable(src);
    try {
      const out = await seg(url);
      return await out.toBlob('image/png');
    } finally {
      free();
    }
  } catch (e) {
    if (e instanceof PhotoError) throw e;
    const msg = e instanceof Error ? e.message : '';
    if (/fetch|network|Failed to load/i.test(msg)) throw new Error('No s’ha pogut descarregar el retallador. Comprova la connexió i torna-ho a provar.');
    throw e instanceof Error ? e : new Error('No s’ha pogut treure el fons.');
  } finally {
    listeners = listeners.filter((l) => l !== onProgress);
  }
}

/** Removes the background and stores the result like any other player photo. Returns the new URL. */
export async function cutoutAndUpload(src: string, onProgress?: (p: CutoutProgress) => void): Promise<string> {
  const png = await removeBackground(src, onProgress);
  return uploadImage(new File([png], 'retall.png', { type: 'image/png' }), 'avatar', 'jugadors');
}

/** Saves a photo on this device (works for links of other sites too). */
export async function downloadPhoto(src: string, name: string) {
  let got: { url: string; free: () => void };
  try {
    got = await readable(src);
  } catch {
    // Another site that does not let us read it: open it so it can be saved from there.
    window.open(src, '_blank', 'noopener');
    return;
  }
  const { url, free } = got;
  try {
    const blob = await (await fetch(url)).blob();
    const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    const a = document.createElement('a');
    const href = URL.createObjectURL(blob);
    a.href = href;
    a.download = `${name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'jugador'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
  } finally {
    free();
  }
}

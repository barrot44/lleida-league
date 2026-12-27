import { uploadImage } from '@/lib/upload';

/**
 * Background removal, done in the browser: no paid service, nothing leaves the device but the result.
 * - Player photos: MODNet portrait matting (Apache-2.0, `Xenova/modnet`), downloaded once (~25 MB) and then cached.
 * - Team crests: the plain background colour that touches the edges is removed (crests are rarely photos).
 */

export type CutoutMode = 'person' | 'logo';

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

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new PhotoError('No s’ha pogut llegir la imatge.'));
    img.src = url;
  });
}

/**
 * Crest on a plain background (white, black, a colour…): flood-fills that colour from the edges, softens the border
 * and trims the empty margins. Inner areas of the same colour that do not touch the edge are kept (part of the crest).
 */
export async function removeFlatBackground(src: string): Promise<Blob> {
  const { url, free } = await readable(src);
  try {
    const img = await loadImg(url);
    const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('El navegador no pot processar la imatge.');
    ctx.drawImage(img, 0, 0, w, h);
    const im = ctx.getImageData(0, 0, w, h);
    const d = im.data;

    // Border pixels: is there one dominant background colour?
    const border: number[] = [];
    for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
    const clear = border.filter((i) => d[i * 4 + 3] < 24).length;
    if (clear / border.length > 0.6) throw new PhotoError('Aquest escut ja no té fons.');
    const bins = new Map<number, number[]>();
    for (const i of border) {
      if (d[i * 4 + 3] < 24) continue;
      const k = ((d[i * 4] >> 5) << 6) | ((d[i * 4 + 1] >> 5) << 3) | (d[i * 4 + 2] >> 5);
      const list = bins.get(k);
      if (list) list.push(i);
      else bins.set(k, [i]);
    }
    const top = [...bins.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    if (top.length / border.length < 0.4) {
      throw new PhotoError('El fons d’aquest escut no és d’un sol color, i no es pot treure automàticament. Descarrega’l, retalla’l (o busca’n un PNG sense fons) i torna’l a pujar.');
    }
    const bg = [0, 1, 2].map((c) => top.reduce((a, i) => a + d[i * 4 + c], 0) / top.length);
    const dist = (p: number) => Math.hypot(d[p * 4] - bg[0], d[p * 4 + 1] - bg[1], d[p * 4 + 2] - bg[2]);
    const T = 42;

    // Flood fill from the edges through pixels close to the background colour.
    const out = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    for (const i of border) {
      if (!out[i] && (d[i * 4 + 3] < 24 || dist(i) < T)) {
        out[i] = 1;
        queue[tail++] = i;
      }
    }
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const y = (i - x) / w;
      const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const n of next) {
        if (n < 0 || out[n]) continue;
        if (d[n * 4 + 3] < 24 || dist(n) < T) {
          out[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    if (tail / (w * h) < 0.02) throw new PhotoError('No s’ha trobat cap fons per treure en aquest escut.');

    // Transparent background, soft edge on the pixels that touch it (anti-aliasing).
    for (let i = 0; i < w * h; i++) {
      if (out[i]) {
        d[i * 4 + 3] = 0;
        continue;
      }
      const x = i % w;
      const touches = (x > 0 && out[i - 1]) || (x < w - 1 && out[i + 1]) || (i >= w && out[i - w]) || (i < w * (h - 1) && out[i + w]);
      if (touches) d[i * 4 + 3] = Math.min(d[i * 4 + 3], Math.round(Math.max(0, Math.min(1, (dist(i) - T * 0.6) / (T * 1.6))) * 255));
    }
    ctx.putImageData(im, 0, 0);

    // Trim the empty margins (with a little air) so the crest fills its badge.
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 16) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) throw new PhotoError('Després de treure el fons no queda res de l’escut.');
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
    const cw = x1 - x0 + 1 + pad * 2;
    const ch = y1 - y0 + 1 + pad * 2;
    const trimmed = document.createElement('canvas');
    trimmed.width = cw;
    trimmed.height = ch;
    trimmed.getContext('2d')?.drawImage(canvas, x0 - pad, y0 - pad, cw, ch, 0, 0, cw, ch);
    return await new Promise<Blob>((resolve, reject) => trimmed.toBlob((b) => (b ? resolve(b) : reject(new Error('No s’ha pogut preparar la imatge.'))), 'image/png'));
  } finally {
    free();
  }
}

/** Removes the background and stores the result like any other picture of that kind. Returns the new URL. */
export async function cutoutAndUpload(src: string, onProgress?: (p: CutoutProgress) => void, mode: CutoutMode = 'person'): Promise<string> {
  const png = mode === 'logo' ? await removeFlatBackground(src) : await removeBackground(src, onProgress);
  return uploadImage(new File([png], 'retall.png', { type: 'image/png' }), mode === 'logo' ? 'logo' : 'avatar', mode === 'logo' ? 'escuts' : 'jugadors');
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

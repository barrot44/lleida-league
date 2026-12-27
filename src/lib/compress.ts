/**
 * Video compression in the browser (WebCodecs, via Mediabunny — MPL-2.0): a phone video of hundreds of MB becomes an
 * MP4 (H.264 + AAC) light enough for the «videos» bucket and quick to watch. Nothing is sent anywhere until it is done.
 */

export interface CompressOptions {
  /** Size the result must stay under (the bucket allows 50 MB). */
  maxMB?: number;
  /** Longest side of the picture: 1280 = 720p, 1920 = 1080p. Never upscales. */
  maxLongSide?: number;
  /** Video bitrate ceiling in bits per second. */
  maxBitrate?: number;
  onProgress?: (p: number) => void;
}

export interface Compressed {
  file: File;
  width: number;
  height: number;
  seconds: number;
  /** A frame of the video (WebP), for the thumbnail. */
  poster: Blob | null;
  /** The original was already small enough and is used as is. */
  untouched: boolean;
}

const AUDIO_BITRATE = 96_000;
/** Below this the picture is too poor to be worth it. */
const MIN_VIDEO_BITRATE = 320_000;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function canCompressVideo() {
  return typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoDecoder' in window;
}

/** Grabs a frame (at 10 % of the video, max 2 s in) as a WebP thumbnail. */
export function videoPoster(src: Blob): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(src);
    const v = document.createElement('video');
    const done = (b: Blob | null) => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
      resolve(b);
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(2, (v.duration || 0) * 0.1);
    };
    v.onseeked = () => {
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) return done(null);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => done(b), 'image/webp', 0.8);
    };
    v.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    v.src = url;
  });
}

export async function compressVideo(file: File, opts: CompressOptions = {}): Promise<Compressed> {
  const maxMB = opts.maxMB ?? 45;
  const maxLong = opts.maxLongSide ?? 1280;
  const maxRate = opts.maxBitrate ?? 2_500_000;
  const { Input, ALL_FORMATS, BlobSource, Output, Mp4OutputFormat, BufferTarget, Conversion, Quality, canEncodeVideo, canEncodeAudio } = await import('mediabunny');

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let track;
  try {
    track = await input.getPrimaryVideoTrack();
  } catch {
    throw new Error('No es pot llegir aquest fitxer. Fes servir un vídeo MP4, MOV o WebM.');
  }
  if (!track) throw new Error('Aquest fitxer no té imatge de vídeo.');
  const seconds = await input.computeDuration();
  if (!seconds || !Number.isFinite(seconds)) throw new Error('No s’ha pogut llegir la durada del vídeo.');
  const srcW = track.displayWidth;
  const srcH = track.displayHeight;

  // Bitrate that keeps the file under the limit, then the size that bitrate deserves.
  const budget = (maxMB * 1024 * 1024 * 8 * 0.94) / seconds - AUDIO_BITRATE;
  if (budget < MIN_VIDEO_BITRATE) {
    const maxMin = Math.floor((maxMB * 1024 * 1024 * 8 * 0.94) / (MIN_VIDEO_BITRATE + AUDIO_BITRATE) / 60);
    throw new Error(`El vídeo és massa llarg per pujar-lo aquí (màxim uns ${maxMin} minuts). Penja’l a YouTube i enganxa’n l’enllaç.`);
  }
  const bitrate = Math.min(maxRate, budget);
  const long = Math.min(maxLong, bitrate < 900_000 ? 854 : bitrate < 1_600_000 ? 1280 : maxLong, Math.max(srcW, srcH));
  const k = long / Math.max(srcW, srcH);
  const width = even(srcW * k);
  const height = even(srcH * k);

  // Already light and web friendly: keep it as it is.
  const mp4 = /mp4|m4v/i.test(file.type) || /\.(mp4|m4v)$/i.test(file.name);
  if (mp4 && file.size <= maxMB * 1024 * 1024 && (file.size * 8) / seconds <= maxRate * 1.25 && Math.max(srcW, srcH) <= maxLong) {
    return { file, width: srcW, height: srcH, seconds, poster: await videoPoster(file), untouched: true };
  }

  if (!canCompressVideo() || !(await canEncodeVideo('avc', { width, height, bitrate }))) {
    throw new Error('Aquest navegador no pot comprimir vídeos. Fes-ho des de Chrome o Edge a l’ordinador.');
  }
  const audioCodec = (await canEncodeAudio('aac')) ? 'aac' : (await canEncodeAudio('opus')) ? 'opus' : null;

  // Constant bitrate: variable mode lets some encoders overshoot a lot, and the bucket has a hard size limit.
  const run = async (rate: number, from: number, span: number) => {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      video: { width, height, fit: 'contain', codec: 'avc', quality: new Quality({ bitrate: Math.round(rate), bitrateMode: 'constant' }), forceTranscode: true },
      audio: audioCodec ? { codec: audioCodec, quality: new Quality(AUDIO_BITRATE), numberOfChannels: 2 } : { discard: true },
    });
    if (!conversion.isValid) {
      const why = conversion.discardedTracks.map((t) => t.reason).join(', ');
      if (/undecodable/.test(why)) throw new Error('Aquest navegador no pot llegir el format del vídeo (HEVC de l’iPhone?). Prova-ho amb Chrome o grava en «Més compatible».');
      throw new Error(`No es pot convertir aquest vídeo (${why || 'format no suportat'}).`);
    }
    conversion.onProgress = (p) => opts.onProgress?.(from + Math.max(0, Math.min(1, p)) * span);
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer) throw new Error('No s’ha pogut comprimir el vídeo.');
    return new File([buffer], `${file.name.replace(/\.[^.]+$/, '') || 'video'}.mp4`, { type: 'video/mp4' });
  };

  const limit = maxMB * 1024 * 1024;
  let result = await run(bitrate, 0, 1);
  // Still too heavy (very busy footage): once more, with the bitrate scaled to what is missing.
  if (result.size > limit) {
    opts.onProgress?.(0);
    result = await run(Math.max(MIN_VIDEO_BITRATE, bitrate * (limit / result.size) * 0.85), 0, 1);
    if (result.size > limit) throw new Error(`Ni comprimit no baixa de ${maxMB} MB. Retalla’l o penja’l a YouTube i enganxa’n l’enllaç.`);
  }
  // Rare, but a well-compressed original can beat us: keep the smaller one if it fits.
  if (mp4 && file.size < result.size && file.size <= maxMB * 1024 * 1024) result = file;
  return { file: result, width, height, seconds, poster: await videoPoster(result), untouched: result === file };
}

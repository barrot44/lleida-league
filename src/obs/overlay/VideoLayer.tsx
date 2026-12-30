import { useEffect, useRef } from 'react';
import { Clapperboard, Megaphone } from 'lucide-react';
import type { ObsScoreboard, ObsVideoItem, ObsVideos } from '@/obs/types';
import { VIDEO_LEAD_MS, alwaysFull, fmtSeconds, videoPosition } from '@/lib/videos';
import { GOLD_GRADIENT } from '@/obs/overlay/kit';
import { SPLIT_LEAVE_S } from '@/obs/splitAd';
import { SplitAdFrame, type CamView } from '@/obs/overlay/SplitAd';

type Playing = NonNullable<ObsVideos['playing']>;

interface Props {
  playing: Playing;
  volume: number;
  now: number;
  /** The admin panel's copy: muted, and a placeholder where the camera goes. */
  preview?: boolean;
  /** «Anunci + càmera»: the videos play in a big box with the live camera small at the bottom right. */
  split?: boolean;
  /** How the camera window looks right now (see SplitAdFrame). */
  cam?: CamView;
  sb: ObsScoreboard;
  accent: string;
  /** Tells the overlay inside OBS when to move the live scene into the small box (true) and back (false). */
  onSplitCam?: (want: boolean) => void;
  /** True while the «Anunci + càmera» frame fully covers the screen (the stage hides the rest meanwhile). */
  onSplitSolid?: (solid: boolean) => void;
}

/**
 * Full-screen video / ad break, driven by the clock (`playing.at` + the lengths): a copy of the overlay reloaded
 * halfway picks it up at the same point. When it arrives fresh, it starts on THIS computer's clock (soon after it
 * is received), so a phone and the OBS computer whose clocks differ a few seconds still start it from the top.
 * `preview` (admin panel) does not load the file (each copy would download it again): a card with its title instead.
 */
export function VideoLayer({ playing, volume, now, preview, split, cam = 'live', sb, accent, onSplitCam, onSplitSolid }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const startAt = useRef<number | null>(null);
  if (startAt.current === null) {
    const late = now - playing.at;
    const fresh = late < 4000 && late > -10_000;
    startAt.current = fresh ? Math.min(Math.max(playing.at, now + 300), now + VIDEO_LEAD_MS) : playing.at;
  }
  const local = { ...playing, at: startAt.current };
  const pos = videoPosition(local, now);
  const started = now >= local.at;
  const index = pos?.index ?? 0;
  const item = playing.items[index];
  const next = playing.items[index + 1];
  const over = started && !pos;
  const gap = !!pos?.gap;

  const fadeIn = Math.min(1, Math.max(0, (now - (local.at - VIDEO_LEAD_MS)) / 350));
  const fadeOut = over ? 0 : pos && pos.left < 0.45 ? pos.left / 0.45 : 1;
  // Every video and ad of the list, except the live intro at kick-off (always full screen).
  const isSplit = (x?: ObsVideoItem) => !!split && !playing.full && !!x && !alwaysFull(x);
  // During the black pause between two videos, the layout of the one coming.
  const splitNow = isSplit(item);
  const itemLeft = pos && !pos.gap && item ? Math.max(0, item.seconds - pos.offset) : Infinity;
  // The camera goes into the box once the frame covers the screen, and back a moment before the frame goes away.
  const leaving = !pos || pos.left < SPLIT_LEAVE_S || (!isSplit(next) && itemLeft < SPLIT_LEAVE_S);
  const wantCam = !preview && splitNow && fadeIn >= 1 && !over && !leaving;

  // Fully opaque on screen: after the fade-in (plus its CSS transition) and until the fade-out starts.
  const solid = splitNow && now - (local.at - VIDEO_LEAD_MS) >= 650 && fadeOut >= 1;

  useEffect(() => {
    onSplitCam?.(wantCam);
  }, [wantCam, onSplitCam]);
  useEffect(() => () => onSplitCam?.(false), [onSplitCam]);
  useEffect(() => {
    onSplitSolid?.(solid);
  }, [solid, onSplitSolid]);
  useEffect(() => () => onSplitSolid?.(false), [onSplitSolid]);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.volume = Math.max(0, Math.min(1, volume));
    if (!started || over || gap) {
      if (!v.paused) v.pause();
      if (gap && v.currentTime > 0.05) v.currentTime = 0;
      return;
    }
    const want = pos?.offset ?? 0;
    // Keep in step with the clock: big jumps only (a reload, a throttled tab), never on every tick.
    if (Math.abs(v.currentTime - want) > (v.paused ? 0.35 : 1.2)) {
      try {
        v.currentTime = want;
      } catch {
        /* not seekable yet */
      }
    }
    if (v.paused && !v.ended) {
      v.play().catch(() => {
        // A normal browser tab may refuse sound without a click: play it muted rather than not at all.
        v.muted = true;
        void v.play().catch(() => {});
      });
    }
  });

  if (!item) return null;
  const hasAds = playing.items.some((x) => x.kind === 'ad');

  // Between two videos: a short black screen (the next one waits, already loaded, underneath).
  const video = preview ? (
    <div className="grid h-full w-full place-items-center bg-gradient-to-br from-slate-900 to-black font-display text-white" style={{ opacity: gap ? 0 : 1 }}>
      <div className="flex flex-col items-center gap-4 text-center">
        {item.kind === 'ad' ? <Megaphone size={110} className="text-amber-300" /> : <Clapperboard size={110} className="text-cyan-300" />}
        <p className="max-w-[1100px] text-[72px] font-black uppercase leading-none">{item.title}</p>
        <p className="text-[34px] font-bold uppercase tracking-[0.25em] text-slate-400">Sona a OBS</p>
      </div>
    </div>
  ) : (
    <video key={`${playing.id}-${index}`} ref={ref} src={item.url} preload="auto" playsInline className="h-full w-full object-contain" style={{ opacity: gap ? 0 : 1 }} />
  );
  // Next file loading in the background, so the cut is instant.
  const preload = next && !preview && <video key={`pre-${playing.id}-${index + 1}`} src={next.url} preload="auto" muted className="hidden" />;

  if (splitNow) {
    // Numbered among the split videos around this one.
    let first = index;
    while (first > 0 && isSplit(playing.items[first - 1])) first--;
    let last = index;
    while (last < playing.items.length - 1 && isSplit(playing.items[last + 1])) last++;
    return (
      <div className="absolute inset-0 z-[60] transition-opacity duration-300" style={{ opacity: Math.min(fadeIn, fadeOut) }}>
        <SplitAdFrame
          accent={accent}
          sb={sb}
          now={now}
          cam={preview ? 'preview' : cam}
          info={{ title: item.title, ad: item.kind === 'ad', index: index - first + 1, count: last - first + 1, left: pos?.left ?? 0, progress: pos && !gap && item.seconds > 0 ? pos.offset / item.seconds : 0 }}
        >
          {video}
        </SplitAdFrame>
        {preload}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-[60] bg-black transition-opacity duration-300" style={{ opacity: Math.min(fadeIn, fadeOut) }}>
      {video}
      {preload}
      {hasAds && started && pos && !gap && (
        <div className="absolute right-[48px] top-[40px] flex items-center gap-3 font-display">
          {item.kind === 'ad' && <span className="rounded-lg bg-black/55 px-4 py-1.5 text-[22px] font-black uppercase tracking-[0.25em] text-white/85">Publicitat</span>}
          <span className="rounded-lg px-4 py-1.5 text-[22px] font-black uppercase tracking-wider text-slate-950" style={{ background: GOLD_GRADIENT }}>
            Tornem en {fmtSeconds(pos.left)}
          </span>
        </div>
      )}
    </div>
  );
}

import type { CSSProperties, ReactNode } from 'react';
import { Video } from 'lucide-react';
import type { ObsScoreboard, ObsTeam } from '@/obs/types';
import { PERIOD_SHORT, clockText } from '@/obs/state';
import { SITE } from '@/config/site';
import { Logo } from '@/components/ui/Logo';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { fmtSeconds } from '@/lib/videos';
import { SPLIT_AD, SPLIT_CAM, SPLIT_CAM_RADIUS, type Box } from '@/obs/splitAd';
import { FitLine, GOLD_GRADIENT, PANEL_BG, alpha, goldText } from '@/obs/overlay/kit';

/**
 * How the camera window looks:
 * `live` see-through (OBS has the live scene behind it, or there is no OBS control and the camera shows as it is),
 * `wait` covered for a moment while OBS moves the camera into the box, `preview` a placeholder in the admin panel.
 */
export type CamView = 'live' | 'wait' | 'preview';

export interface SplitInfo {
  title: string;
  /** A sponsor ad (labelled «Publicitat»), or one of the league's own videos. */
  ad: boolean;
  /** 1-based position of this ad in the break. */
  index: number;
  count: number;
  /** Seconds until the match comes back (whole break). */
  left: number;
  /** 0–1 of the current ad. */
  progress: number;
}

const px = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** Backdrop mask: everything but the camera window (rounded), as an SVG path with a hole. */
const MASK = (() => {
  const { x, y, w, h } = SPLIT_CAM;
  const r = SPLIT_CAM_RADIUS;
  const hole = `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><path fill-rule="evenodd" d="M0 0H1920V1080H0Z${hole}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

function ScoreRow({ team, score }: { team: ObsTeam; score: number }) {
  return (
    <div className="flex items-center gap-4">
      <TeamCrest team={team} size={54} />
      <FitLine text={team.shortName || team.name} max={230} className="flex-1 text-[34px] font-black uppercase leading-none text-white" />
      <span className="digital w-[64px] text-right text-[54px] leading-none" style={goldText}>
        {score}
      </span>
    </div>
  );
}

interface Props {
  accent: string;
  sb: ObsScoreboard;
  now: number;
  cam: CamView;
  /** Current ad (null while the frame only waits for OBS to give the camera back). */
  info: SplitInfo | null;
  /** The ad video, drawn inside the big box. */
  children?: ReactNode;
}

/** The break with the match still visible: the video or ad big, the camera small at the bottom right, score and countdown. */
export function SplitAdFrame({ accent, sb, now, cam, info, children }: Props) {
  const hasMatch = !!sb.home && !!sb.away;
  return (
    <div className="absolute inset-0 font-display text-white" data-split-ad={cam}>
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background: `radial-gradient(1100px 700px at 85% -10%, ${alpha(accent, 0.3)}, transparent 60%), radial-gradient(900px 600px at -10% 110%, rgba(6,182,212,.2), transparent 60%), linear-gradient(180deg, #0b1020 0%, #05070c 100%)`,
          WebkitMaskImage: MASK,
          maskImage: MASK,
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
        }}
      >
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '64px 64px' }} />
      </div>

      {/* The ad */}
      <div className="absolute overflow-hidden rounded-[26px] bg-black" style={{ ...px(SPLIT_AD), boxShadow: `0 0 0 3px ${alpha('#fbbf24', 0.6)}, 0 0 70px -18px rgba(245,158,11,.55), 0 30px 80px -20px rgba(0,0,0,.9)` }}>
        {children}
        {info?.ad && <span className="absolute left-6 top-6 rounded-lg bg-black/60 px-4 py-1.5 text-[20px] font-black uppercase tracking-[0.25em] text-white/85">Publicitat</span>}
      </div>

      {/* Under the ad: what it is and when the match is back */}
      <div className="absolute flex items-center gap-8 overflow-hidden rounded-[24px] border border-white/10 px-9" style={{ left: SPLIT_AD.x, top: SPLIT_AD.y + SPLIT_AD.h + 24, width: SPLIT_AD.w, height: 1032 - (SPLIT_AD.y + SPLIT_AD.h + 24), background: PANEL_BG }}>
        <div className="min-w-0 flex-1">
          <p className="text-[22px] font-black uppercase tracking-[0.3em] text-amber-300/90">
            {[info?.ad ? 'Patrocinador' : 'Lleida League', info && info.count > 1 ? `${info.index} de ${info.count}` : ''].filter(Boolean).join(' · ')}
          </p>
          <FitLine text={info?.title || 'Tornem al partit'} max={860} className="mt-2 text-[58px] font-black uppercase leading-none text-white" />
        </div>
        {info && (
          <div className="shrink-0 text-right">
            <p className="text-[20px] font-black uppercase tracking-[0.3em] text-slate-400">Tornem en</p>
            <p className="digital mt-1 text-[78px] leading-none" style={goldText}>
              {fmtSeconds(info.left)}
            </p>
          </div>
        )}
        {info && (
          <div className="absolute inset-x-0 bottom-0 h-[7px] bg-white/10">
            <div className="h-full" style={{ width: `${Math.min(100, Math.max(0, info.progress * 100))}%`, background: GOLD_GRADIENT }} />
          </div>
        )}
      </div>

      {/* Right column: the league and the score of the match on air */}
      <div className="absolute flex flex-col items-center" style={{ left: SPLIT_CAM.x, top: SPLIT_AD.y + 10, width: SPLIT_CAM.w }}>
        <Logo size={150} />
        <p className="mt-5 text-[44px] font-black uppercase leading-none tracking-wide" style={goldText}>
          {SITE.name}
        </p>
        <p className="mt-2 text-[24px] font-bold text-slate-400">{SITE.handle}</p>
      </div>
      {hasMatch && sb.home && sb.away && (
        <div className="absolute space-y-4 rounded-[24px] border border-white/10 px-6 py-5" style={{ left: SPLIT_CAM.x, top: 392, width: SPLIT_CAM.w, background: PANEL_BG }}>
          <ScoreRow team={sb.home} score={sb.homeScore} />
          <ScoreRow team={sb.away} score={sb.awayScore} />
          <div className="flex items-center justify-between border-t border-white/10 pt-3 text-[24px] font-black uppercase tracking-wider text-slate-300">
            <span>{PERIOD_SHORT[sb.period]}</span>
            {sb.period !== 'FINAL' && sb.period !== 'PEN' && <span className="digital text-[34px] text-amber-300">{clockText(sb.clock, now)}</span>}
          </div>
        </div>
      )}

      {/* The live camera */}
      <div className="absolute flex items-center gap-3" style={{ left: SPLIT_CAM.x, top: SPLIT_CAM.y - 56 }}>
        <span className="flex items-center gap-2 rounded-full bg-red-600 px-4 py-1.5 text-[20px] font-black uppercase tracking-[0.2em] text-white shadow-lg">
          <span className="h-2.5 w-2.5 animate-pulse-live rounded-full bg-white" /> En directe
        </span>
        <span className="text-[20px] font-bold uppercase tracking-wider text-slate-300">El partit continua</span>
      </div>
      <div className="absolute" style={{ ...px(SPLIT_CAM), borderRadius: SPLIT_CAM_RADIUS }}>
        <div
          className="absolute inset-0 grid place-items-center overflow-hidden transition-opacity duration-300"
          style={{ borderRadius: SPLIT_CAM_RADIUS, opacity: cam === 'live' ? 0 : 1, background: 'linear-gradient(160deg, #1b2a4e 0%, #0b1020 100%)' }}
        >
          <span className="flex flex-col items-center gap-2 text-center">
            {cam === 'preview' ? <Video size={44} className="text-amber-300" /> : <Logo size={70} glow={false} />}
            <span className="text-[20px] font-black uppercase tracking-wider text-slate-300">{cam === 'preview' ? 'Aquí surt la càmera' : 'En directe'}</span>
          </span>
        </div>
        <div aria-hidden className="absolute -inset-[4px] border-[4px] border-amber-300" style={{ borderRadius: SPLIT_CAM_RADIUS + 4, boxShadow: '0 0 40px -6px rgba(245,158,11,.7), 0 20px 50px -12px rgba(0,0,0,.9)' }} />
      </div>
    </div>
  );
}

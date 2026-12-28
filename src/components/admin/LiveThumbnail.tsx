import type { Match, Team } from '@/types';
import { CATEGORY_BY_ID } from '@/config/site';
import { Logo } from '@/components/ui/Logo';
import { Modal } from '@/components/ui/Modal';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { SocialCard } from '@/components/social/SocialCard';
import { FitLine, GOLD_GRADIENT, alpha } from '@/obs/overlay/kit';
import { youtubeLiveTitle } from '@/lib/youtube';
import { formatDay } from '@/lib/utils';
import { roundLabel } from '@/lib/bracket';

/** YouTube thumbnail: 1280 × 720 (16:9), well under the 2 MB limit as JPG. */
export const THUMB_W = 1280;
export const THUMB_H = 720;

const FONT = "'Barlow Semi Condensed', Impact, system-ui, sans-serif";
const GOLD = '#FBBF24';
const SHADOW = '0 6px 0 rgba(0,0,0,.45), 0 0 34px rgba(0,0,0,.75)';

function Side({ team, x }: { team: Team; x: number }) {
  return (
    <div className="absolute flex flex-col items-center" style={{ left: x - 280, top: 150, width: 560 }}>
      <div className="grid h-[300px] place-items-center" style={{ filter: 'drop-shadow(0 18px 30px rgba(0,0,0,.7))' }}>
        <TeamCrest team={team} size={260} />
      </div>
      <p className="mt-4 text-[60px] font-black uppercase leading-none text-white" style={{ textShadow: SHADOW }}>
        <FitLine text={team.name} max={540} />
      </p>
    </div>
  );
}

/** Thumbnail of the YouTube live of a match: both crests face to face, «EN DIRECTE», matchday, day and time. */
export function LiveThumbnail({ match, home, away }: { match: Match; home: Team; away: Team }) {
  const cat = CATEGORY_BY_ID[match.category];
  const when = [match.date && formatDay(match.date).replace(',', ''), match.time].filter(Boolean).join(' · ');
  return (
    <div className="relative overflow-hidden text-white" style={{ width: THUMB_W, height: THUMB_H, fontFamily: FONT, background: '#060912' }}>
      {/* Each half in its team's colour, split by a gold slash */}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(105deg, ${alpha(home.primaryColor, 0.95)} 0%, ${alpha(home.primaryColor, 0.45)} 36%, rgba(6,9,18,.2) 49.6%, rgba(6,9,18,.2) 50.4%, ${alpha(away.primaryColor, 0.45)} 64%, ${alpha(away.primaryColor, 0.95)} 100%)`,
        }}
      />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 42%, rgba(6,9,18,0) 0%, rgba(6,9,18,.35) 55%, rgba(6,9,18,.88) 100%)' }} />
      <div className="absolute inset-0 opacity-[0.1]" style={{ backgroundImage: 'repeating-linear-gradient(115deg, #fff 0 2px, transparent 2px 30px)' }} />
      <div className="absolute left-1/2 top-[-60px] h-[860px] w-[12px] -translate-x-1/2 rotate-[15deg]" style={{ background: GOLD_GRADIENT, boxShadow: '0 0 50px rgba(251,191,36,.75)' }} />

      {/* Brand and category */}
      <div className="absolute left-[44px] top-[34px] flex items-center gap-4">
        <Logo size={88} />
        <div className="leading-none">
          <p className="text-[42px] font-black uppercase tracking-wide" style={{ color: GOLD, textShadow: SHADOW }}>
            Lleida League
          </p>
          <p className="mt-1.5 text-[22px] font-bold uppercase tracking-[0.22em] text-white/85">{cat.label}</p>
        </div>
      </div>

      {/* Live badge */}
      <div className="absolute right-[44px] top-[40px] flex items-center gap-3 rounded-2xl px-6 py-3" style={{ background: '#DC2626', boxShadow: '0 0 44px rgba(220,38,38,.75)' }}>
        <span className="h-[24px] w-[24px] rounded-full bg-white" />
        <span className="text-[48px] font-black uppercase leading-none tracking-wide">En directe</span>
      </div>

      <Side team={home} x={330} />
      <Side team={away} x={950} />

      {/* VS */}
      <div className="absolute left-1/2 top-[238px] grid h-[150px] w-[150px] -translate-x-1/2 place-items-center rounded-full border-[6px]" style={{ borderColor: GOLD, background: '#0b1020', boxShadow: '0 0 60px rgba(251,191,36,.55)' }}>
        <span className="text-[86px] font-black italic leading-none" style={{ color: GOLD }}>
          VS
        </span>
      </div>

      {/* Matchday, day and time (centred: YouTube covers the bottom-right corner with its own badge) */}
      <div className="absolute inset-x-0 bottom-0 flex h-[96px] items-center justify-center gap-6 border-t-[5px]" style={{ borderColor: GOLD, background: 'rgba(4,6,12,.86)' }}>
        <span className="text-[44px] font-black uppercase leading-none" style={{ color: GOLD }}>
          {roundLabel(match)}
        </span>
        {when && (
          <>
            <span className="h-[12px] w-[12px] rotate-45" style={{ background: GOLD }} />
            <span className="text-[44px] font-black uppercase leading-none text-white">{when}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Preview + download of the thumbnail; «Copia el text» copies the live title. */
export function LiveThumbnailModal({ match, home, away, open, onClose }: { match: Match; home: Team; away: Team; open: boolean; onClose: () => void }) {
  const slug = `${home.shortName}-${away.shortName}-j${match.matchday}`.toLowerCase().replace(/[^a-z0-9-]+/g, '');
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Miniatura del directe" size="lg">
      <div className="p-5 sm:p-6">
        <SocialCard
          width={THUMB_W}
          height={THUMB_H}
          filename={`miniatura-directe-${slug}`}
          caption={youtubeLiveTitle(match, [home, away])}
          captionLabel="Títol del directe"
          type="jpeg"
        >
          <LiveThumbnail match={match} home={home} away={away} />
        </SocialCard>
      </div>
    </Modal>
  );
}

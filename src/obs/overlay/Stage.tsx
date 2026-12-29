import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { ObsLayerId, ObsState } from '@/obs/types';
import type { ExecFx } from '@/obs/executor';
import { Scorebug } from '@/obs/overlay/Scorebug';
import { GOAL_CENTER, GOAL_SCALE, GoalFlash, SideFlash, flashActive } from '@/obs/overlay/Flash';
import { BrandBug, LowerThird, QrCorner, SponsorBug, TickerBar, VideoTag } from '@/obs/overlay/Chrome';
import { MainGraphic } from '@/obs/overlay/Graphics';
import { FullScreen } from '@/obs/overlay/Screens';
import { Stinger, useSting } from '@/obs/overlay/Stinger';
import { DICE_DURATION, DiceRoll } from '@/obs/overlay/DiceRoll';
import { ActiveCardBug, CARD_REVEAL_MS, CardRequestAlert, CardReveal, REQUEST_SCALE } from '@/obs/overlay/CardsLayer';
import { cardIsLive } from '@/obs/cards';
import { FitInside, boardMotion } from '@/obs/overlay/kit';
import { NoteBug, UnderBug } from '@/obs/overlay/UnderBug';
import { VideoLayer } from '@/obs/overlay/VideoLayer';
import { SplitAdFrame } from '@/obs/overlay/SplitAd';
import { VersusEpic } from '@/obs/overlay/Versus';
import { totalSeconds } from '@/lib/videos';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/**
 * Draws one element of the overlay at the size chosen in the control room.
 * `at`: the point (stage px) that stays fixed, usually the corner the element hangs from, so it grows or shrinks without moving.
 * `fill`: full-width bars; the layer becomes a smaller (or larger) stage that is scaled back to cover the screen, so the bar still goes from side to side.
 */
function Sized({ k, at, fill, children }: { k: number; at?: [number, number]; fill?: boolean; children: ReactNode }) {
  if (k === 1) return <div className="pointer-events-none absolute inset-0">{children}</div>;
  if (fill)
    return (
      <div className="pointer-events-none absolute left-0 top-0" style={{ width: STAGE_W / k, height: STAGE_H / k, transform: `scale(${k})`, transformOrigin: '0 0' }}>
        {children}
      </div>
    );
  const [x, y] = at ?? [STAGE_W / 2, STAGE_H / 2];
  return (
    <div className="pointer-events-none absolute inset-0" style={{ transform: `scale(${k})`, transformOrigin: `${x}px ${y}px` }}>
      {children}
    </div>
  );
}

/** Heights of the elements others make room for, at size 1 (the scoreboard includes the fouls row and the gap under it). */
const SCORE_H = 118;
const BRAND_H = 72;
const SPONSOR_H = 138;
const TICKER_H = 64;
const SIDE = 56;

interface Props {
  state: ObsState;
  now: number;
  /** Layers to draw (`null` = all). */
  layers?: Set<ObsLayerId> | null;
  scale?: number;
  /** Effects driven by the OBS executor of this page (logo transition, tag over the OBS videos). */
  fx?: ExecFx;
  /** The admin panel's copy: videos play muted. */
  preview?: boolean;
  /** This page also drives OBS (it can move the camera into the small box of «Anunci + càmera»). */
  exec?: boolean;
  /** See VideoLayer. */
  onSplitCam?: (want: boolean) => void;
}

/** The whole 1920×1080 broadcast canvas. Used by the OBS page and by the live preview of the admin panel. */
export function Stage({ state, now, layers = null, scale = 1, fx, preview, exec, onSplitCam }: Props) {
  const on = (id: ObsLayerId) => !layers || layers.has(id);
  const sting = useSting(state.transition);
  const [splitSolid, setSplitSolid] = useState(false);
  const sb = state.scoreboard;
  const showScore = on('marcador') && sb.visible && !!sb.home && !!sb.away;
  const flash = on('avisos') && flashActive(state.flash, now) ? state.flash : null;
  const main = state.main;
  const showMain = on('grafics') && main.visible && !!main.graphic && (!main.hideAt || now < main.hideAt);
  const lt = state.lower;
  const showLower = on('rotul') && lt.visible && !!lt.title.trim() && (!lt.hideAt || now < lt.hideAt) && !fx?.video;
  const showTicker = on('barra') && state.ticker.visible && state.ticker.items.some((s) => s.trim());
  const showBrand = on('marca') && state.brand.visible;
  const showSponsors = on('marca') && state.sponsors.visible && state.sponsors.items.length > 0;
  const showQr = on('marca') && state.qr.visible && !!state.qr.url && !(main.visible && main.graphic?.kind === 'poll');
  const showScreen = on('pantalles') && state.screen.visible;
  const videoTag = on('marcador') ? fx?.video : null;
  const covered = on('pantalles') && (sting || !!fx?.cover);
  const dice = state.dice.last;
  const showDice = on('avisos') && !!dice && now - dice.at >= -2000 && now - dice.at < DICE_DURATION;
  const cards = state.cards;
  const deckById = (id: string) => cards.deck.find((c) => c.id === id);
  const drawDef = cards.draw ? deckById(cards.draw.cardId) : undefined;
  const activeDef = cards.active ? deckById(cards.active.cardId) : undefined;
  const showReveal = on('avisos') && !!cards.draw && now - cards.draw.at >= -2000 && now - cards.draw.at < CARD_REVEAL_MS;
  const showRequest = on('avisos') && !!cards.request && (!cards.draw || cards.draw.at < cards.request.at) && now - cards.request.at < 90_000;
  const showActiveCard = on('marcador') && cardIsLive(cards.active, sb.clock, now) && !showReveal;
  const strip = state.strip;
  const note = state.note;
  const showNote = on('avisos') && note.visible && !!note.title.trim() && (!note.hideAt || now < note.hideAt) && !showScreen;
  const showStrip = on('grafics') && strip.visible && !!strip.item && (!strip.hideAt || now < strip.hideAt) && !showScreen && !showMain;
  const playing = state.videos.playing;
  // A few seconds of margin: each overlay starts it on its own clock (see VideoLayer) and fades itself out.
  const showVideo = on('videos') && !!playing && playing.items.length > 0 && now < playing.at + totalSeconds(playing.items) * 1000 + 6000;
  // «Anunci + càmera»: see-through window over the camera, covered while OBS moves the live scene into it.
  const cam = exec ? (fx?.camLive ? 'live' : 'wait') : 'live';
  // The break was stopped while OBS still has the camera in the box: the frame stays until it is back.
  const holdSplit = on('videos') && !!fx?.camScene && !showVideo;
  // Nothing of the overlay may show inside the camera window (QR corner, half-time screen…): while the frame
  // covers the screen, the rest is hidden (kept mounted, so nothing replays its entrance afterwards).
  const behindSplit = (showVideo && splitSolid) || holdSplit;

  // Sizes chosen in the control room, and where the neighbours of a resized element move to so nothing overlaps.
  const k = state.sizes;
  const tickerH = showTicker ? TICKER_H * k.barra : 0;
  const underTop = showScore ? 24 + SCORE_H * k.marcador : 44;
  const mainTop = showScore ? 24 + (SCORE_H + 8) * k.marcador : 60;
  const mainBottom = showTicker ? tickerH + 32 : 50;
  const sponsorTop = showBrand ? 44 + BRAND_H * k.marca : 44;
  // The card request goes under the brand and the sponsors (whichever are on screen), not over them.
  const requestTop = showSponsors ? sponsorTop + SPONSOR_H * k.patrocinadors + 20 : showBrand ? sponsorTop + 20 : 44;
  const lowerBottom = showTicker ? tickerH + 56 : 76;
  const qrBottom = showTicker ? tickerH + 28 : 48;

  return (
    <div
      data-artwork="true"
      className="relative overflow-hidden"
      style={{ width: STAGE_W, height: STAGE_H, transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: 'top left' }}
    >
      <div className="contents" style={behindSplit ? { visibility: 'hidden' } : undefined}>
      <Sized k={k.marcador} at={[SIDE, 24]}>
        <AnimatePresence>{showScore && <Scorebug key="score" sb={sb} now={now} />}</AnimatePresence>
      </Sized>
      <Sized k={k.marca} at={[STAGE_W - SIDE, 44]}>
        <AnimatePresence>{showBrand && <BrandBug key="brand" />}</AnimatePresence>
      </Sized>
      <Sized k={k.patrocinadors} at={[STAGE_W - SIDE, sponsorTop]}>
        <AnimatePresence>{showSponsors && <SponsorBug key="sponsors" items={state.sponsors.items} seconds={state.sponsors.seconds} top={sponsorTop} />}</AnimatePresence>
      </Sized>
      <AnimatePresence>{videoTag && <VideoTag key="video-tag" info={videoTag} />}</AnimatePresence>

      <AnimatePresence mode="wait">
        {showMain && main.graphic?.kind === 'preview' && main.graphic.style === 'epic' ? (
          <VersusEpic key={main.id} g={main.graphic} accent={state.accent} />
        ) : showMain && main.graphic && (
          <motion.div key={main.id} {...boardMotion} className="absolute inset-x-[60px]" style={{ top: mainTop, bottom: mainBottom }}>
            <div className="h-full w-full" style={k.grafics === 1 ? undefined : { transform: `scale(${k.grafics})` }}>
              <FitInside className="h-full w-full">
                <MainGraphic graphic={main.graphic} accent={state.accent} />
              </FitInside>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Sized k={k.rotul} at={[96, STAGE_H - lowerBottom]}>
        <AnimatePresence>{showLower && <LowerThird key={lt.id} lt={lt} bottom={lowerBottom} />}</AnimatePresence>
      </Sized>
      <Sized k={k.qr} at={[STAGE_W - SIDE, STAGE_H - qrBottom]}>
        <AnimatePresence>{showQr && <QrCorner key={`qr-${state.qr.url}-${state.qr.compact ? 'c' : 'f'}`} url={state.qr.url} label={state.qr.label} bottom={qrBottom} compact={state.qr.compact} />}</AnimatePresence>
      </Sized>
      <Sized k={k.barra} fill>
        <AnimatePresence>{showTicker && <TickerBar key="ticker" ticker={state.ticker} />}</AnimatePresence>
      </Sized>
      {/* Under the scoreboard, stacked: prediction / featured player, card in force, card or time-out notice. */}
      <Sized k={k.sota} at={[SIDE, underTop]}>
        <div className="absolute flex flex-col items-start gap-3" style={{ left: SIDE, top: underTop }}>
          <AnimatePresence mode="popLayout">{showStrip && strip.item && <UnderBug key={strip.id} item={strip.item} />}</AnimatePresence>
          <AnimatePresence mode="popLayout">{showNote && <NoteBug key={note.id} note={note} />}</AnimatePresence>
          <AnimatePresence mode="popLayout">{showActiveCard && activeDef && cards.active && <ActiveCardBug key={cards.active.id} active={cards.active} card={activeDef} clock={sb.clock} now={now} />}</AnimatePresence>
          <AnimatePresence mode="popLayout">{flash && flash.kind !== 'goal' && <SideFlash key={flash.id} f={flash} />}</AnimatePresence>
        </div>
      </Sized>
      <Sized k={REQUEST_SCALE * k.demana} at={[STAGE_W - SIDE, requestTop]}>
        <AnimatePresence>{showRequest && cards.request && <CardRequestAlert key={cards.request.id} team={cards.request.team} top={requestTop} />}</AnimatePresence>
      </Sized>
      <Sized k={GOAL_SCALE * k.gol} at={GOAL_CENTER}>
        <AnimatePresence>{flash?.kind === 'goal' && <GoalFlash key={flash.id} f={flash} />}</AnimatePresence>
      </Sized>
      <AnimatePresence>{showReveal && drawDef && cards.draw && <CardReveal key={cards.draw.id} card={drawDef} team={cards.draw.team} />}</AnimatePresence>
      <AnimatePresence>{showDice && dice && <DiceRoll key={dice.id} face={dice.face} result={dice.result} />}</AnimatePresence>

      <AnimatePresence>
        {showScreen && <FullScreen key={`screen-${state.screen.kind}`} screen={state.screen} sb={sb} sponsors={state.sponsors.items} accent={state.accent} now={now} />}
      </AnimatePresence>
      </div>
      <AnimatePresence>
        {showVideo && playing && (
          <VideoLayer key={playing.id} playing={playing} volume={state.videos.volume} now={now} preview={preview} split={state.videos.split} cam={cam} sb={sb} accent={state.accent} onSplitCam={onSplitCam} onSplitSolid={setSplitSolid} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {holdSplit && (
          <motion.div key="split-hold" className="absolute inset-0 z-[60]" exit={{ opacity: 0, transition: { duration: 0.3 } }}>
            <SplitAdFrame accent={state.accent} sb={sb} now={now} cam={cam} info={null} />
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>{covered && <Stinger key="sting" accent={state.accent} />}</AnimatePresence>
    </div>
  );
}

import type { ObsCommand, ObsExecStatus } from '@/obs/types';
import { ObsRequestError, ObsSocket } from '@/obs/obsSocket';
import { sendExecStatus } from '@/obs/bus';
import { SPLIT_CAM, SPLIT_CAM_BLEED } from '@/obs/splitAd';

/**
 * Runs INSIDE OBS (in the overlay browser source) when its URL carries the obs-websocket address in the hash
 * (`/obs#obs=ws://localhost:4455&pw=…`; the hash never leaves the PC). It executes the commands published by the
 * control panel — from the PC or from a phone — perfectly in sync with its own animations:
 *  - scene changes behind the Lleida League logo transition,
 *  - video files of the OBS computer (the dice result videos): played in a dedicated scene, then back to the live one,
 *  - «Anunci + càmera»: while an ad plays in the big box, the live scene goes, scaled down, behind the overlay's small window.
 */

// The names are kept from older versions, so the scene an OBS already has is reused instead of making a new one.
export const VIDEO_SCENE = 'Lleida League · Repetició';
export const VIDEO_MEDIA = 'Lleida League · Vídeo repetició';
/** The ad break with the camera: the live scene (small, in the box) with the overlay on top. */
export const AD_SCENE = 'Lleida League · Anunci';

const COVER_IN_MS = 560;
const COVER_OUT_MS = 520;
const MAX_AGE_MS = 60_000;
const DONE_KEY = 'lleida-league:obs-done';
/** Live scene and overlay item hidden during «Anunci + càmera», to give them back after a reload. */
const SPLIT_KEY = 'lleida-league:obs-split';

interface SplitOn {
  live: string;
  /** The overlay's item in the live scene: hidden meanwhile, or the small box would show the overlay again. */
  item: number;
}

export interface ExecFx {
  cover: boolean;
  /** Title and caption over the video played in OBS. */
  video: { label: string; title: string } | null;
  /** «Anunci + càmera»: OBS is on the ad scene (or about to be), so the frame must stay on screen. */
  camScene: boolean;
  /** …and the live scene is already behind the small window: it can be see-through. */
  camLive: boolean;
}

export function execConfigFromHash(): { url: string; password: string } | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const url = params.get('obs');
  return url ? { url, password: params.get('pw') ?? '' } : null;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

const is = (e: unknown, code: number) => e instanceof ObsRequestError && e.code === code;

export class ObsExecutor {
  private socket = new ObsSocket();
  private stopped = false;
  private running = false;
  private queue: Promise<void> = Promise.resolve();
  private done = new Set<string>(load<string[]>(DONE_KEY, []));
  private endedWaiter: (() => void) | null = null;
  private closed: (() => void) | null = null;
  private sceneReady = false;
  private lastLiveScene = '';
  private heartbeat = 0;
  private status: ObsExecStatus = { at: 0, connected: false, error: null, scenes: [], currentScene: '', busy: null };
  private splitWant = false;
  /** Set when the camera could not go into the box (or someone changed the scene): not tried again until the next break. */
  private splitSkip = false;
  private split: SplitOn | null = null;
  private transitionMs = 300;

  constructor(
    private url: string,
    private password: string,
    private onFx: (fx: Partial<ExecFx>) => void,
  ) {
    const s = this.socket;
    s.on('CurrentProgramSceneChanged', (d) => {
      const name = String(d.sceneName);
      if (name !== VIDEO_SCENE && name !== AD_SCENE) this.lastLiveScene = name;
      this.patch({ currentScene: name });
      // Someone changed the scene in the middle of an ad with the camera: the live scene gets its overlay back.
      if (this.split && name !== AD_SCENE) {
        const was = this.split;
        this.split = null;
        this.splitSkip = true;
        save(SPLIT_KEY, null);
        void this.req('SetSceneItemEnabled', { sceneName: was.live, sceneItemId: was.item, sceneItemEnabled: true }).catch(() => {});
        this.onFx({ camLive: false, camScene: false });
      }
    });
    s.on('SceneListChanged', (d) => this.patch({ scenes: sceneNames(d.scenes) }));
    s.on('MediaInputPlaybackEnded', (d) => {
      if (d.inputName === VIDEO_MEDIA) this.endedWaiter?.();
    });
    s.onClose = () => this.closed?.();
  }

  start() {
    this.stopped = false;
    window.clearInterval(this.heartbeat);
    this.heartbeat = window.setInterval(() => this.push(), 4000);
    if (this.running) return;
    this.running = true;
    void this.loop().finally(() => (this.running = false));
  }

  stop() {
    this.stopped = true;
    window.clearInterval(this.heartbeat);
    this.socket.close();
  }

  /** Runs every command it has not run yet (recent ones only: a reload must not replay old orders). */
  handle(cmds: ObsCommand[]) {
    const now = Date.now();
    for (const cmd of cmds) {
      if (this.done.has(cmd.id)) continue;
      this.done.add(cmd.id);
      save(DONE_KEY, [...this.done].slice(-60));
      if (Math.abs(now - cmd.at) > MAX_AGE_MS) continue;
      this.queue = this.queue.then(() => this.run(cmd)).catch(() => {});
    }
  }

  // ───────────────────────── connection ─────────────────────────

  private async loop() {
    while (!this.stopped) {
      try {
        const closed = new Promise<void>((r) => (this.closed = r));
        await this.socket.connect(this.url, this.password);
        this.sceneReady = false;
        this.patch({ connected: true, error: null });
        await this.refreshScenes();
        await this.recoverSplit();
        if (this.splitWant) this.queue = this.queue.then(() => this.syncSplit()).catch(() => {});
        await closed;
        this.patch({ connected: false, error: 'S’ha perdut la connexió amb OBS.' });
      } catch (e) {
        this.patch({ connected: false, error: e instanceof Error ? e.message : 'No connecta amb OBS.' });
      }
      await sleep(5000);
    }
  }

  private req<T = Record<string, unknown>>(type: string, data?: Record<string, unknown>) {
    return this.socket.request<T>(type, data);
  }

  private patch(p: Partial<ObsExecStatus>) {
    this.status = { ...this.status, ...p };
    this.push();
  }

  private push() {
    this.status = { ...this.status, at: Date.now() };
    sendExecStatus(this.status);
  }

  private async refreshScenes() {
    const res = await this.req<{ currentProgramSceneName: string; scenes: unknown }>('GetSceneList');
    if (res.currentProgramSceneName !== VIDEO_SCENE && res.currentProgramSceneName !== AD_SCENE) this.lastLiveScene = res.currentProgramSceneName;
    this.patch({ scenes: sceneNames(res.scenes), currentScene: res.currentProgramSceneName });
  }

  // ───────────────────────── commands ─────────────────────────

  private async run(cmd: ObsCommand) {
    if (!this.socket.connected) return;
    try {
      if (cmd.type === 'scene') await this.switchScene(cmd.scene, cmd.transition);
      else if (cmd.type === 'video') {
        if (cmd.delay) await sleep(cmd.delay);
        await this.playVideo(cmd.path, cmd.label, cmd.title);
      }
      // Orders of removed features (replays, music…) still in old copies are ignored.
    } catch (e) {
      this.onFx({ cover: false, video: null });
      this.patch({ error: e instanceof Error ? e.message : 'Error executant l’ordre a OBS.' });
    } finally {
      this.patch({ busy: null });
    }
  }

  private async cover() {
    this.onFx({ cover: true });
    await sleep(COVER_IN_MS);
  }

  private async uncover() {
    await sleep(80);
    this.onFx({ cover: false });
    await sleep(COVER_OUT_MS);
  }

  private async switchScene(scene: string, transition: boolean) {
    if (!transition) {
      await this.req('SetCurrentProgramScene', { sceneName: scene });
      return;
    }
    await this.cover();
    try {
      await this.req('SetCurrentProgramScene', { sceneName: scene });
    } finally {
      await this.uncover();
    }
  }

  /** Our own browser source (to show the overlay on top of the videos too). */
  private async findOverlayInput(): Promise<string | null> {
    const { inputs } = await this.req<{ inputs: { inputName: string }[] }>('GetInputList', { inputKind: 'browser_source' });
    for (const i of inputs) {
      const { inputSettings } = await this.req<{ inputSettings: { url?: string } }>('GetInputSettings', { inputName: i.inputName });
      if (String(inputSettings.url ?? '').startsWith(`${window.location.origin}/obs`)) return i.inputName;
    }
    return null;
  }

  private async fit(sceneName: string, sceneItemId: number) {
    const video = await this.req<{ baseWidth: number; baseHeight: number }>('GetVideoSettings');
    await this.req('SetSceneItemTransform', {
      sceneName,
      sceneItemId,
      sceneItemTransform: { positionX: 0, positionY: 0, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: video.baseWidth, boundsHeight: video.baseHeight, boundsAlignment: 0 },
    });
  }

  private async itemIn(sceneName: string, sourceName: string): Promise<{ id: number; created: boolean }> {
    try {
      const r = await this.req<{ sceneItemId: number }>('GetSceneItemId', { sceneName, sourceName });
      return { id: r.sceneItemId, created: false };
    } catch {
      const r = await this.req<{ sceneItemId: number }>('CreateSceneItem', { sceneName, sourceName, sceneItemEnabled: true });
      return { id: r.sceneItemId, created: true };
    }
  }

  /** Creates (once) the video scene: a media source for the file with the overlay on top. */
  private async ensureVideoScene() {
    if (this.sceneReady) return;
    try {
      await this.req('CreateScene', { sceneName: VIDEO_SCENE });
    } catch (e) {
      if (!is(e, 601)) throw e;
    }
    try {
      const r = await this.req<{ sceneItemId: number }>('CreateInput', {
        sceneName: VIDEO_SCENE,
        inputName: VIDEO_MEDIA,
        inputKind: 'ffmpeg_source',
        inputSettings: { is_local_file: true, looping: false, restart_on_activate: false, close_when_inactive: false, clear_on_media_end: false },
        sceneItemEnabled: true,
      });
      await this.fit(VIDEO_SCENE, r.sceneItemId);
    } catch (e) {
      if (!is(e, 601)) throw e;
      const media = await this.itemIn(VIDEO_SCENE, VIDEO_MEDIA);
      if (media.created) await this.fit(VIDEO_SCENE, media.id);
    }
    const overlay = await this.findOverlayInput();
    if (overlay) {
      const item = await this.itemIn(VIDEO_SCENE, overlay);
      if (item.created) await this.fit(VIDEO_SCENE, item.id);
      const { sceneItems } = await this.req<{ sceneItems: unknown[] }>('GetSceneItemList', { sceneName: VIDEO_SCENE });
      await this.req('SetSceneItemIndex', { sceneName: VIDEO_SCENE, sceneItemId: item.id, sceneItemIndex: sceneItems.length - 1 });
    }
    this.sceneReady = true;
    await this.refreshScenes();
  }

  /** Plays a video file of the OBS computer in the video scene and goes back to the live scene. */
  private async playVideo(path: string, label: string, title: string) {
    this.patch({ busy: 'Reproduint el vídeo…' });
    await this.ensureVideoScene();
    const back = this.status.currentScene && this.status.currentScene !== VIDEO_SCENE && this.status.currentScene !== AD_SCENE ? this.status.currentScene : this.lastLiveScene;

    await this.cover();
    await this.req('SetInputSettings', { inputName: VIDEO_MEDIA, inputSettings: { local_file: path, is_local_file: true, speed_percent: 100 } });
    await this.req('SetCurrentProgramScene', { sceneName: VIDEO_SCENE });
    const ended = new Promise<void>((r) => (this.endedWaiter = r));
    await this.req('TriggerMediaInputAction', { inputName: VIDEO_MEDIA, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' });
    this.onFx({ video: { label, title } });
    await this.uncover();
    // Safety net in case the "ended" event never arrives: the video length + margin.
    let limit = 45_000;
    try {
      const st = await this.req<{ mediaDuration: number | null }>('GetMediaInputStatus', { inputName: VIDEO_MEDIA });
      if (st.mediaDuration) limit = st.mediaDuration + 2500;
    } catch {
      /* keep the default */
    }
    await Promise.race([ended, sleep(limit)]);
    this.endedWaiter = null;

    await this.cover();
    try {
      if (back) await this.req('SetCurrentProgramScene', { sceneName: back });
    } finally {
      this.onFx({ video: null });
      await this.uncover();
    }
  }

  // ───────────────────────── «Anunci + càmera» ─────────────────────────

  /** From the overlay's ad layer: true while an ad of «Anunci + càmera» covers the screen. */
  setSplit = (want: boolean) => {
    if (want === this.splitWant) return;
    this.splitWant = want;
    if (!want) this.splitSkip = false;
    this.queue = this.queue.then(() => this.syncSplit()).catch(() => {});
  };

  private async syncSplit() {
    if (!this.socket.connected) return;
    try {
      if (this.splitWant && !this.split && !this.splitSkip) await this.enterSplit();
      else if (!this.splitWant && this.split) await this.leaveSplit();
    } catch (e) {
      this.patch({ error: e instanceof Error ? e.message : 'L’anunci no ha pogut posar la càmera petita.' });
    }
  }

  /** The ad scene: the live scene, small, exactly behind the overlay's window, and the overlay on top. */
  private async buildAdScene(live: string, overlay: string) {
    try {
      await this.req('CreateScene', { sceneName: AD_SCENE });
    } catch (e) {
      if (!is(e, 601)) throw e;
    }
    type Item = { sceneItemId: number; sourceName: string; sourceType?: string };
    const { sceneItems } = await this.req<{ sceneItems: Item[] }>('GetSceneItemList', { sceneName: AD_SCENE });
    // A live scene of an earlier break (another scene was on air then) goes away.
    for (const it of sceneItems) {
      if (it.sourceType === 'OBS_SOURCE_TYPE_SCENE' && it.sourceName !== live) await this.req('RemoveSceneItem', { sceneName: AD_SCENE, sceneItemId: it.sceneItemId });
    }
    const cam = sceneItems.find((it) => it.sourceName === live)?.sceneItemId ?? (await this.req<{ sceneItemId: number }>('CreateSceneItem', { sceneName: AD_SCENE, sourceName: live, sceneItemEnabled: true })).sceneItemId;
    const video = await this.req<{ baseWidth: number; baseHeight: number }>('GetVideoSettings');
    const sx = video.baseWidth / 1920;
    const sy = video.baseHeight / 1080;
    const w = SPLIT_CAM.w + SPLIT_CAM_BLEED * 2;
    const h = (w * 1080) / 1920;
    await this.req('SetSceneItemTransform', {
      sceneName: AD_SCENE,
      sceneItemId: cam,
      sceneItemTransform: {
        positionX: (SPLIT_CAM.x - SPLIT_CAM_BLEED) * sx,
        positionY: (SPLIT_CAM.y - (h - SPLIT_CAM.h) / 2) * sy,
        alignment: 5,
        rotation: 0,
        boundsType: 'OBS_BOUNDS_STRETCH',
        boundsWidth: w * sx,
        boundsHeight: h * sy,
        boundsAlignment: 0,
        cropLeft: 0,
        cropRight: 0,
        cropTop: 0,
        cropBottom: 0,
      },
    });
    await this.req('SetSceneItemEnabled', { sceneName: AD_SCENE, sceneItemId: cam, sceneItemEnabled: true });
    const top = await this.itemIn(AD_SCENE, overlay);
    if (top.created) await this.fit(AD_SCENE, top.id);
    await this.req('SetSceneItemEnabled', { sceneName: AD_SCENE, sceneItemId: top.id, sceneItemEnabled: true });
    const after = await this.req<{ sceneItems: unknown[] }>('GetSceneItemList', { sceneName: AD_SCENE });
    await this.req('SetSceneItemIndex', { sceneName: AD_SCENE, sceneItemId: top.id, sceneItemIndex: after.sceneItems.length - 1 });
    try {
      const t = await this.req<{ transitionDuration: number | null }>('GetCurrentSceneTransition');
      this.transitionMs = Math.min(1500, Math.max(0, t.transitionDuration ?? 300));
    } catch {
      this.transitionMs = 300;
    }
  }

  private async enterSplit() {
    const live = this.status.currentScene;
    if (!live || live === VIDEO_SCENE || live === AD_SCENE) return;
    const overlay = await this.findOverlayInput();
    if (!overlay) {
      this.splitSkip = true;
      throw new Error('No trobo la capa a OBS: l’anunci surt sense la càmera petita.');
    }
    let item: number;
    try {
      item = (await this.req<{ sceneItemId: number }>('GetSceneItemId', { sceneName: live, sourceName: overlay })).sceneItemId;
    } catch {
      this.splitSkip = true;
      throw new Error(`La capa no és directament a l’escena «${live}»: l’anunci surt sense la càmera petita.`);
    }
    this.patch({ busy: 'Anunci amb la càmera…' });
    // The frame stays on screen (window covered) from now until the camera is back in the live scene.
    this.onFx({ camScene: true, camLive: false });
    try {
      await this.buildAdScene(live, overlay);
      this.split = { live, item };
      save(SPLIT_KEY, this.split);
      await this.req('SetCurrentProgramScene', { sceneName: AD_SCENE });
      // Only now: until the cut, the live scene on air still needs its overlay.
      await this.req('SetSceneItemEnabled', { sceneName: live, sceneItemId: item, sceneItemEnabled: false });
      await sleep(this.transitionMs + 80);
      if (this.split) this.onFx({ camLive: true });
    } catch (e) {
      const was = this.split;
      this.split = null;
      this.splitSkip = true;
      if (was) await this.giveBack(was);
      save(SPLIT_KEY, null);
      this.onFx({ camLive: false, camScene: false });
      throw e;
    } finally {
      this.patch({ busy: null });
    }
  }

  private async leaveSplit() {
    const was = this.split;
    if (!was) return;
    this.split = null;
    this.onFx({ camLive: false });
    // The window closes before OBS changes what is behind it.
    await sleep(120);
    try {
      await this.giveBack(was);
      await sleep(this.transitionMs + 80);
    } finally {
      save(SPLIT_KEY, null);
      this.onFx({ camScene: false });
    }
  }

  /** The live scene with its overlay again, on air. */
  private async giveBack(was: SplitOn) {
    try {
      await this.req('SetSceneItemEnabled', { sceneName: was.live, sceneItemId: was.item, sceneItemEnabled: true });
    } catch {
      /* the scene or the item no longer exists */
    }
    // Asked to OBS itself: the «scene changed» event may not have arrived yet.
    const cur = await this.req<{ sceneName?: string; currentProgramSceneName?: string }>('GetCurrentProgramScene');
    if ((cur.sceneName ?? cur.currentProgramSceneName) === AD_SCENE) await this.req('SetCurrentProgramScene', { sceneName: was.live });
  }

  /** After a reload or a lost connection in the middle of a break: carry on with it, or give the live scene back. */
  private async recoverSplit() {
    const was = load<SplitOn | null>(SPLIT_KEY, null);
    this.split = null;
    if (!was) return;
    if (this.splitWant && this.status.currentScene === AD_SCENE) {
      this.split = was;
      this.onFx({ camScene: true, camLive: true });
      return;
    }
    save(SPLIT_KEY, null);
    try {
      await this.giveBack(was);
    } finally {
      this.onFx({ camLive: false, camScene: false });
    }
  }
}

function sceneNames(scenes: unknown) {
  return ((scenes as { sceneName: string; sceneIndex: number }[]) ?? [])
    .slice()
    .sort((a, b) => b.sceneIndex - a.sceneIndex)
    .map((s) => s.sceneName);
}

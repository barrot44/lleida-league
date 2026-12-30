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
 *  - «Anunci + càmera»: while an ad plays in the big box, the camera of the live scene goes, small, behind the overlay's window.
 */

// The names are kept from older versions, so the scene an OBS already has is reused instead of making a new one.
export const VIDEO_SCENE = 'Lleida League · Repetició';
export const VIDEO_MEDIA = 'Lleida League · Vídeo repetició';
/** The ad break with the camera: only the camera (small, in the box), the live scene's sound and the overlay on top. */
export const AD_SCENE = 'Lleida League · Anunci';

/** Cameras and capture cards (Windows, Mac, Linux, NDI, phone apps). */
const CAMERA_KINDS = new Set(['dshow_input', 'av_capture_input', 'av_capture_input_v2', 'macos-avcapture', 'macos-avcapture-fast', 'v4l2_input', 'pipewire-camera-source', 'decklink-input', 'aja_source', 'ndi_source', 'droidcam_obs']);
/** Any other source counts as the camera if it is called like one («Càmera», «Webcam», «Mòbil»…). */
const CAMERA_NAME = /c[aàá]m|webcam|m[oòó]bil|movil|phone/i;
/** Microphones and sound: carried to the ad scene so the live sound goes on as before. */
const AUDIO_KINDS = new Set(['wasapi_input_capture', 'wasapi_output_capture', 'wasapi_process_output_capture', 'coreaudio_input_capture', 'coreaudio_output_capture', 'sck_audio_capture', 'pulse_input_capture', 'pulse_output_capture', 'alsa_input_capture', 'jack_output_capture']);
/** Never the camera. */
const NOT_CAMERA = new Set(['browser_source', 'image_source', 'slideshow', 'slideshow_v2', 'color_source', 'color_source_v3', 'text_gdiplus', 'text_gdiplus_v2', 'text_gdiplus_v3', 'text_ft2_source', 'text_ft2_source_v2', ...AUDIO_KINDS]);

interface Crop {
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
}

interface SceneItem {
  sceneItemId: number;
  sourceName: string;
  sourceType?: string;
  inputKind?: string | null;
  isGroup?: boolean | null;
  sceneItemEnabled?: boolean;
  sceneItemTransform?: Partial<Crop> & { width?: number; height?: number };
}

interface Found {
  name: string;
  kind: string;
  on: boolean;
  area: number;
  crop: Crop;
}

const COVER_IN_MS = 560;
const COVER_OUT_MS = 520;
const MAX_AGE_MS = 60_000;
const DONE_KEY = 'lleida-league:obs-done';
/** Live scene to go back to after «Anunci + càmera», kept for a reload in the middle of the break. */
const SPLIT_KEY = 'lleida-league:obs-split';

interface SplitOn {
  live: string;
  /** Older versions hid the overlay in the live scene meanwhile: an item saved by them is shown again. */
  item?: number;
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
      // Someone changed the scene in the middle of an ad with the camera: the break is over for OBS.
      if (this.split && name !== AD_SCENE) {
        const was = this.split;
        this.split = null;
        this.splitSkip = true;
        save(SPLIT_KEY, null);
        if (was.item != null) void this.req('SetSceneItemEnabled', { sceneName: was.live, sceneItemId: was.item, sceneItemEnabled: true }).catch(() => {});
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

  /** Every source of a scene, also inside its groups and nested scenes (a few levels). */
  private async sourcesOf(scene: string, group = false, on = true, depth = 0, seen = new Set<string>()): Promise<(SceneItem & { on: boolean })[]> {
    if (depth > 3 || seen.has(scene)) return [];
    seen.add(scene);
    const { sceneItems } = await this.req<{ sceneItems: SceneItem[] }>(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName: scene });
    const out: (SceneItem & { on: boolean })[] = [];
    for (const it of sceneItems ?? []) {
      const itOn = on && it.sceneItemEnabled !== false;
      if (it.isGroup || it.sourceType === 'OBS_SOURCE_TYPE_SCENE') {
        try {
          out.push(...(await this.sourcesOf(it.sourceName, !!it.isGroup, itOn, depth + 1, seen)));
        } catch {
          /* not readable: skip it */
        }
      } else out.push({ ...it, on: itOn });
    }
    return out;
  }

  /** The camera of the live scene (the one on screen and biggest, if there are several) and its sound sources. */
  private async liveSources(live: string, overlay: string): Promise<{ camera: Found | null; audio: string[] }> {
    const all = await this.sourcesOf(live);
    const cams: (Found & { score: number })[] = [];
    const audio: string[] = [];
    for (const it of all) {
      const kind = it.inputKind ?? '';
      if (it.sourceName === overlay || it.sourceName === VIDEO_MEDIA) continue;
      if (AUDIO_KINDS.has(kind)) {
        if (it.on && !audio.includes(it.sourceName)) audio.push(it.sourceName);
        continue;
      }
      const score = CAMERA_KINDS.has(kind) ? 2 : !NOT_CAMERA.has(kind) && CAMERA_NAME.test(it.sourceName) ? 1 : 0;
      if (!score) continue;
      const t = it.sceneItemTransform ?? {};
      cams.push({
        name: it.sourceName,
        kind,
        on: it.on,
        score,
        area: (t.width ?? 0) * (t.height ?? 0),
        crop: { cropLeft: t.cropLeft ?? 0, cropRight: t.cropRight ?? 0, cropTop: t.cropTop ?? 0, cropBottom: t.cropBottom ?? 0 },
      });
    }
    cams.sort((x, y) => Number(y.on) - Number(x.on) || y.score - x.score || y.area - x.area);
    return { camera: cams[0] ?? null, audio };
  }

  /**
   * The ad scene: the live camera, small and filling the overlay's window, the live sound, and the overlay on top.
   * Not the whole live scene: it holds the overlay too, which then showed itself again inside the window.
   * This scene belongs to the app: whatever else is in it goes away.
   */
  private async buildAdScene(live: string, overlay: string) {
    const { camera, audio } = await this.liveSources(live, overlay);
    if (!camera) throw new Error(`No trobo la càmera a l’escena «${live}»: l’anunci surt sense la càmera petita. Posa-li un nom amb «Càmera».`);
    try {
      await this.req('CreateScene', { sceneName: AD_SCENE });
    } catch (e) {
      if (!is(e, 601)) throw e;
    }
    const keep = new Set([overlay, camera.name, ...audio]);
    const { sceneItems } = await this.req<{ sceneItems: SceneItem[] }>('GetSceneItemList', { sceneName: AD_SCENE });
    for (const it of sceneItems) {
      if (!keep.has(it.sourceName) || it.sourceType === 'OBS_SOURCE_TYPE_SCENE') await this.req('RemoveSceneItem', { sceneName: AD_SCENE, sceneItemId: it.sceneItemId });
    }
    for (const name of audio) {
      const a = await this.itemIn(AD_SCENE, name);
      await this.req('SetSceneItemEnabled', { sceneName: AD_SCENE, sceneItemId: a.id, sceneItemEnabled: true });
    }
    const cam = await this.itemIn(AD_SCENE, camera.name);
    const video = await this.req<{ baseWidth: number; baseHeight: number }>('GetVideoSettings');
    const sx = video.baseWidth / 1920;
    const sy = video.baseHeight / 1080;
    // It fills the window without stretching (the same crop as in the live scene); what is left over stays under the overlay.
    await this.req('SetSceneItemTransform', {
      sceneName: AD_SCENE,
      sceneItemId: cam.id,
      sceneItemTransform: {
        positionX: (SPLIT_CAM.x - SPLIT_CAM_BLEED) * sx,
        positionY: (SPLIT_CAM.y - SPLIT_CAM_BLEED) * sy,
        alignment: 5,
        rotation: 0,
        boundsType: 'OBS_BOUNDS_SCALE_OUTER',
        boundsWidth: (SPLIT_CAM.w + SPLIT_CAM_BLEED * 2) * sx,
        boundsHeight: (SPLIT_CAM.h + SPLIT_CAM_BLEED * 2) * sy,
        boundsAlignment: 0,
        ...camera.crop,
      },
    });
    await this.req('SetSceneItemEnabled', { sceneName: AD_SCENE, sceneItemId: cam.id, sceneItemEnabled: true });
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
    this.patch({ busy: 'Anunci amb la càmera…' });
    // The frame stays on screen (window covered) from now until the live scene is back on air.
    this.onFx({ camScene: true, camLive: false });
    try {
      await this.buildAdScene(live, overlay);
      this.split = { live };
      save(SPLIT_KEY, this.split);
      await this.req('SetCurrentProgramScene', { sceneName: AD_SCENE });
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

  /** The live scene on air again. */
  private async giveBack(was: SplitOn) {
    if (was.item != null) {
      try {
        await this.req('SetSceneItemEnabled', { sceneName: was.live, sceneItemId: was.item, sceneItemEnabled: true });
      } catch {
        /* the scene or the item no longer exists */
      }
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

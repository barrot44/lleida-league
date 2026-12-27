import type { ObsCommand, ObsExecStatus } from '@/obs/types';
import { ObsRequestError, ObsSocket } from '@/obs/obsSocket';
import { sendExecStatus } from '@/obs/bus';

/**
 * Runs INSIDE OBS (in the overlay browser source) when its URL carries the obs-websocket address in the hash
 * (`/obs#obs=ws://localhost:4455&pw=…`; the hash never leaves the PC). It executes the commands published by the
 * control panel — from the PC or from a phone — perfectly in sync with its own animations:
 *  - scene changes behind the Lleida League logo transition,
 *  - video files of the OBS computer (the dice result videos): played in a dedicated scene, then back to the live one.
 */

// The names are kept from older versions, so the scene an OBS already has is reused instead of making a new one.
export const VIDEO_SCENE = 'Lleida League · Repetició';
export const VIDEO_MEDIA = 'Lleida League · Vídeo repetició';

const COVER_IN_MS = 560;
const COVER_OUT_MS = 520;
const MAX_AGE_MS = 60_000;
const DONE_KEY = 'lleida-league:obs-done';

export interface ExecFx {
  cover: boolean;
  /** Title and caption over the video played in OBS. */
  video: { label: string; title: string } | null;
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

  constructor(
    private url: string,
    private password: string,
    private onFx: (fx: Partial<ExecFx>) => void,
  ) {
    const s = this.socket;
    s.on('CurrentProgramSceneChanged', (d) => {
      const name = String(d.sceneName);
      if (name !== VIDEO_SCENE) this.lastLiveScene = name;
      this.patch({ currentScene: name });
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
    if (res.currentProgramSceneName !== VIDEO_SCENE) this.lastLiveScene = res.currentProgramSceneName;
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
    const back = this.status.currentScene && this.status.currentScene !== VIDEO_SCENE ? this.status.currentScene : this.lastLiveScene;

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
}

function sceneNames(scenes: unknown) {
  return ((scenes as { sceneName: string; sceneIndex: number }[]) ?? [])
    .slice()
    .sort((a, b) => b.sceneIndex - a.sceneIndex)
    .map((s) => s.sceneName);
}

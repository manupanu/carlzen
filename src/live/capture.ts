import type { Img } from './recognizer';

/** Fractions (0..1) of the shared video frame, so a region survives the stream being resized. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BOARD_PX = 256; // the board is rescaled to 256x256 (32px per square) before recognition

export class Capture {
  readonly video = document.createElement('video');
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private onTrackEnded: (() => void) | null = null;
  private onVideoReady: (() => void) | null = null;
  private startId = 0;
  private starting = false;
  private work = document.createElement('canvas');
  private frame = document.createElement('canvas');

  constructor() {
    this.video.muted = true;
    this.video.playsInline = true;
    this.work.width = BOARD_PX;
    this.work.height = BOARD_PX;
  }

  /** True once a display-media stream has been acquired (even before its first frame arrives). */
  get streaming() {
    return this.stream !== null;
  }

  get active() {
    return this.stream !== null && this.video.videoWidth > 0 && this.video.videoHeight > 0;
  }

  async start(onEnded: () => void, onReady: () => void = onEnded) {
    if (this.stream || this.starting) return;
    const id = ++this.startId;
    this.starting = true;
    let stream: MediaStream;
    try {
      // `cursor` is missing from TypeScript's DOM types; browsers that ignore it still record the cursor,
      // which the recognizer and tracker are built to tolerate.
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 10, cursor: 'never' } as MediaTrackConstraints,
        audio: false,
      });
    } finally {
      if (id === this.startId) this.starting = false;
    }

    if (id !== this.startId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const track = stream.getVideoTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('No video track available.');
    }

    this.stream = stream;
    this.track = track;
    this.onTrackEnded = () => {
      if (this.stream !== stream) return;
      this.stop();
      onEnded();
    };
    this.onVideoReady = () => {
      if (this.stream !== stream) return;
      onReady();
    };
    track.addEventListener('ended', this.onTrackEnded);
    this.video.addEventListener('loadedmetadata', this.onVideoReady);
    this.video.addEventListener('resize', this.onVideoReady);
    this.video.srcObject = stream;
    // Do not wait for the first frame: play() only resolves once one arrives, and a static window can take
    // a while. `active` turns true by itself as soon as the video has a size.
    void this.video.play().catch(() => {});
  }

  stop() {
    this.startId++;
    this.starting = false;
    if (this.track && this.onTrackEnded) {
      this.track.removeEventListener('ended', this.onTrackEnded);
    }
    if (this.onVideoReady) {
      this.video.removeEventListener('loadedmetadata', this.onVideoReady);
      this.video.removeEventListener('resize', this.onVideoReady);
    }
    this.track = null;
    this.onTrackEnded = null;
    this.onVideoReady = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /** The whole shared frame, scaled down to at most `maxWidth` pixels wide (for finding the board). */
  grabFrame(maxWidth = 800): Img | null {
    if (!this.active || maxWidth <= 0) return null;
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    const scale = Math.min(1, maxWidth / vw);
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    if (this.frame.width !== w || this.frame.height !== h) {
      this.frame.width = w;
      this.frame.height = h;
    }
    const ctx = this.frame.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(this.video, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  }

  /** Crops the region out of the current frame and returns it at 256x256. */
  grabBoard(region: Region): Img | null {
    if (!this.active) return null;
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    const sx = Math.max(0, Math.min(vw, region.x * vw));
    const sy = Math.max(0, Math.min(vh, region.y * vh));
    const ex = Math.max(0, Math.min(vw, (region.x + region.w) * vw));
    const ey = Math.max(0, Math.min(vh, (region.y + region.h) * vh));
    const sw = ex - sx;
    const sh = ey - sy;
    if (sw <= 0 || sh <= 0) return null;
    const ctx = this.work.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(this.video, sx, sy, sw, sh, 0, 0, BOARD_PX, BOARD_PX);
    return ctx.getImageData(0, 0, BOARD_PX, BOARD_PX);
  }
}

const mediaEvents = ['play', 'pause', 'seeked', 'ended', 'ratechange'];

/** Uses the same room clock for the desktop player and the WebXR video texture. */
export default class WorkshopVideoPlayback {
  constructor(workshop, item, video, desktop = false) {
    this.workshop = workshop;
    this.item = item;
    this.video = video;
    this.desktop = desktop;
    // A fresh monitor has no playback command. The browser can set paused
    // to false one frame before dispatching "play" to the room.
    this.lastState = 'initial';
    this.onMediaChange = () => this.publish();
    for (const event of mediaEvents) video.addEventListener(event, this.onMediaChange);
  }

  time() {
    const time = this.workshop.videoTime(this.item);
    return Number.isFinite(this.video.duration) ? Math.min(time, this.video.duration) : time;
  }

  publish() {
    const {workshop, item, video} = this;
    if (!workshop.roomId || this.disposed || !workshop.canControlVideo(item) || video.seeking) return;
    const state = item.playback;
    const change = {playing: !video.paused && !video.ended, time: video.currentTime, rate: video.playbackRate || 1};
    if (!this.sending && Boolean(state?.playing) === change.playing && (state?.rate || 1) === change.rate &&
        Math.abs(this.time() - change.time) < .45) return;
    this.pending = change;
    if (!this.sending) this.sendPending();
  }

  async sendPending() {
    this.sending = true;
    try {
      while (this.pending && !this.disposed) {
        const change = this.pending; this.pending = null;
        await this.workshop.setPlayback(this.item, change);
        this.item = this.workshop.items.find(item => item.id === this.item.id) || this.item;
      }
    } catch (error) {
      if (!this.disposed) {
        this.workshop.studio.message(error.message);
        this.lastState = undefined;
        this.workshop.poll();
      }
      this.pending = null;
    } finally {
      this.sending = false;
    }
  }

  sync(item, now = performance.now()) {
    this.item = item;
    const {workshop, video} = this, shared = Boolean(workshop.roomId);
    const controller = workshop.canControlVideo(item);
    if (this.desktop && video.controls !== (!shared || controller)) video.controls = !shared || controller;
    if (!shared || this.sending || video.error) return;

    const state = item.playback, key = state ? `${state.updatedAt}/${state.time}/${state.playing}/${state.rate}` : 'initial';
    const changed = key !== this.lastState;
    if (changed) { this.lastState = key; this.needsGesture = false; this.needsSeek = true; }
    if (video.readyState >= 1 && !video.seeking && (changed || this.needsSeek || now >= (this.nextCheck || 0))) {
      const time = this.time();
      this.nextCheck = now + 1000;
      const tolerance = this.needsSeek ? .12 : .6;
      this.needsSeek = false;
      if (Math.abs(time - video.currentTime) > tolerance) video.currentTime = time;
      const rate = state?.rate || 1;
      if (video.playbackRate !== rate) video.playbackRate = rate;
    }

    if (state?.playing && (!Number.isFinite(video.duration) || this.time() < video.duration)) {
      if (video.paused && !this.starting && !this.needsGesture && (changed || !controller || this.needsSeek)) this.startShared();
    } else if (!video.paused && (changed || !controller)) video.pause();
  }

  startShared() {
    const {video} = this;
    this.starting = Promise.resolve(video.play()).catch(error => {
      if (this.disposed || error.name === 'AbortError' || !this.item.playback?.playing) return;
      if (error.name !== 'NotAllowedError') { this.needsGesture = true; return; }
      video.muted = true;
      this.mutedBySync = true;
      return video.play().catch(() => { this.needsGesture = true; });
    }).finally(() => { this.starting = null; });
  }

  audible() {
    const {video} = this;
    video.muted = false;
    this.mutedBySync = this.needsGesture = false;
    return video.play().catch(error => {
      if (this.workshop.roomId && this.item.playback?.playing) this.needsGesture = true;
      throw error;
    });
  }

  activate() {
    const {workshop, item, video} = this;
    if (workshop.roomId && (this.mutedBySync || this.needsGesture || !workshop.canControlVideo(item))) {
      if (item.playback?.playing) return this.audible();
      return;
    }
    if (video.paused) return video.play();
    video.pause();
  }

  dispose() {
    this.disposed = true;
    for (const event of mediaEvents) this.video.removeEventListener?.(event, this.onMediaChange);
  }
}

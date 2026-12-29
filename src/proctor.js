// Client-side proctoring engine for camera verification, fullscreen lock,
// tab/app switch detection, and split-screen / small-window auto-submit.
// Camera video stays strictly local on the device — only lightweight violation
// event metadata is attached to the locked attempt report.

export function detectDeviceLabel() {
  const ua = String(navigator.userAgent || '');
  const w = window.screen?.width || window.innerWidth;
  if (/iPad|Tablet/i.test(ua) || (Math.min(w, window.screen?.height || window.innerHeight) >= 600 && /Android/i.test(ua) && !/Mobile/i.test(ua))) {
    return 'Tablet';
  }
  if (/Mobi|Android|iPhone|iPod/i.test(ua) || w < 640) {
    return 'Mobile Phone';
  }
  return 'Laptop / Desktop';
}

export function isFullscreenSupported() {
  return Boolean(
    document.documentElement.requestFullscreen ||
    document.documentElement.webkitRequestFullscreen
  );
}

export function isCurrentlyFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

export async function requestExamFullscreen() {
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' });
      return true;
    }
    if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitExamFullscreen() {
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      await document.webkitExitFullscreen();
    }
  } catch {
    // Ignore if already exited
  }
}

export async function acquireProctorCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Camera API is unavailable in this browser. Please open the exam in Chrome, Safari, or Edge over HTTPS.');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 320 },
        height: { ideal: 240 },
      },
      audio: false,
    });
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('No live camera video track detected. Please check that your camera is not in use by another app.');
    }
    return stream;
  } catch (err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Camera permission was denied. Allow camera access in your browser settings to start the proctored test.');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error('No camera was found on this device. A working front camera is required for this test.');
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      throw new Error('Your camera is currently busy in another app. Close the other app and try again.');
    }
    throw new Error(err?.message || 'Unable to access camera.');
  }
}

export function stopCameraStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      track.stop();
    });
  } catch {
    // Ignore cleanup errors
  }
}

function nowIstStamp() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date()) + ' IST';
}

export class ProctorMonitor {
  constructor({ stream, onViolation, onLogEvent, getVideoElement }) {
    this.stream = stream;
    this.onViolation = onViolation;
    this.onLogEvent = onLogEvent;
    this.getVideoElement = getVideoElement;

    this.active = false;
    this.violationFired = false;
    this.enteredFullscreen = isCurrentlyFullscreen();
    this.baselineW = window.innerWidth;
    this.baselineH = window.innerHeight;
    this.baselineScreenW = window.screen?.width || window.innerWidth;
    this.baselineScreenH = window.screen?.height || window.innerHeight;
    this.startedAtMs = 0;

    this.blurTimer = null;
    this.resizeTimer = null;
    this.cameraCheckTimer = null;
    this.darkFrameStreak = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 48;
    this.canvas.height = 36;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

    this.boundHandlers = {
      visibilitychange: () => this.handleVisibilityChange(),
      blur: () => this.handleBlur(),
      focus: () => this.handleFocus(),
      fullscreenchange: () => this.handleFullscreenChange(),
      webkitfullscreenchange: () => this.handleFullscreenChange(),
      resize: () => this.handleResize(),
      pagehide: () => this.handlePageHide(),
      copy: (e) => this.blockAction(e, 'Copy disabled during live exam'),
      cut: (e) => this.blockAction(e, 'Cut disabled during live exam'),
      paste: (e) => this.blockAction(e, 'Paste disabled during live exam'),
      contextmenu: (e) => this.blockAction(e, 'Context menu disabled during live exam'),
      keydown: (e) => this.handleKeydown(e),
      beforeunload: (e) => {
        if (this.active && !this.violationFired) {
          e.preventDefault();
          e.returnValue = '';
        }
      },
      trackEnded: () => this.triggerViolation('camera_revoked', 'Camera disconnected or stopped', 'Front camera stream ended while the exam was live.'),
      trackMuted: () => {
        if (!this.active || this.violationFired) return;
        this.emitLog('camera_muted', 'Camera stream muted', 'Temporary camera interruption detected.');
      },
    };
  }

  emitLog(type, label, detail = '') {
    const entry = {
      type,
      label,
      timestamp: nowIstStamp(),
      detail: String(detail || '').slice(0, 180),
    };
    if (this.onLogEvent) this.onLogEvent(entry);
    return entry;
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.violationFired = false;
    this.startedAtMs = Date.now();
    this.enteredFullscreen = isCurrentlyFullscreen();
    this.baselineW = window.innerWidth;
    this.baselineH = window.innerHeight;
    this.darkFrameStreak = 0;

    document.addEventListener('visibilitychange', this.boundHandlers.visibilitychange);
    window.addEventListener('blur', this.boundHandlers.blur);
    window.addEventListener('focus', this.boundHandlers.focus);
    document.addEventListener('fullscreenchange', this.boundHandlers.fullscreenchange);
    document.addEventListener('webkitfullscreenchange', this.boundHandlers.webkitfullscreenchange);
    window.addEventListener('resize', this.boundHandlers.resize);
    window.visualViewport?.addEventListener('resize', this.boundHandlers.resize);
    window.addEventListener('pagehide', this.boundHandlers.pagehide);
    document.addEventListener('copy', this.boundHandlers.copy);
    document.addEventListener('cut', this.boundHandlers.cut);
    document.addEventListener('paste', this.boundHandlers.paste);
    document.addEventListener('contextmenu', this.boundHandlers.contextmenu);
    document.addEventListener('keydown', this.boundHandlers.keydown);
    window.addEventListener('beforeunload', this.boundHandlers.beforeunload);

    const track = this.stream?.getVideoTracks?.()[0];
    if (track) {
      track.addEventListener('ended', this.boundHandlers.trackEnded);
      track.addEventListener('mute', this.boundHandlers.trackMuted);
    }

    // Periodically confirm camera track stays live & lens isn't covered black
    this.cameraCheckTimer = setInterval(() => this.checkCameraHealth(), 3000);
    this.emitLog(
      'session_started',
      'Proctored session locked',
      `${detectDeviceLabel()} · Camera active · Fullscreen ${this.enteredFullscreen ? 'enabled' : 'unavailable (viewport locked)'}`
    );
  }

  stop() {
    this.active = false;
    clearTimeout(this.blurTimer);
    clearTimeout(this.resizeTimer);
    clearInterval(this.cameraCheckTimer);

    document.removeEventListener('visibilitychange', this.boundHandlers.visibilitychange);
    window.removeEventListener('blur', this.boundHandlers.blur);
    window.removeEventListener('focus', this.boundHandlers.focus);
    document.removeEventListener('fullscreenchange', this.boundHandlers.fullscreenchange);
    document.removeEventListener('webkitfullscreenchange', this.boundHandlers.webkitfullscreenchange);
    window.removeEventListener('resize', this.boundHandlers.resize);
    window.visualViewport?.removeEventListener('resize', this.boundHandlers.resize);
    window.removeEventListener('pagehide', this.boundHandlers.pagehide);
    document.removeEventListener('copy', this.boundHandlers.copy);
    document.removeEventListener('cut', this.boundHandlers.cut);
    document.removeEventListener('paste', this.boundHandlers.paste);
    document.removeEventListener('contextmenu', this.boundHandlers.contextmenu);
    document.removeEventListener('keydown', this.boundHandlers.keydown);
    window.removeEventListener('beforeunload', this.boundHandlers.beforeunload);

    const track = this.stream?.getVideoTracks?.()[0];
    if (track) {
      track.removeEventListener('ended', this.boundHandlers.trackEnded);
      track.removeEventListener('mute', this.boundHandlers.trackMuted);
    }
  }

  triggerViolation(type, label, detail) {
    if (!this.active || this.violationFired) return;
    // Brief startup grace (1.2s) solely for browser fullscreen transition settling
    if (type !== 'camera_revoked' && Date.now() - this.startedAtMs < 1200) return;
    this.violationFired = true;
    const entry = this.emitLog(type, label, detail);
    this.stop();
    if (this.onViolation) this.onViolation(entry);
  }

  handleVisibilityChange() {
    if (!this.active || this.violationFired) return;
    if (document.hidden) {
      this.triggerViolation(
        'tab_or_app_switch',
        'Switched tab or left the exam app',
        'Browser visibility changed to hidden while the test was live.'
      );
    }
  }

  handleBlur() {
    if (!this.active || this.violationFired) return;
    clearTimeout(this.blurTimer);
    // Short debounce prevents false positives from OS fullscreen banners
    this.blurTimer = setTimeout(() => {
      if (!this.active || this.violationFired) return;
      if (!document.hasFocus()) {
        this.triggerViolation(
          'window_blur',
          'Window lost focus to another app',
          'Exam window lost active focus (overlay, popup, or app switch detected).'
        );
      }
    }, 350);
  }

  handleFocus() {
    clearTimeout(this.blurTimer);
  }

  handleFullscreenChange() {
    if (!this.active || this.violationFired) return;
    if (isCurrentlyFullscreen()) {
      this.enteredFullscreen = true;
      this.baselineW = window.innerWidth;
      this.baselineH = window.innerHeight;
      return;
    }
    if (this.enteredFullscreen) {
      this.triggerViolation(
        'fullscreen_exit',
        'Exited fullscreen exam mode',
        'Fullscreen lock was exited before submitting the exam.'
      );
    }
  }

  handleResize() {
    if (!this.active || this.violationFired) return;
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      if (!this.active || this.violationFired) return;
      const w = window.visualViewport?.width || window.innerWidth;
      const h = window.visualViewport?.height || window.innerHeight;

      // Allow genuine phone/tablet 90-degree rotation without false positive
      const looksRotated =
        Math.abs(w - this.baselineH) <= 130 && Math.abs(h - this.baselineW) <= 130;
      if (looksRotated) {
        this.baselineW = w;
        this.baselineH = h;
        this.emitLog('orientation_change', 'Device rotated', `Adjusted viewport lock to ${Math.round(w)}×${Math.round(h)}.`);
        return;
      }

      const widthShrank = w < this.baselineW * 0.78;
      const heightShrank = h < this.baselineH * 0.72;
      if (widthShrank || heightShrank) {
        this.triggerViolation(
          'split_screen_resize',
          'Split-screen or small window detected',
          `Viewport shrank from ${Math.round(this.baselineW)}×${Math.round(this.baselineH)} to ${Math.round(w)}×${Math.round(h)}.`
        );
      } else if (w > this.baselineW * 1.05 || h > this.baselineH * 1.05) {
        // Track legitimate maximize expansion as new stricter baseline
        this.baselineW = Math.max(this.baselineW, w);
        this.baselineH = Math.max(this.baselineH, h);
      }
    }, 220);
  }

  handlePageHide() {
    if (!this.active || this.violationFired) return;
    this.triggerViolation(
      'page_left',
      'Left or closed the exam page',
      'Page navigation or backgrounding occurred while the test was live.'
    );
  }

  blockAction(event, label) {
    if (!this.active) return;
    event.preventDefault();
    this.emitLog('blocked_action', label, 'Attempted restricted clipboard or context action.');
  }

  handleKeydown(event) {
    if (!this.active) return;
    const key = String(event.key || '').toLowerCase();
    const ctrlOrMeta = event.ctrlKey || event.metaKey;
    if (
      key === 'f12' ||
      (ctrlOrMeta && ['c', 'v', 'x', 'u', 's', 'p', 'i', 'j'].includes(key)) ||
      (ctrlOrMeta && event.shiftKey && ['i', 'j', 'c'].includes(key))
    ) {
      event.preventDefault();
      this.emitLog('blocked_shortcut', 'Blocked keyboard shortcut', `Blocked ${event.key}`);
    }
  }

  checkCameraHealth() {
    if (!this.active || this.violationFired) return;
    const track = this.stream?.getVideoTracks?.()[0];
    if (!track || track.readyState !== 'live' || !this.stream?.active) {
      this.triggerViolation(
        'camera_revoked',
        'Camera disconnected or stopped',
        'Front camera feed stopped responding during the exam.'
      );
      return;
    }

    const video = this.getVideoElement ? this.getVideoElement() : null;
    if (!video || video.readyState < 2 || !this.ctx) return;
    try {
      this.ctx.drawImage(video, 0, 0, 48, 36);
      const pixels = this.ctx.getImageData(0, 0, 48, 36).data;
      let totalLum = 0;
      const count = pixels.length / 4;
      for (let i = 0; i < pixels.length; i += 4) {
        totalLum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      }
      const avgLum = totalLum / count;
      if (avgLum < 8) {
        this.darkFrameStreak += 1;
        if (this.darkFrameStreak === 2) {
          this.emitLog('camera_obstructed', 'Camera appears covered or dark', 'Please keep your face visible in the camera frame.');
        }
        if (this.darkFrameStreak >= 4) {
          this.triggerViolation(
            'camera_blocked',
            'Camera blocked or covered continuously',
            'Camera feed remained pitch black for over 12 seconds.'
          );
        }
      } else {
        this.darkFrameStreak = 0;
      }
    } catch {
      // Ignore canvas read errors on restricted WebViews
    }
  }
}

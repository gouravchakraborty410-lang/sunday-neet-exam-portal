import './styles.css';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { formatIstDateTime, normalizeQuestionsPayload, sanitizeImageUrl } from '../lib/exam-utils.js';
import { buildSyllabusIndex } from './neet-syllabus.js';
import {
  createLocalProfile,
  deleteLocalProfile,
  getStaticExamResponse,
  getStaticSavedAttempts,
  getStaticTimePayload,
  submitQuickTestAttempt,
  submitStaticAttempt,
  switchLocalProfile,
} from './static-mode.js';

const STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';
let fbMod = null;
async function loadFirebaseModule() {
  if (STATIC_MODE) return null;
  if (!fbMod) {
    fbMod = await import('./firebase.js');
  }
  return fbMod;
}
import {
  acquireProctorCamera,
  detectDeviceLabel,
  exitExamFullscreen,
  isCurrentlyFullscreen,
  isFullscreenSupported,
  ProctorMonitor,
  requestExamFullscreen,
  stopCameraStream,
} from './proctor.js';

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

// Persistent live camera stream & monitor instance (kept outside virtual HTML re-renders)
let proctorStream = null;
let proctorMonitor = null;
let autoSubmitRetryAfterMs = 0;
let lastBoundarySyncMs = 0;

const state = {
  loading: true,
  error: null,
  exam: null,
  time: null,
  anchorServerMs: 0,
  anchorPerfMs: 0,
  lastSyncedPhase: null,

  user: null,
  authReady: false,
  authAlert: null,
  isAdmin: false,
  pastAttempts: [],
  unsubAttempts: null,

  // Local device isolation & multi-student profiles (static GitHub Pages mode)
  deviceId: '',
  localProfiles: [],
  activeProfile: null,

  // Navigation tab ('home' | 'quick' | 'attempts' | 'reports' | 'saved' | 'account')
  activeTab: 'home',
  homeFilter: 'all',
  attemptSearch: '',
  attemptStatusFilter: 'all',
  selectedReportId: 'latest', // 'latest' | attempt.id

  // Quick practice tests state (always available, any time)
  quickTests: [],
  quickTest: null,
  activeQuickId: null,
  activeCustomQuickTest: null,
  activeSessionKind: null, // 'sunday' | 'quick' | null
  quickEndEpochMs: 0,
  savedMistakeFilter: 'all', // 'all' | 'sunday' | 'quick'

  // Quick Tests syllabus page state
  quickSubject: 'All', // 'All' | 'Physics' | 'Chemistry' | 'Botany' | 'Zoology'
  quickFilter: 'all', // 'all' | 'ready' | '11' | '12'
  quickBranch: 'All', // 'All' | 'Physical' | 'Inorganic' | 'Organic'
  topicSort: 'syllabus', // 'syllabus' | 'count' | 'az'
  quickSearch: '',
  expandedChapters: new Set(),
  expandedChaptersInit: false,

  // Proctored exam session state
  examSessionActive: false, // true only after passing pre-flight camera + fullscreen check
  preflightError: '',
  preflightAgreed: false,
  preflightBusy: false,
  cameraVerified: false,
  fullscreenUsed: false,
  proctoringLog: [],
  violationLock: null, // { reason, log } if offline submit failed during violation

  activeIndex: 0,
  subjectFilter: 'All',
  responses: {},
  markedForReview: new Set(),
  submitting: false,
  autoSubmitTriggered: false,

  // Review state
  activeAttempt: null,
  reviewPersisted: false,
  reviewStatusFilter: 'all',
  reviewSubjectFilter: 'All',

  // Modals: 'preflight' | 'palette' | 'submit-confirm' | 'admin' | 'notifications' | 'image-zoom' | null
  activeModal: null,
  zoomImage: null, // { src, alt }
  toast: null,
  toastTimer: null,

  // Admin upload state (strictly owner-only)
  adminDraft: null,
  adminUploading: false,
  adminStatusMsg: null,
};

const appEl = document.getElementById('app');

// Clean inline SVG icons (Lucide style, crisp 2px strokes)
const ICONS = {
  checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="m8.2 12.2 2.5 2.5 5.2-5.4"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/></svg>`,
  zap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4.5"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-7"/></svg>`,
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18l-6-4-6 4V4z"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20.5a8 8 0 0 1 16 0"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  fileText: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
  award: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6"/><path d="M15.4 12.9 17 22l-5-3-5 3 1.6-9.1"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  flame: `<svg viewBox="0 0 24 24" fill="none" stroke="#f97316" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 7-3 7-7 0-4-3-6.5-4-10-1 2.5-3 3-3 3s1-3-1-6c-3 2.5-6 6-6 11 0 5 3 9 7 9z"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
  atom: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(30 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-30 12 12)"/></svg>`,
  flask: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6.5L4.8 18.2A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-2.8L14 9.5V3"/><path d="M7.5 15h9"/></svg>`,
  leaf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>`,
  dna: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 15c6.667-6 13.333 0 20-6"/><path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993"/><path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993"/><path d="M2 9c6.667 6 13.333 0 20 6"/></svg>`,
  bookOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/></svg>`,
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const MATH_TOKEN_RE = /\$\$([\s\S]+?)\$\$|\$((?:\\.|[^$\\])+?)\$/g;

function renderMathText(value) {
  const str = String(value ?? '');
  if (!str.includes('$')) return esc(str);
  let out = '';
  let lastIndex = 0;
  MATH_TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = MATH_TOKEN_RE.exec(str)) !== null) {
    if (match.index > lastIndex) {
      out += esc(str.slice(lastIndex, match.index));
    }
    const isDisplay = match[1] !== undefined;
    const expr = isDisplay ? match[1] : match[2];
    try {
      out += katex.renderToString(expr, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
        trust: false,
        output: 'html',
      });
    } catch {
      out += esc(match[0]);
    }
    lastIndex = MATH_TOKEN_RE.lastIndex;
  }
  if (lastIndex < str.length) {
    out += esc(str.slice(lastIndex));
  }
  return out;
}

function renderQuestionImage(rawUrl, rawAlt = '', fallbackLabel = 'Question diagram', compact = false) {
  const safeUrl = sanitizeImageUrl(rawUrl);
  if (!safeUrl) return '';
  const alt = String(rawAlt || '').trim();
  return `
    <figure class="q-image-figure ${compact ? 'compact' : ''}">
      <button
        type="button"
        class="q-image-zoom-btn"
        data-zoom-img="${esc(safeUrl)}"
        data-zoom-alt="${esc(alt || fallbackLabel)}"
        aria-label="Zoom ${esc(alt || fallbackLabel)}"
      >
        <img src="${esc(safeUrl)}" alt="${esc(alt || fallbackLabel)}" loading="lazy" decoding="async" data-img-src="${esc(safeUrl)}" />
        <span class="q-image-zoom-hint">${ICONS.search} Tap to zoom</span>
      </button>
      ${alt ? `<figcaption class="q-image-caption">${esc(alt)}</figcaption>` : ''}
    </figure>
  `;
}

function renderOptionContent(optText, optionImages, idx, optKey) {
  const safeImg = Array.isArray(optionImages) ? sanitizeImageUrl(optionImages[idx]) : '';
  if (!safeImg) {
    return `<span class="option-text">${renderMathText(optText)}</span>`;
  }
  const alt = `Option ${optKey}${optText ? `: ${optText}` : ''}`;
  return `
    <span class="option-text option-with-media">
      <span>${renderMathText(optText)}</span>
      <span class="opt-media-wrap">
        <img src="${esc(safeImg)}" alt="${esc(alt)}" class="opt-image" loading="lazy" decoding="async" data-img-src="${esc(safeImg)}" />
        <span
          role="button"
          tabindex="0"
          class="opt-zoom-pill"
          data-zoom-img="${esc(safeImg)}"
          data-zoom-alt="${esc(alt)}"
          aria-label="Zoom ${esc(alt)}"
        >Zoom</span>
      </span>
    </span>
  `;
}

function firstName(user) {
  if (STATIC_MODE && state.activeProfile?.name) {
    return String(state.activeProfile.name).trim().split(/\s+/)[0] || 'Student';
  }
  if (!user) return 'Student';
  const raw = String(user.displayName || user.email || 'Student').trim();
  return raw.split(/[\s@]/)[0] || 'Student';
}

function initials(user) {
  const n = firstName(user);
  return n.charAt(0).toUpperCase();
}

function nowAuthoritativeMs() {
  if (!state.anchorServerMs) return Date.now();
  return Math.round(state.anchorServerMs + (performance.now() - state.anchorPerfMs));
}

function setTimeAnchor(timePayload) {
  state.time = timePayload;
  state.anchorServerMs = timePayload.epochMs;
  state.anchorPerfMs = performance.now();
}

function showToast(message) {
  state.toast = message;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    state.toast = null;
    renderToastOnly();
  }, 3400);
  renderToastOnly();
}

function renderToastOnly() {
  const existing = document.getElementById('portal-toast');
  if (!state.toast) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.textContent = state.toast;
    return;
  }
  const el = document.createElement('div');
  el.id = 'portal-toast';
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = state.toast;
  document.body.appendChild(el);
}

function formatDurationParts(ms) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

function formatShortClock(ms) {
  const { days, hours, minutes, seconds } = formatDurationParts(ms);
  const totalHours = Number(days) * 24 + Number(hours);
  return `${String(totalHours).padStart(2, '0')}:${minutes}:${seconds}`;
}

function getEffectivePhase() {
  if (!state.time) return 'locked';
  const nowMs = nowAuthoritativeMs();
  if (state.time.phase === 'locked' && nowMs >= state.time.windowStartMs) {
    return nowMs >= state.time.windowEndMs ? 'ended' : 'active';
  }
  if (state.time.phase === 'active' && nowMs >= state.time.windowEndMs) {
    return 'ended';
  }
  return state.time.phase;
}

function computeUserStats() {
  const list = state.pastAttempts || [];
  if (!list.length) {
    return { count: 0, avgPercent: 0, bestScore: 0, bestMax: 0, streakWeeks: 0, subjectAgg: [] };
  }
  const sumPct = list.reduce((acc, a) => acc + (a.maxScore > 0 ? Math.max(0, (a.score / a.maxScore) * 100) : 0), 0);
  const avgPercent = Math.round((sumPct / list.length) * 10) / 10;

  let best = list[0];
  for (const a of list) {
    const pA = a.maxScore > 0 ? a.score / a.maxScore : 0;
    const pB = best.maxScore > 0 ? best.score / best.maxScore : 0;
    if (pA > pB) best = a;
  }

  // Unique IST Sunday windows streak count
  const uniqueWindows = new Set(list.filter((a) => a.testType !== 'quick').map((a) => a.windowKey).filter(Boolean));
  const subMap = new Map();
  for (const a of list) {
    for (const s of a.subjectBreakdown || []) {
      if (!subMap.has(s.subject)) {
        subMap.set(s.subject, { subject: s.subject, correct: 0, wrong: 0, skipped: 0, score: 0, maxScore: 0, total: 0 });
      }
      const agg = subMap.get(s.subject);
      agg.correct += s.correct || 0;
      agg.wrong += s.wrong || 0;
      agg.skipped += s.skipped || 0;
      agg.score += s.score || 0;
      agg.maxScore += s.maxScore || 0;
      agg.total += s.total || 0;
    }
  }
  const subjectAgg = Array.from(subMap.values()).map((s) => ({
    ...s,
    answered: s.correct + s.wrong,
    accuracy: s.correct + s.wrong > 0 ? Math.round((s.correct / (s.correct + s.wrong)) * 1000) / 10 : 0,
    percent: s.maxScore > 0 ? Math.max(0, Math.round((s.score / s.maxScore) * 100)) : 0,
  }));

  return {
    count: list.length,
    avgPercent,
    bestScore: best.score,
    bestMax: best.maxScore,
    streakWeeks: uniqueWindows.size,
    subjectAgg,
  };
}

function getSelectedReportAttempt() {
  if (state.activeAttempt && state.selectedReportId === 'active') return state.activeAttempt;
  if (state.selectedReportId && state.selectedReportId !== 'latest') {
    const found = state.pastAttempts.find((a) => a.id === state.selectedReportId);
    if (found) return found;
  }
  return state.activeAttempt || state.pastAttempts[0] || null;
}

function attachCameraElements() {
  if (!proctorStream) return;
  const preVideo = document.getElementById('preflight-video');
  if (preVideo && preVideo.srcObject !== proctorStream) {
    preVideo.srcObject = proctorStream;
    preVideo.play().catch(() => {});
  }
  const pipVideo = document.getElementById('pip-video');
  if (pipVideo && pipVideo.srcObject !== proctorStream) {
    pipVideo.srcObject = proctorStream;
    pipVideo.play().catch(() => {});
  }
}

function teardownProctoring() {
  if (proctorMonitor) {
    proctorMonitor.stop();
    proctorMonitor = null;
  }
  if (proctorStream) {
    stopCameraStream(proctorStream);
    proctorStream = null;
  }
  state.examSessionActive = false;
  state.activeSessionKind = null;
  state.activeQuickId = null;
  state.activeCustomQuickTest = null;
  state.quickEndEpochMs = 0;
  state.cameraVerified = false;
  document.body.classList.remove('exam-locked');
  exitExamFullscreen();
}

async function getAuthHeaders() {
  if (!state.user) return {};
  try {
    const token = await state.user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

async function fetchExamPortalData() {
  try {
    let data;
    if (STATIC_MODE) {
      data = await getStaticExamResponse();
      state.pastAttempts = data.savedAttempts || [];
      state.deviceId = data.deviceId || '';
      state.localProfiles = Array.isArray(data.localProfiles) ? data.localProfiles : [];
      state.activeProfile = data.activeProfile || null;
    } else {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/exam', { headers, cache: 'no-store' });
      data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load exam portal.');
    }

    state.exam = data;
    state.quickTests = Array.isArray(data.quickTests)
      ? data.quickTests
      : data.quickTest
        ? [data.quickTest]
        : [];
    state.quickTest = state.quickTests[0] || null;
    if (!state.expandedChaptersInit && state.quickTests.length > 0) {
      const idx = buildSyllabusIndex(state.quickTests);
      for (const s of idx.subjects) {
        for (const ch of s.chapters) {
          if (ch.hasTests) state.expandedChapters.add(ch.id);
        }
      }
      state.expandedChaptersInit = true;
    }
    state.isAdmin = STATIC_MODE ? false : Boolean(data.isAdmin);
    if (!state.isAdmin && state.activeModal === 'admin') {
      state.activeModal = null;
    }
    setTimeAnchor(data.time);
    state.lastSyncedPhase = data.time.phase;
    state.error = null;

    if (data.existingAttempt) {
      state.activeAttempt = data.existingAttempt;
      state.reviewPersisted = true;
      if (state.examSessionActive && state.activeSessionKind !== 'quick') {
        teardownProctoring();
      }
      if (state.selectedReportId === 'latest') {
        state.selectedReportId = data.existingAttempt.id;
      }
    }

    if (data.questions?.length && state.activeIndex >= data.questions.length) {
      state.activeIndex = 0;
    }

    if (data.time.phase === 'ended' && !state.activeAttempt && !state.autoSubmitTriggered && state.examSessionActive) {
      await submitCurrentAttempt({ submissionType: 'time_up', autoSubmitted: true });
    }
  } catch (err) {
    state.error = err.message || 'Could not reach the exam server.';
  } finally {
    state.loading = false;
    render();
  }
}

async function syncServerTimeOnly() {
  try {
    let nextTime;
    if (STATIC_MODE) {
      nextTime = await getStaticTimePayload(state.exam?.scheduledDate || '');
    } else {
      const res = await fetch('/api/time', { cache: 'no-store' });
      if (!res.ok) return;
      nextTime = await res.json();
    }
    const prevPhase = state.lastSyncedPhase;
    setTimeAnchor(nextTime);
    state.lastSyncedPhase = nextTime.phase;

    if (prevPhase && prevPhase !== nextTime.phase) {
      if (nextTime.phase === 'active' && prevPhase === 'locked') {
        showToast('Sunday test window is now open!');
        await fetchExamPortalData();
      } else if (nextTime.phase === 'ended' && prevPhase === 'active' && state.examSessionActive) {
        await submitCurrentAttempt({ submissionType: 'time_up', autoSubmitted: true });
      }
    }
  } catch {
    // Keep monotonic clock anchor
  }
}

async function submitCurrentAttempt({ submissionType = 'manual', autoSubmitted = false, violationReason = '' } = {}) {
  if (state.submitting) return;
  if (submissionType === 'time_up' && Date.now() < autoSubmitRetryAfterMs) return;

  state.submitting = true;
  state.activeModal = null;
  if (submissionType === 'violation' || submissionType === 'time_up') {
    state.autoSubmitTriggered = true;
  }

  // Always stop camera + unlock fullscreen on submission / violation
  const isQuickSession = state.activeSessionKind === 'quick';
  const capturedQuickId = state.activeQuickId || state.quickTest?.id || '';
  const capturedCustomQuick = state.activeCustomQuickTest;
  const capturedCameraVerified = state.cameraVerified;
  const capturedFullscreenUsed = state.fullscreenUsed;
  const capturedLog = [...state.proctoringLog];
  teardownProctoring();
  render();
  try {
    if (isQuickSession) {
      const data = await submitQuickTestAttempt(state.responses, {
        quickId: capturedQuickId,
        customQuickTest: capturedCustomQuick,
        autoSubmitted: submissionType === 'time_up' || autoSubmitted,
      });
      state.activeAttempt = data.attempt;
      state.pastAttempts = data.savedAttempts || state.pastAttempts;
      state.selectedReportId = data.attempt.id;
      state.reviewPersisted = true;
      state.violationLock = null;
      state.error = null;
      state.activeTab = 'reports';
      if (data.time) setTimeAnchor(data.time);
      showToast(
        submissionType === 'time_up'
          ? 'Quick Test time is up! Graded & wrong answers saved.'
          : 'Quick Test submitted! Wrong answers added to Saved.'
      );
    } else if (STATIC_MODE) {
      const data = await submitStaticAttempt(state.responses, {
        autoSubmitted,
        submissionType,
        violationReason,
        proctoringLog: capturedLog,
        cameraVerified: capturedCameraVerified,
        fullscreenUsed: capturedFullscreenUsed,
        deviceLabel: detectDeviceLabel(),
      });
      state.activeAttempt = data.attempt;
      state.pastAttempts = data.savedAttempts || state.pastAttempts;
      state.selectedReportId = data.attempt.id || 'active';
      state.reviewPersisted = true;
      state.violationLock = null;
      state.error = null;
      state.activeTab = 'reports';
      if (data.time) {
        setTimeAnchor(data.time);
        state.lastSyncedPhase = data.time.phase;
      }
      showToast(
        submissionType === 'violation'
          ? `Auto-submitted: ${violationReason}`
          : submissionType === 'time_up'
            ? 'Time is up (5:00 PM IST). Exam locked and graded.'
            : data.alreadySubmitted
              ? 'Loaded your previously locked attempt.'
              : 'Test submitted and locked!'
      );
    } else if (state.user && state.exam?.persistenceAvailable) {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/attempts/submit', {
        method: 'POST',
        keepalive: submissionType === 'violation',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          responses: state.responses,
          autoSubmitted,
          submissionType,
          violationReason,
          proctoringLog: capturedLog,
          cameraVerified: capturedCameraVerified,
          fullscreenUsed: capturedFullscreenUsed,
          deviceLabel: detectDeviceLabel(),
        }),
      });
      const rawText = await res.text();
      let data = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Unable to reach submission server (HTTP ${res.status}).`);
      }
      if (!res.ok) throw new Error(data.error || 'Submission failed.');

      state.activeAttempt = data.attempt;
      state.selectedReportId = data.attempt.id || 'active';
      state.reviewPersisted = true;
      state.violationLock = null;
      state.error = null;
      state.activeTab = 'reports';
      if (data.time) {
        setTimeAnchor(data.time);
        state.lastSyncedPhase = data.time.phase;
      }
      showToast(
        submissionType === 'violation'
          ? `Auto-submitted: ${violationReason}`
          : submissionType === 'time_up'
            ? 'Time is up (5:00 PM IST). Exam locked and graded.'
            : data.alreadySubmitted
              ? 'Loaded your previously locked attempt.'
              : 'Test submitted and locked!'
      );
    } else if (getEffectivePhase() === 'ended') {
      const res = await fetch('/api/attempts/grade-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responses: state.responses }),
      });
      const rawText = await res.text();
      let data = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Unable to reach grading endpoint (HTTP ${res.status}).`);
      }
      if (res.status === 403 && data?.time) {
        setTimeAnchor(data.time);
        state.autoSubmitTriggered = false;
        autoSubmitRetryAfterMs = Date.now() + 900;
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Failed to compute exam report.');
      state.activeAttempt = {
        ...data.attempt,
        id: 'preview-ended',
        submissionType,
        violationReason,
        proctoringLog: capturedLog,
        cameraVerified: capturedCameraVerified,
        fullscreenUsed: capturedFullscreenUsed,
        deviceLabel: detectDeviceLabel(),
      };
      state.selectedReportId = 'active';
      state.reviewPersisted = false;
      state.error = null;
      state.activeTab = 'reports';
      showToast('Time is up (5:00 PM IST). Exam locked and graded.');
    } else {
      throw new Error('Sign in required to lock and grade a live attempt.');
    }
  } catch (err) {
    if (submissionType === 'violation') {
      // Never unlock back to the questions if a violation occurred offline
      state.violationLock = {
        reason: violationReason || 'Proctoring rule violation detected.',
        log: capturedLog,
      };
    } else {
      state.autoSubmitTriggered = false;
      autoSubmitRetryAfterMs = Date.now() + 2000;
      state.error = err.message || 'Submission encountered an error.';
    }
  } finally {
    state.submitting = false;
    render();
  }
}

async function handleSignIn() {
  if (STATIC_MODE) return null;
  const fb = await loadFirebaseModule();
  state.authAlert = null;
  const result = await fb.signInWithGoogle();
  if (result.redirected) return null;
  if (result.error) {
    state.authAlert = { message: result.error, showExternalLink: result.showExternalLink };
    render();
    return null;
  }
  return result.user;
}

async function handleOpenPreflight() {
  if (state.activeAttempt) {
    state.selectedReportId = state.activeAttempt.id || 'active';
    state.activeTab = 'reports';
    render();
    return;
  }
  if (getEffectivePhase() !== 'active') {
    showToast('This exam is locked until Sunday 1:45 PM IST.');
    return;
  }
  // Require Google Sign-In in server mode so violation auto-submit always locks to Firestore
  if (!STATIC_MODE && !state.user) {
    state.activeTab = 'account';
    showToast('Sign in with Google first to start the proctored test.');
    render();
    return;
  }
  state.preflightError = '';
  state.preflightAgreed = false;
  state.activeModal = 'preflight';
  render();
}

async function handleEnableCameraPreflight() {
  if (state.preflightBusy) return;
  state.preflightBusy = true;
  state.preflightError = '';
  render();
  try {
    if (proctorStream) stopCameraStream(proctorStream);
    proctorStream = await acquireProctorCamera();
    state.cameraVerified = true;
  } catch (err) {
    state.cameraVerified = false;
    state.preflightError = err.message || 'Camera permission required.';
  } finally {
    state.preflightBusy = false;
    render();
  }
}

async function handleLaunchProctoredExam() {
  if (!state.cameraVerified || !proctorStream?.active) {
    state.preflightError = 'Please enable your front camera before starting.';
    render();
    return;
  }
  if (!state.preflightAgreed) {
    state.preflightError = 'Please accept the proctoring lock rules to begin.';
    render();
    return;
  }

  state.preflightBusy = true;
  render();
  const fsEntered = await requestExamFullscreen();
  state.fullscreenUsed = fsEntered;
  state.preflightBusy = false;
  state.activeModal = null;
  state.examSessionActive = true;
  state.activeSessionKind = 'sunday';
  state.quickEndEpochMs = 0;
  state.proctoringLog = [];
  state.violationLock = null;
  state.activeIndex = 0;
  state.responses = {};
  state.markedForReview.clear();
  document.body.classList.add('exam-locked');
  render();

  proctorMonitor = new ProctorMonitor({
    stream: proctorStream,
    getVideoElement: () => document.getElementById('pip-video'),
    onLogEvent: (entry) => {
      state.proctoringLog.push(entry);
      if (state.proctoringLog.length > 25) state.proctoringLog.shift();
      if (entry.type === 'camera_obstructed') {
        showToast('Warning: Keep your face visible in the camera frame.');
      }
    },
    onViolation: (entry) => {
      submitCurrentAttempt({
        submissionType: 'violation',
        autoSubmitted: true,
        violationReason: entry.label,
      });
    },
  });
  proctorMonitor.start();
}

function getActiveQuickTest() {
  if (state.activeCustomQuickTest) return state.activeCustomQuickTest;
  if (state.activeQuickId) {
    const match = state.quickTests.find((qt) => qt.id === state.activeQuickId);
    if (match) return match;
  }
  return state.quickTest || state.quickTests[0] || null;
}

function handleStartQuickTest(quickId = '') {
  const qt = quickId
    ? state.quickTests.find((item) => item.id === quickId) || state.quickTests[0]
    : state.quickTests[0] || state.quickTest;
  if (!qt?.questions?.length) {
    showToast('Quick test is unavailable right now.');
    return;
  }
  state.activeModal = null;
  state.examSessionActive = true;
  state.activeSessionKind = 'quick';
  state.activeCustomQuickTest = null;
  state.activeQuickId = qt.id || null;
  state.quickTest = qt;
  state.quickEndEpochMs = nowAuthoritativeMs() + (qt.durationMinutes || qt.questionCount || 10) * 60_000;
  state.activeIndex = 0;
  state.subjectFilter = 'All';
  state.responses = {};
  state.markedForReview.clear();
  state.proctoringLog = [];
  state.violationLock = null;
  state.autoSubmitTriggered = false;
  state.error = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function handleStartTopicQuickTest(chapterId, topicSlug) {
  const index = buildSyllabusIndex(state.quickTests);
  let foundChapter = null;
  let foundTopic = null;
  for (const s of index.subjects) {
    const ch = s.chapters.find((c) => c.id === chapterId);
    if (ch) {
      foundChapter = ch;
      foundTopic = ch.topics.find((t) => t.slug === topicSlug);
      break;
    }
  }
  if (!foundChapter || !foundTopic || !foundTopic.questions?.length) {
    showToast('No questions available for this topic yet.');
    return;
  }
  const questions = foundTopic.questions.map((q, idx) => ({ ...q, number: idx + 1 }));
  const subjects = Array.from(new Set(questions.map((q) => q.subject).filter(Boolean)));
  const durationMinutes = Math.max(5, questions.length);
  const customId = `topic_${foundChapter.id}_${foundTopic.slug}`;
  state.activeModal = null;
  state.examSessionActive = true;
  state.activeSessionKind = 'quick';
  state.activeQuickId = null;
  state.activeCustomQuickTest = {
    id: customId,
    title: `Quick Test — ${foundChapter.name} · ${foundTopic.name}`,
    chapter: foundChapter.name,
    topic: foundTopic.name,
    durationMinutes,
    questionCount: questions.length,
    maxMarks: questions.length * 4,
    questionIds: questions.map((q) => q.id),
    questions,
    subjects: subjects.length ? subjects : [foundChapter.subject],
  };
  state.quickEndEpochMs = nowAuthoritativeMs() + durationMinutes * 60_000;
  state.activeIndex = 0;
  state.subjectFilter = 'All';
  state.responses = {};
  state.markedForReview.clear();
  state.proctoringLog = [];
  state.violationLock = null;
  state.autoSubmitTriggered = false;
  state.error = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function handleExitQuickTest() {
  state.examSessionActive = false;
  state.activeSessionKind = null;
  state.activeQuickId = null;
  state.activeCustomQuickTest = null;
  state.quickEndEpochMs = 0;
  state.responses = {};
  state.markedForReview.clear();
  state.activeModal = null;
  render();
}

function cancelPreflightModal() {
  state.activeModal = null;
  if (!state.examSessionActive && proctorStream) {
    stopCameraStream(proctorStream);
    proctorStream = null;
    state.cameraVerified = false;
  }
  render();
}

function getActiveSessionQuestions() {
  if (state.activeSessionKind === 'quick') {
    return getActiveQuickTest()?.questions || [];
  }
  return state.exam?.questions || [];
}

function getActiveSessionSubjects() {
  if (state.activeSessionKind === 'quick') {
    return getActiveQuickTest()?.subjects || [];
  }
  return state.exam?.subjects || [];
}

function getCountsSummary() {
  const qs = getActiveSessionQuestions();
  let answered = 0;
  let marked = 0;
  let answeredMarked = 0;
  for (const q of qs) {
    const isAns = Object.prototype.hasOwnProperty.call(state.responses, q.id);
    const isMrk = state.markedForReview.has(q.id);
    if (isAns && isMrk) answeredMarked += 1;
    else if (isAns) answered += 1;
    else if (isMrk) marked += 1;
  }
  return { total: qs.length, answered: answered + answeredMarked, marked, answeredMarked, unanswered: qs.length - answered - answeredMarked };
}

function selectOption(questionId, optionIndex) {
  if (!state.examSessionActive || state.activeAttempt || state.submitting) return;
  if (state.responses[questionId] === optionIndex) delete state.responses[questionId];
  else state.responses[questionId] = optionIndex;
  render();
}

function jumpToQuestion(idx) {
  const qs = getActiveSessionQuestions();
  if (idx < 0 || idx >= qs.length) return;
  state.activeIndex = idx;
  if (state.activeModal === 'palette') state.activeModal = null;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startClockTicker() {
  setInterval(() => {
    if (!state.time) return;
    const nowMs = nowAuthoritativeMs();
    const headerClock = document.getElementById('live-ist-label');
    if (headerClock) headerClock.textContent = formatIstDateTime(nowMs);

    if (state.examSessionActive && state.activeSessionKind === 'quick') {
      const rem = state.quickEndEpochMs - nowMs;
      const timerEl = document.getElementById('live-exam-timer');
      if (timerEl) {
        timerEl.textContent = formatShortClock(rem);
        timerEl.classList.toggle('warning', rem <= 3 * 60_000 && rem > 60_000);
        timerEl.classList.toggle('urgent', rem <= 60_000);
      }
      if (rem <= 0 && !state.submitting) {
        submitCurrentAttempt({ submissionType: 'time_up', autoSubmitted: true });
      }
      return;
    }

    const phase = getEffectivePhase();

    if (state.lastSyncedPhase === 'locked' && nowMs >= state.time.windowStartMs) {
      if (Date.now() - lastBoundarySyncMs >= 1000) {
        lastBoundarySyncMs = Date.now();
        syncServerTimeOnly();
      }
      return;
    }

    if (nowMs >= state.time.windowEndMs && state.examSessionActive && !state.activeAttempt) {
      submitCurrentAttempt({ submissionType: 'time_up', autoSubmitted: true });
      return;
    }

    if (phase === 'locked') {
      const d = formatDurationParts(state.time.windowStartMs - nowMs);
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('cd-days', d.days);
      set('cd-hours', d.hours);
      set('cd-minutes', d.minutes);
      set('cd-seconds', d.seconds);
      return;
    }

    if (phase === 'active') {
      const rem = state.time.windowEndMs - nowMs;
      const timerEl = document.getElementById('live-exam-timer');
      if (timerEl) {
        timerEl.textContent = formatShortClock(rem);
        timerEl.classList.toggle('warning', rem <= 15 * 60_000 && rem > 5 * 60_000);
        timerEl.classList.toggle('urgent', rem <= 5 * 60_000);
      }
    }
  }, 500);

  setInterval(() => syncServerTimeOnly(), 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !state.examSessionActive) syncServerTimeOnly();
  });
}

// --- Rendering Components ---
function renderSidebar() {
  const navItems = [
    ['home', 'Home', ICONS.home],
    ['quick', 'Quick Tests', ICONS.zap],
    ['attempts', 'Attempts', ICONS.list],
    ['reports', 'Full Report', ICONS.chart],
    ['saved', 'Review Bank', ICONS.bookmark],
    ['account', 'Account', ICONS.user],
  ];
  const isOwner = Boolean(state.user && state.isAdmin);
  return `
    <aside class="sidebar" aria-label="Main navigation">
      <div class="brand-row">
        <span class="brand-check">${ICONS.checkCircle}</span>
        <span>NEETFlow</span>
      </div>

      <nav class="sidebar-nav">
        ${navItems
          .map(
            ([id, label, icon]) => `
            <button type="button" class="side-nav-btn ${state.activeTab === id ? 'active' : ''}" data-nav-tab="${id}">
              ${icon}
              <span>${label}</span>
            </button>
          `
          )
          .join('')}
        ${
          isOwner
            ? `<button type="button" class="side-nav-btn" id="btn-sidebar-admin">
                 ${ICONS.settings}
                 <span>Admin Upload</span>
               </button>`
            : ''
        }
      </nav>

      <div class="sidebar-profile">
        ${
          state.user
            ? `<div class="sidebar-user">
                 <div class="avatar-circle sm">
                   ${
                     state.user.photoURL
                       ? `<img src="${esc(state.user.photoURL)}" alt="" referrerpolicy="no-referrer" />`
                       : initials(state.user)
                   }
                 </div>
                 <div style="min-width:0;flex:1;">
                   <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.displayName || firstName(state.user))}</div>
                   <div style="font-size:11px;color:var(--ink-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.email || '')}</div>
                 </div>
               </div>`
            : STATIC_MODE
                ? `<button type="button" class="sidebar-user" data-nav-tab="account" style="width:100%;border:0;background:transparent;padding:0;text-align:left;cursor:pointer;">
                     <div class="avatar-circle sm">${esc(initials(null))}</div>
                     <div style="min-width:0;flex:1;">
                       <div style="font-size:13px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.activeProfile?.name || 'Student 1')}</div>
                       <div class="mono" style="font-size:10.5px;color:var(--ink-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.deviceId || 'This device')} · Switch</div>
                     </div>
                   </button>`
                : `<button type="button" class="btn btn-primary btn-sm" style="width:100%;" data-nav-tab="account">
                     Sign in with Google
                   </button>`
        }
      </div>
    </aside>
  `;
}

function renderBottomNav() {
  const navItems = [
    ['home', 'Home', ICONS.home],
    ['quick', 'Quick', ICONS.zap],
    ['attempts', 'Attempts', ICONS.list],
    ['reports', 'Reports', ICONS.chart],
    ['saved', 'Saved', ICONS.bookmark],
    ['account', 'Account', ICONS.user],
  ];
  return `
    <nav class="bottom-nav" aria-label="Bottom navigation">
      ${navItems
        .map(
          ([id, label, icon]) => `
          <button type="button" class="bottom-nav-btn ${state.activeTab === id ? 'active' : ''}" data-nav-tab="${id}">
            ${icon}
            <span>${label}</span>
          </button>
        `
        )
        .join('')}
    </nav>
  `;
}

function renderTopGreeting(titleOverride = '') {
  const stats = computeUserStats();
  const isOverride = Boolean(state.time?.overrideActive);
  const nowMs = nowAuthoritativeMs();
  const isOwner = Boolean(state.user && state.isAdmin);
  return `
    <header class="greeting-header">
      <div class="greeting-left">
        <div class="avatar-circle mobile-brand-header" data-nav-tab="account" style="cursor:pointer;">
          ${
            state.user?.photoURL
              ? `<img src="${esc(state.user.photoURL)}" alt="" referrerpolicy="no-referrer" />`
              : initials(state.user)
          }
        </div>
        <div class="greeting-meta">
          <div class="brand-row mobile-brand-header" style="font-size:17px;">
            <span class="brand-check" style="width:22px;height:22px;">${ICONS.checkCircle}</span>
            <span>NEETFlow</span>
          </div>
          ${
            titleOverride
              ? `<h1 class="desktop-page-title" style="display:none;" data-desktop-title>${esc(titleOverride)}</h1>`
              : `<div class="greeting-sub">Hi, ${esc(firstName(state.user))} • Ready for Sunday's mock?</div>`
          }
          <div class="greeting-sub" style="display:flex;align-items:center;gap:5px;">
            <span class="sync-indicator ${isOverride ? 'override' : ''}"></span>
            <span id="live-ist-label" class="mono" style="font-size:11px;">${esc(formatIstDateTime(nowMs))}</span>
          </div>
        </div>
      </div>

      <div class="header-right">
        <span class="streak-pill" title="Unique Sunday mocks completed">
          <span style="width:14px;height:14px;display:inline-flex;">${ICONS.flame}</span>
          ${stats.streakWeeks}-Week Streak
        </span>
        ${
          isOwner
            ? `<button type="button" class="btn btn-secondary btn-sm mobile-brand-header" id="btn-header-admin">Admin</button>`
            : ''
        }
        <button type="button" class="icon-btn" id="btn-open-notifs" aria-label="Schedule and proctoring alerts">
          ${ICONS.bell}
          <span class="notif-dot" aria-hidden="true"></span>
        </button>
      </div>
    </header>
  `;
}

function renderAuthAlert() {
  if (!state.authAlert) return '';
  return `
    <div class="notice-banner warning" role="alert" style="margin-bottom:14px;">
      <div class="notice-body">
        <strong>Sign-in attention needed</strong>
        <span>${esc(state.authAlert.message)}</span>
      </div>
      ${
        state.authAlert.showExternalLink
          ? `<a class="btn btn-secondary btn-sm" href="${esc(fbMod ? fbMod.getStandaloneUrl() : window.location.href)}" target="_blank" rel="noopener noreferrer">Open in Browser</a>`
          : ''
      }
      <button type="button" class="btn btn-ghost btn-sm" id="btn-dismiss-auth">Dismiss</button>
    </div>
  `;
}

function renderHomeView() {
  const phase = getEffectivePhase();
  const stats = computeUserStats();
  const nowMs = nowAuthoritativeMs();
  const cd = formatDurationParts(Math.max(0, state.time.windowStartMs - nowMs));
  const ringRadius = 21;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringDash = Math.max(0, Math.min(100, stats.avgPercent)) / 100 * ringCirc;
  const targetTests = Math.max(4, Math.ceil((stats.count + 1) / 4) * 4);
  const progressPct = Math.min(100, Math.round((stats.count / targetTests) * 100));

  const eyebrowClass = phase === 'active' ? 'live' : phase === 'ended' ? 'ended' : '';
  const eyebrowText = phase === 'active' ? 'LIVE NOW • PROCTORED' : phase === 'ended' ? 'WINDOW CLOSED' : 'UPCOMING TEST';

  let ctaHtml = '';
  if (state.activeAttempt && state.activeAttempt.windowKey === state.time.windowKey) {
    ctaHtml = `<button type="button" class="btn btn-primary btn-cta-wide" id="btn-hero-report">View Full Report ${ICONS.arrowRight}</button>`;
  } else if (phase === 'active') {
    ctaHtml = `<button type="button" class="btn btn-primary btn-cta-wide" id="btn-start-proctored">${STATIC_MODE || state.user ? 'Start Proctored Test' : 'Sign in to Start Test'} ${ICONS.arrowRight}</button>`;
  } else if (phase === 'locked') {
    ctaHtml = `<button type="button" class="btn btn-primary btn-cta-wide" disabled>${ICONS.lock} Locked • Sun 1:45 PM IST</button>`;
  } else {
    ctaHtml = `<button type="button" class="btn btn-secondary btn-cta-wide" data-nav-tab="attempts">View Previous Attempts ${ICONS.arrowRight}</button>`;
  }

  const quickAttempts = state.pastAttempts.filter((a) => a.testType === 'quick');
  const latestByQuickId = new Map();
  for (const qa of quickAttempts) {
    const key = qa.quickId || qa.examVersion || qa.examTitle;
    if (!latestByQuickId.has(key)) latestByQuickId.set(key, qa);
  }
  const allItems = [
    ...state.quickTests.map((qt) => ({
      kind: 'quick',
      quickId: qt.id,
      title: qt.title,
      meta: `${qt.questionCount} Qs • ${qt.maxMarks} Marks • ${qt.durationMinutes} Mins`,
      sub: `Anytime practice • ${(qt.topics || []).slice(0, 4).join(', ')}`,
      status: 'quick',
      attempt: latestByQuickId.get(qt.id) || latestByQuickId.get(qt.examVersion) || latestByQuickId.get(qt.title) || null,
    })),
    {
      kind: 'current',
      title: state.exam.title,
      meta: `${state.exam.questionCount} Qs • ${state.exam.maxMarks} Marks • ${state.time.durationMinutes} Mins`,
      sub: state.time.scheduleLabel,
      status:
        state.activeAttempt && state.activeAttempt.windowKey === state.time.windowKey
          ? 'completed'
          : phase === 'active'
            ? 'live'
            : 'locked',
      attempt: state.activeAttempt && state.activeAttempt.windowKey === state.time.windowKey ? state.activeAttempt : null,
    },
    ...state.pastAttempts
      .filter((a) => !(state.activeAttempt && a.id === state.activeAttempt.id && a.windowKey === state.time.windowKey))
      .map((a) => ({
        kind: 'past',
        title: a.examTitle,
        meta: `${a.totalQuestions} Qs • ${a.maxScore} Marks • ${a.windowKey}`,
        sub: a.submissionType === 'violation' ? `Auto-locked: ${a.violationReason}` : `Submitted ${formatIstDateTime(Date.parse(a.submittedAt))}`,
        status: a.submissionType === 'violation' ? 'violation' : 'completed',
        attempt: a,
      })),
  ];

  const filteredItems = allItems.filter((item) => {
    if (state.homeFilter === 'all') return item.kind !== 'quick';
    if (state.homeFilter === 'quick') return item.kind === 'quick' || item.attempt?.testType === 'quick';
    if (state.homeFilter === 'completed') return item.status === 'completed' || item.status === 'violation';
    if (state.homeFilter === 'live') return item.status === 'live';
    if (state.homeFilter === 'locked') return item.status === 'locked';
    return true;
  });

  const isOwner = Boolean(state.user && state.isAdmin);

  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack">
      ${
        state.exam.isSample
          ? `<div class="notice-banner info">
               <div class="notice-body">
                 <strong>Sample paper loaded (${state.exam.questionCount} Qs / ${state.exam.maxMarks} Marks)</strong>
                 <span>${isOwner ? 'Upload your 180-question (720-mark) questions.json anytime from Admin.' : 'Placeholder practice paper active until the admin publishes the Sunday exam.'}</span>
               </div>
               ${isOwner ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-sample-admin">Upload JSON</button>` : ''}
             </div>`
          : ''
      }

      <div class="home-top-grid">
        <section class="hero-card" aria-label="Upcoming exam">
          <div class="hero-eyebrow ${eyebrowClass}">
            ${ICONS.clock}
            <span>${eyebrowText}</span>
          </div>
          <h1 class="hero-title">${esc(state.exam.title)}</h1>
          <p class="hero-desc">${esc(
            state.exam.isSample && !isOwner
              ? 'Camera-proctored Sunday NEET mock test with strict IST window and +4 / −1 / 0 marking.'
              : state.exam.description || 'Camera-proctored NEET mock test with strict IST window and +4 / −1 / 0 marking.'
          )}</p>

          <div class="hero-meta-row">
            <span class="hero-meta-item">${ICONS.clock} ${state.time.durationMinutes} Mins</span>
            <span class="hero-meta-item">${ICONS.fileText} ${state.exam.questionCount} Questions</span>
            <span class="hero-meta-item">${ICONS.award} ${state.exam.maxMarks} Marks</span>
            <span class="hero-meta-item">${ICONS.camera} Camera Proctored</span>
          </div>

          <div class="countdown-strip">
            <span class="countdown-strip-label">
              ${phase === 'active' ? 'Closes at 5:00 PM IST' : phase === 'ended' ? 'Next window opens Sunday' : esc(state.time.scheduleLabel)}
            </span>
            ${
              phase === 'locked'
                ? `<div class="countdown-inline" role="timer" aria-label="Countdown to exam start">
                     <span class="cd-chip" id="cd-days">${cd.days}</span>:
                     <span class="cd-chip" id="cd-hours">${cd.hours}</span>:
                     <span class="cd-chip" id="cd-minutes">${cd.minutes}</span>:
                     <span class="cd-chip" id="cd-seconds">${cd.seconds}</span>
                   </div>`
                : phase === 'active'
                  ? `<span class="status-badge live">LIVE NOW</span>`
                  : `<span class="status-badge timeup">ENDED</span>`
            }
          </div>

          ${ctaHtml}
        </section>

        <div class="stat-cards-grid">
          <div class="card metric-card">
            <div class="metric-top">
              <div>
                <div class="metric-label">Average Score</div>
                <div class="metric-value mono">${stats.count ? `${stats.avgPercent}%` : '—'}</div>
              </div>
              <div class="ring-wrap" aria-hidden="true">
                <svg viewBox="0 0 52 52">
                  <circle cx="26" cy="26" r="${ringRadius}" fill="none" stroke="#e6e8f0" stroke-width="5"></circle>
                  <circle cx="26" cy="26" r="${ringRadius}" fill="none" stroke="#0d9488" stroke-width="5"
                    stroke-linecap="round"
                    stroke-dasharray="${ringDash.toFixed(1)} ${ringCirc.toFixed(1)}"></circle>
                </svg>
                <div class="ring-text mono">${stats.count ? `${Math.round(stats.avgPercent)}%` : '0%'}</div>
              </div>
            </div>
            <div class="metric-sub ${stats.count ? '' : 'muted'}">
              ${stats.count ? `Best: ${stats.bestScore} / ${stats.bestMax} marks` : 'Complete a test to track'}
            </div>
          </div>

          <div class="card metric-card">
            <div>
              <div class="metric-label">Tests Taken</div>
              <div class="metric-value mono">${stats.count} ${stats.count === 1 ? 'Test' : 'Tests'}</div>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${progressPct}%;"></div>
            </div>
            <div class="metric-sub muted">
              ${STATIC_MODE || state.user ? `${targetTests - stats.count} left to next milestone` : 'Sign in to sync history'}
            </div>
          </div>
        </div>
      </div>

      ${
        (() => {
          const syllabusIndex = buildSyllabusIndex(state.quickTests);
          return `
            <section class="card quick-hub-banner" aria-label="Quick Practice Tests Hub">
              <div class="quick-hub-head">
                <div class="list-card-lead">
                  <div class="list-icon-box teal">${ICONS.zap}</div>
                  <div style="min-width:0;">
                    <h2 style="margin:0;font-size:17px;font-weight:800;line-height:1.25;">Quick Tests · NEET Syllabus</h2>
                    <p style="margin:3px 0 0;font-size:12.5px;color:var(--ink-secondary);">
                      ${syllabusIndex.totalLiveTests} live ${syllabusIndex.totalLiveTests === 1 ? 'test' : 'tests'} · ${syllabusIndex.totalQuestions} Qs · ${syllabusIndex.coveredChapters}/${syllabusIndex.totalChapters} chapters ready · Relaxed mode
                    </p>
                  </div>
                </div>
                <button type="button" class="btn btn-teal btn-sm" data-open-quick-page="All">
                  Browse Syllabus ${ICONS.arrowRight}
                </button>
              </div>
              <div class="quick-hub-subjects">
                ${syllabusIndex.subjects
                  .map(
                    (s) => `
                      <button type="button" class="hub-subj-chip ${s.testCount > 0 ? 'has-tests' : ''}" data-open-quick-page="${esc(s.id)}">
                        <span class="hub-subj-name">${esc(s.label)}</span>
                        <span class="hub-subj-count mono">${s.testCount > 0 ? `${s.testCount} live` : `${s.totalChapterCount} ch`}</span>
                      </button>
                    `
                  )
                  .join('')}
              </div>
            </section>
          `;
        })()
      }

      <div class="pill-tabs" role="tablist" aria-label="Filter tests">
        ${[
          ['all', 'All Tests'],
          ['quick', 'Quick Tests'],
          ['completed', 'Completed'],
          ['live', 'Live Now'],
          ['locked', 'Upcoming'],
        ]
          .map(
            ([k, lbl]) =>
              `<button type="button" class="pill-tab ${state.homeFilter === k ? 'active' : ''}" data-home-filter="${k}">${lbl}</button>`
          )
          .join('')}
      </div>

      <div class="list-grid two-col">
        ${
          filteredItems.length === 0
            ? `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--ink-muted);">No tests match this filter yet.</div>`
            : filteredItems
                .map((item) => {
                  const pct = item.attempt?.maxScore > 0 ? Math.max(0, Math.round((item.attempt.score / item.attempt.maxScore) * 100)) : 0;
                  const iconBoxCls = item.status === 'violation' ? 'crimson' : item.status === 'completed' ? 'teal' : item.status === 'quick' || item.status === 'live' ? 'primary' : '';
                  const iconSvg = item.status === 'violation' ? ICONS.alert : item.status === 'completed' ? ICONS.award : item.status === 'quick' ? ICONS.flame : item.status === 'live' ? ICONS.camera : ICONS.clock;
                  return `
                    <article class="card list-card">
                      <div class="list-card-top">
                        <div class="list-card-lead">
                          <div class="list-icon-box ${iconBoxCls}">${iconSvg}</div>
                          <div style="min-width:0;">
                            <h2 class="list-card-title">${esc(item.title)}</h2>
                            <p class="list-card-sub">${esc(item.meta)}</p>
                          </div>
                        </div>
                        ${
                          item.status === 'quick'
                            ? `<span class="status-badge completed">${item.attempt ? `Last • ${pct}%` : 'Anytime'}</span>`
                            : item.status === 'violation'
                              ? `<span class="status-badge violation">Auto-Locked</span>`
                              : item.status === 'completed'
                                ? `<span class="status-badge completed">Completed • ${pct}%</span>`
                                : item.status === 'live'
                                  ? `<span class="status-badge live">Live</span>`
                                  : `<span class="status-badge locked">Locked</span>`
                        }
                      </div>
                      <div class="list-card-footer">
                        <span style="font-size:12px;color:var(--ink-muted);">${esc(item.sub)}</span>
                        ${
                          item.status === 'quick'
                            ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                                 ${item.attempt ? `<button type="button" class="text-link-btn" data-open-report="${esc(item.attempt.id)}">Report</button>` : ''}
                                 <button type="button" class="btn btn-primary btn-sm" data-start-quick="${esc(item.quickId || '')}">${item.attempt ? 'Retake' : 'Start Quick Test'} ${ICONS.arrowRight}</button>
                               </div>`
                            : item.attempt
                              ? `<button type="button" class="text-link-btn" data-open-report="${esc(item.attempt.id)}">Full Report</button>`
                              : item.status === 'live'
                                ? `<button type="button" class="btn btn-primary btn-sm" id="btn-card-start">Start →</button>`
                                : `<span style="font-size:12px;font-weight:600;color:var(--ink-muted);">Sun 1:45 PM IST</span>`
                        }
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function getSubjectIcon(subjectId) {
  if (subjectId === 'Physics') return ICONS.atom;
  if (subjectId === 'Chemistry') return ICONS.flask;
  if (subjectId === 'Botany') return ICONS.leaf;
  if (subjectId === 'Zoology') return ICONS.dna;
  return ICONS.bookOpen;
}

function getLatestQuickAttemptMap() {
  const map = new Map();
  for (const qa of state.pastAttempts) {
    if (qa.testType !== 'quick') continue;
    for (const k of [qa.quickId, qa.examVersion, qa.examTitle]) {
      if (k && !map.has(k)) map.set(k, qa);
    }
  }
  return map;
}

function renderQuickTestActionCard(qt, latestMap) {
  const latest = latestMap.get(qt.id) || latestMap.get(qt.examVersion) || latestMap.get(qt.title) || null;
  const pct = latest?.maxScore > 0 ? Math.max(0, Math.round((latest.score / latest.maxScore) * 100)) : 0;
  const diffLabel = qt.difficulty === 'hard' ? 'Hard' : qt.difficulty === 'easy' ? 'Easy' : qt.difficulty === 'mixed' ? 'Mixed' : '';
  return `
    <article class="qt-drill-card">
      <div class="qt-drill-main">
        <div class="qt-drill-title-row">
          <h4 class="qt-drill-title">${esc(qt.title)}</h4>
          ${diffLabel ? `<span class="diff-chip ${esc(qt.difficulty)}">${esc(diffLabel)}</span>` : ''}
        </div>
        <p class="qt-drill-meta">${qt.questionCount} Qs · ${qt.maxMarks} Marks · ${qt.durationMinutes} Mins${latest ? ` · Last: <strong class="mono">${latest.score}/${latest.maxScore} (${pct}%)</strong>` : ''}</p>
      </div>
      <div class="qt-drill-actions">
        ${latest ? `<button type="button" class="text-link-btn" data-open-report="${esc(latest.id)}">Report</button>` : ''}
        <button type="button" class="btn btn-teal btn-sm" data-start-quick="${esc(qt.id)}">${latest ? 'Retake' : 'Start'} ${ICONS.arrowRight}</button>
      </div>
    </article>
  `;
}

function renderQuickTestsView() {
  const index = buildSyllabusIndex(state.quickTests);
  const latestMap = getLatestQuickAttemptMap();
  const quickAttemptsCount = state.pastAttempts.filter((a) => a.testType === 'quick').length;
  const qRaw = state.quickSearch.trim();
  const qLower = qRaw.toLowerCase();

  // Compute filtered subjects / chapters
  const visibleSubjects = index.subjects
    .filter((s) => state.quickSubject === 'All' || s.id === state.quickSubject)
    .map((s) => {
      const chapters = s.chapters.filter((ch) => {
        if (state.quickFilter === 'ready' && !ch.hasTests) return false;
        if (state.quickFilter === '11' && !String(ch.classLevel).includes('11')) return false;
        if (state.quickFilter === '12' && !String(ch.classLevel).includes('12')) return false;
        if (s.id === 'Chemistry' && state.quickBranch !== 'All' && ch.branch !== state.quickBranch) return false;
        if (!qLower) return true;
        const inChapter = ch.name.toLowerCase().includes(qLower) || ch.unit.toLowerCase().includes(qLower) || (ch.branch || '').toLowerCase().includes(qLower);
        const inSubject = s.label.toLowerCase().includes(qLower);
        const inTopics = ch.topics.some((t) => t.name.toLowerCase().includes(qLower));
        const inTests = ch.tests.some((t) => String(t.title || '').toLowerCase().includes(qLower));
        return inChapter || inSubject || inTopics || inTests;
      });
      return { ...s, filteredChapters: chapters };
    })
    .filter((s) => s.filteredChapters.length > 0);

  const visibleChapterCount = visibleSubjects.reduce((sum, s) => sum + s.filteredChapters.length, 0);
  const showReadyStrip =
    state.quickSubject === 'All' && state.quickFilter === 'all' && !qLower && state.quickTests.length > 0;

  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack">
      <section class="qt-page-header">
        <div>
          <div class="hero-eyebrow live" style="margin-bottom:4px;">${ICONS.zap}<span>ANYTIME PRACTICE · RELAXED MODE</span></div>
          <h1 style="margin:0;font-size:24px;font-weight:800;letter-spacing:-0.025em;">Quick Tests · Full NEET Syllabus</h1>
          <p style="margin:4px 0 0;font-size:13.5px;color:var(--ink-secondary);">
            Organized Subject, Chapter &amp; Topic wise (official NMC syllabus). No camera or fullscreen lock — wrong answers save automatically to Review Bank.
          </p>
        </div>
        <div class="qt-summary-pills">
          <span class="status-badge completed">${index.totalLiveTests} Live ${index.totalLiveTests === 1 ? 'Test' : 'Tests'}</span>
          <span class="status-badge live">${index.totalQuestions} Qs</span>
          <span class="status-badge locked">${index.coveredChapters}/${index.totalChapters} Chapters</span>
          ${quickAttemptsCount > 0 ? `<span class="status-badge timeup">${quickAttemptsCount} Taken</span>` : ''}
        </div>
      </section>

      <section class="subject-cards-grid" aria-label="Choose NEET Subject">
        ${index.subjects
          .map((s) => {
            const isActive = state.quickSubject === s.id;
            const pct = s.totalChapterCount > 0 ? Math.round((s.coveredChapterCount / s.totalChapterCount) * 100) : 0;
            return `
              <button
                type="button"
                class="subject-nav-card accent-${esc(s.accent)} ${isActive ? 'active' : ''}"
                data-quick-subject="${esc(s.id)}"
                aria-pressed="${isActive}"
              >
                <div class="subject-nav-top">
                  <span class="subject-nav-icon">${getSubjectIcon(s.id)}</span>
                  <span class="status-badge ${s.testCount > 0 ? 'completed' : 'locked'}">
                    ${s.testCount > 0 ? `${s.testCount} Live` : 'Upcoming'}
                  </span>
                </div>
                <div class="subject-nav-title">${esc(s.label)}</div>
                <div class="subject-nav-meta">
                  ${s.coveredChapterCount}/${s.totalChapterCount} ch${s.questionCount > 0 ? ` · ${s.questionCount} Qs` : ''}
                </div>
                <div class="progress-track" style="height:5px;margin-top:auto;">
                  <div class="progress-fill ${s.testCount > 0 ? 'teal' : ''}" style="width:${s.testCount > 0 ? Math.max(8, pct) : 0}%;"></div>
                </div>
              </button>
            `;
          })
          .join('')}
      </section>

      <div class="qt-toolbar">
        <div class="search-box">
          ${ICONS.search}
          <input
            type="search"
            id="quick-search-input"
            placeholder="Search chapter, topic, or test..."
            value="${esc(state.quickSearch)}"
          />
        </div>
        <div class="qt-toolbar-actions">
          ${
            state.quickSubject !== 'All'
              ? `<button type="button" class="btn btn-secondary btn-sm" data-quick-subject="All">All Subjects</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" id="btn-qt-expand-all">Expand All</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-qt-collapse-all">Collapse</button>
        </div>
      </div>

      <div class="qt-filters-wrap">
        <div class="pill-tabs" role="tablist" aria-label="Filter syllabus chapters">
          ${[
            ['all', `All Syllabus (${index.totalChapters})`],
            ['ready', `Ready to Take (${index.coveredChapters})`],
            ['11', 'Class 11'],
            ['12', 'Class 12'],
          ]
            .map(
              ([k, lbl]) =>
                `<button type="button" class="pill-tab ${state.quickFilter === k ? 'active' : ''}" data-quick-filter="${k}">${lbl}</button>`
            )
            .join('')}
        </div>
        ${
          state.quickSubject === 'Chemistry'
            ? `<div class="pill-tabs" role="tablist" aria-label="Chemistry branch">
                 ${['All', 'Physical', 'Inorganic', 'Organic']
                   .map(
                     (b) =>
                       `<button type="button" class="pill-tab ${state.quickBranch === b ? 'active' : ''}" data-quick-branch="${b}">${b === 'All' ? 'All Branches' : b}</button>`
                   )
                   .join('')}
               </div>`
            : ''
        }
      </div>

      ${
        showReadyStrip
          ? `<section class="card ready-now-section" aria-label="Ready to Take Quick Tests">
               <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                 <h2 style="margin:0;font-size:16px;font-weight:800;">Ready Now (${state.quickTests.length} Full Chapter Drills)</h2>
                 <span style="font-size:12px;color:var(--ink-muted);font-weight:600;">Plus topic-wise mini-drills inside each chapter below</span>
               </div>
               <div class="list-grid two-col">
                 ${state.quickTests
                   .map((qt) => {
                     const latest = latestMap.get(qt.id) || latestMap.get(qt.examVersion) || latestMap.get(qt.title) || null;
                     const pct = latest?.maxScore > 0 ? Math.max(0, Math.round((latest.score / latest.maxScore) * 100)) : 0;
                     const diffLabel = qt.difficulty === 'hard' ? 'Hard' : qt.difficulty === 'mixed' ? 'Mixed' : '';
                     return `
                       <article class="card list-card ready-test-card">
                         <div class="list-card-top">
                           <div class="list-card-lead">
                             <div class="list-icon-box teal">${getSubjectIcon(qt.subject || (qt.subjects || [])[0])}</div>
                             <div style="min-width:0;">
                               <h3 class="list-card-title">${esc(qt.title)}</h3>
                               <p class="list-card-sub">${esc(qt.subject || '')}${qt.chapter ? ` · ${esc(qt.chapter)}` : ''}</p>
                             </div>
                           </div>
                           <span class="status-badge completed">${latest ? `Last • ${pct}%` : diffLabel || 'Ready'}</span>
                         </div>
                         <div class="list-card-footer">
                           <span style="font-size:12px;color:var(--ink-secondary);font-weight:600;">${qt.questionCount} Qs · ${qt.maxMarks} Marks · ${qt.durationMinutes} Mins</span>
                           <div style="display:flex;gap:8px;align-items:center;">
                             ${latest ? `<button type="button" class="text-link-btn" data-open-report="${esc(latest.id)}">Report</button>` : ''}
                             <button type="button" class="btn btn-teal btn-sm" data-start-quick="${esc(qt.id)}">${latest ? 'Retake' : 'Start'} ${ICONS.arrowRight}</button>
                           </div>
                         </div>
                       </article>
                     `;
                   })
                   .join('')}
               </div>
             </section>`
          : ''
      }

      ${
        visibleChapterCount === 0
          ? `<div class="card" style="text-align:center;padding:34px 20px;color:var(--ink-muted);">
               No chapters or topics match "${esc(qRaw || state.quickFilter)}". Try clearing your search or switching to All Syllabus.
             </div>`
          : visibleSubjects
              .map(
                (s) => `
                  <section class="syllabus-subject-block" aria-label="${esc(s.label)} Syllabus">
                    <div class="syllabus-subject-head">
                      <div class="syllabus-subject-title-row">
                        <span class="subject-nav-icon sm accent-${esc(s.accent)}">${getSubjectIcon(s.id)}</span>
                        <div style="min-width:0;">
                          <h2 style="margin:0;font-size:19px;font-weight:800;">${esc(s.label)}</h2>
                          <p style="margin:1px 0 0;font-size:12.5px;color:var(--ink-muted);">${esc(s.tagline)}</p>
                        </div>
                      </div>
                      <span class="status-badge ${s.testCount > 0 ? 'completed' : 'locked'}">
                        ${s.coveredChapterCount}/${s.totalChapterCount} ready${s.testCount > 0 ? ` · ${s.testCount} ${s.testCount === 1 ? 'test' : 'tests'}` : ''}
                      </span>
                    </div>

                    <div class="syllabus-chapters-list">
                      ${s.filteredChapters
                        .map((ch, idx) => {
                          const isExpanded = Boolean(qLower) || state.expandedChapters.has(ch.id);
                          const chTestsCount = ch.tests.length;
                          const matchedTopics = qLower
                            ? ch.topics.filter(
                                (t) =>
                                  t.name.toLowerCase().includes(qLower) ||
                                  ch.name.toLowerCase().includes(qLower) ||
                                  ch.unit.toLowerCase().includes(qLower) ||
                                  (ch.branch || '').toLowerCase().includes(qLower) ||
                                  s.label.toLowerCase().includes(qLower)
                              )
                            : ch.topics;
                          const baseTopics = matchedTopics.length ? matchedTopics : ch.topics;
                          const topicsToShow = [...baseTopics].sort((a, b) => {
                            if (state.topicSort === 'count') {
                              return (b.questionCount - a.questionCount) || ((a.syllabusOrder ?? 0) - (b.syllabusOrder ?? 0));
                            }
                            if (state.topicSort === 'az') {
                              return a.name.localeCompare(b.name);
                            }
                            return (a.syllabusOrder ?? 0) - (b.syllabusOrder ?? 0);
                          });

                          return `
                            <div class="syllabus-chapter ${ch.hasTests ? 'has-tests' : ''} ${isExpanded ? 'expanded' : ''}">
                              <button
                                type="button"
                                class="syllabus-chapter-trigger"
                                data-toggle-chapter="${esc(ch.id)}"
                                aria-expanded="${isExpanded}"
                              >
                                <div class="chapter-trigger-left">
                                  <span class="chapter-num ${ch.hasTests ? 'ready' : ''}">${String(idx + 1).padStart(2, '0')}</span>
                                  <div style="min-width:0;text-align:left;">
                                    <div class="chapter-name">${esc(ch.name)}</div>
                                    <div class="chapter-meta">
                                      <span>${esc(ch.unit)}</span>
                                      <span>Class ${esc(ch.classLevel)}</span>
                                      ${ch.branch ? `<span class="branch-tag">${esc(ch.branch)}</span>` : ''}
                                      <span>${ch.topics.length} topics</span>
                                      ${ch.readyTopicCount > 0 ? `<span class="ready-topics-count">${ch.readyTopicCount} playable</span>` : ''}
                                    </div>
                                  </div>
                                </div>
                                <div class="chapter-trigger-right">
                                  ${
                                    ch.hasTests
                                      ? `<span class="status-badge completed">${chTestsCount} ${chTestsCount === 1 ? 'Test' : 'Tests'} · ${ch.questionCount} Qs</span>`
                                      : `<span class="status-badge locked">Upcoming</span>`
                                  }
                                  <span class="chapter-chevron">${ICONS.chevronDown}</span>
                                </div>
                              </button>

                              ${
                                isExpanded
                                  ? `<div class="syllabus-chapter-body">
                                       ${
                                         ch.tests.length > 0
                                           ? `<div class="chapter-sub-section">
                                                <div class="chapter-sub-label">Chapter Quick Tests</div>
                                                <div class="chapter-drills-list">
                                                  ${ch.tests.map((qt) => renderQuickTestActionCard(qt, latestMap)).join('')}
                                                </div>
                                              </div>`
                                           : ''
                                       }
                                       <div class="chapter-sub-section">
                                         <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                                           <div class="chapter-sub-label">Topics (${topicsToShow.length})</div>
                                           ${
                                             ch.readyTopicCount > 0
                                               ? `<div class="topic-sort-group" role="group" aria-label="Sort topics">
                                                    ${[
                                                      ['syllabus', 'NCERT'],
                                                      ['count', 'Most Qs'],
                                                      ['az', 'A–Z'],
                                                    ]
                                                      .map(
                                                        ([k, lbl]) =>
                                                          `<button type="button" class="topic-sort-btn ${state.topicSort === k ? 'active' : ''}" data-topic-sort="${k}">${lbl}</button>`
                                                      )
                                                      .join('')}
                                                  </div>`
                                               : ch.hasTests
                                                 ? `<span style="font-size:11.5px;color:var(--ink-muted);">Chapter test covers mixed topics (sub-topics untagged in file)</span>`
                                                 : ''
                                           }
                                         </div>
                                         <div class="topic-grid">
                                           ${topicsToShow
                                             .map((t) => {
                                               const topicKey = `topic_${ch.id}_${t.slug}`;
                                               const tLatest = latestMap.get(topicKey) || null;
                                               const tPct =
                                                 tLatest?.maxScore > 0
                                                   ? Math.max(0, Math.round((tLatest.score / tLatest.maxScore) * 100))
                                                   : 0;
                                               const diffParts = [];
                                               if (t.difficulties.easy) diffParts.push(`${t.difficulties.easy}E`);
                                               if (t.difficulties.medium) diffParts.push(`${t.difficulties.medium}M`);
                                               if (t.difficulties.hard) diffParts.push(`${t.difficulties.hard}H`);
                                               if (t.questionCount > 0) {
                                                 return `
                                                   <div class="topic-row ready">
                                                     <div style="min-width:0;flex:1;">
                                                       <div class="topic-name">${esc(t.name)}</div>
                                                       <div class="topic-meta">
                                                         <strong>${t.questionCount} Qs</strong> · ${t.questionCount * 4} Marks
                                                         ${diffParts.length ? ` · <span class="mono">${esc(diffParts.join(' '))}</span>` : ''}
                                                         ${tLatest ? ` · <span style="color:var(--teal);font-weight:700;">Last ${tPct}%</span>` : ''}
                                                       </div>
                                                     </div>
                                                     <div class="topic-actions">
                                                       ${tLatest ? `<button type="button" class="text-link-btn" style="font-size:12px;" data-open-report="${esc(tLatest.id)}">Report</button>` : ''}
                                                       <button type="button" class="btn btn-teal btn-sm" data-start-topic="${esc(ch.id)}" data-topic-slug="${esc(t.slug)}">
                                                         ${tLatest ? 'Retry' : 'Practice'} ${ICONS.arrowRight}
                                                       </button>
                                                     </div>
                                                   </div>
                                                 `;
                                               }
                                               return `
                                                 <div class="topic-row upcoming">
                                                   <div class="topic-name">${esc(t.name)}</div>
                                                   <span class="topic-empty-pill">No test yet</span>
                                                 </div>
                                               `;
                                             })
                                             .join('')}
                                         </div>
                                       </div>
                                     </div>`
                                  : ''
                              }
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </section>
                `
              )
              .join('')
      }

      ${
        index.unmappedTests.length > 0 && state.quickSubject === 'All' && !qLower
          ? `<section class="syllabus-subject-block">
               <div class="syllabus-subject-head">
                 <h2 style="margin:0;font-size:18px;font-weight:800;">Additional Quick Tests</h2>
                 <span class="status-badge live">${index.unmappedTests.length}</span>
               </div>
               <div class="chapter-drills-list">
                 ${index.unmappedTests.map((qt) => renderQuickTestActionCard(qt, latestMap)).join('')}
               </div>
             </section>`
          : ''
      }
    </div>
  `;
}

function renderAttemptsView() {
  const q = state.attemptSearch.trim().toLowerCase();
  const filtered = state.pastAttempts.filter((a) => {
    const matchText = !q || String(a.examTitle || '').toLowerCase().includes(q) || String(a.windowKey || '').includes(q);
    const st = a.submissionType || (a.autoSubmitted ? 'time_up' : 'manual');
    const matchStatus = state.attemptStatusFilter === 'all' || st === state.attemptStatusFilter;
    return matchText && matchStatus;
  });

  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0;font-size:22px;font-weight:800;">Previous Attempts &amp; Results</h1>
          <p style="margin:2px 0 0;font-size:13.5px;color:var(--ink-secondary);">Every completed Sunday mock, proctoring status, and detailed score report.</p>
        </div>
        <span class="status-badge live">${state.pastAttempts.length} Saved</span>
      </div>

      ${
        !STATIC_MODE && !state.user
          ? `<div class="card" style="text-align:center;padding:34px 20px;">
               <div class="list-icon-box primary" style="margin:0 auto 12px;width:54px;height:54px;">${ICONS.lock}</div>
               <h2 style="margin:0 0 6px;font-size:18px;">Sign in to view past results</h2>
               <p style="margin:0 0 18px;color:var(--ink-secondary);font-size:14px;">Your Sunday test attempts, scores, and integrity reports are saved privately to your Google account.</p>
               <button type="button" class="btn btn-primary" data-nav-tab="account">Go to Sign In ${ICONS.arrowRight}</button>
             </div>`
          : `
            <div class="search-row">
              <div class="search-box">
                ${ICONS.search}
                <input type="search" id="attempt-search-input" placeholder="Search by test name or date (YYYY-MM-DD)..." value="${esc(state.attemptSearch)}" />
              </div>
            </div>

            <div class="pill-tabs">
              ${[
                ['all', 'All Results'],
                ['manual', 'Submitted'],
                ['time_up', '5 PM Auto-Submit'],
                ['violation', 'Proctor Auto-Locked'],
              ]
                .map(
                  ([k, lbl]) =>
                    `<button type="button" class="pill-tab ${state.attemptStatusFilter === k ? 'active' : ''}" data-att-filter="${k}">${lbl}</button>`
                )
                .join('')}
            </div>

            <div class="list-grid">
              ${
                filtered.length === 0
                  ? `<div class="card" style="text-align:center;color:var(--ink-muted);padding:32px;">No matching attempts found yet.</div>`
                  : filtered
                      .map((a) => {
                        const pct = a.maxScore > 0 ? Math.max(0, Math.round((a.score / a.maxScore) * 100)) : 0;
                        const st = a.submissionType || (a.autoSubmitted ? 'time_up' : 'manual');
                        const badge = st === 'violation'
                          ? `<span class="status-badge violation">Integrity Lock</span>`
                          : st === 'time_up'
                            ? `<span class="status-badge timeup">Time Up • ${pct}%</span>`
                            : `<span class="status-badge completed">Submitted • ${pct}%</span>`;
                        return `
                          <article class="card list-card">
                            <div class="list-card-top">
                              <div class="list-card-lead">
                                <div class="list-icon-box ${st === 'violation' ? 'crimson' : 'teal'}">${st === 'violation' ? ICONS.alert : ICONS.award}</div>
                                <div style="min-width:0;">
                                  <h2 class="list-card-title">${esc(a.examTitle)}</h2>
                                  <p class="list-card-sub">
                                    ${a.testType === 'quick' ? '<strong style="color:var(--primary);">Quick Test</strong> • ' : 'Sunday Mock • '}${esc(a.windowKey)} • <strong class="mono">${a.score}/${a.maxScore}</strong> • ${a.accuracy}% acc
                                  </p>
                                </div>
                              </div>
                              ${badge}
                            </div>

                            <div class="progress-track">
                              <div class="progress-fill ${st === 'violation' ? 'crimson' : 'teal'}" style="width:${pct}%;"></div>
                            </div>

                            <div class="list-card-footer">
                              <span style="font-size:12px;color:var(--ink-secondary);">
                                +${a.correctCount} Correct · −${a.wrongCount} Wrong · ${a.skippedCount} Skipped
                                ${a.violationReason ? ` · <strong style="color:var(--crimson);">${esc(a.violationReason)}</strong>` : ''}
                              </span>
                              <button type="button" class="btn btn-primary btn-sm" data-open-report="${esc(a.id)}">
                                Full Report ${ICONS.arrowRight}
                              </button>
                            </div>
                          </article>
                        `;
                      })
                      .join('')
              }
            </div>
          `
      }
    </div>
  `;
}

function renderTrendSvg(attempts) {
  const ordered = [...attempts].reverse();
  if (!ordered.length) return `<p style="color:var(--ink-muted);font-size:13px;">Complete at least one mock test to display your trend chart.</p>`;
  const w = 440;
  const h = 160;
  const padX = 28;
  const padY = 20;
  const stepX = ordered.length > 1 ? (w - padX * 2) / (ordered.length - 1) : 0;
  const pts = ordered.map((a, i) => {
    const pct = a.maxScore > 0 ? Math.max(0, Math.min(100, (a.score / a.maxScore) * 100)) : 0;
    const x = ordered.length > 1 ? padX + i * stepX : w / 2;
    const y = h - padY - (pct / 100) * (h - padY * 2);
    return { x, y, pct: Math.round(pct), label: String(a.windowKey || '').slice(5) || `#${i + 1}` };
  });
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${h - padY} L${pts[0].x.toFixed(1)},${h - padY} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;" role="img" aria-label="Score percentage trend chart">
      <defs>
        <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4b44c6" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#4b44c6" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${[0, 50, 100].map((val) => {
        const yy = h - padY - (val / 100) * (h - padY * 2);
        return `<line x1="${padX}" y1="${yy}" x2="${w - padX}" y2="${yy}" stroke="#e6e8f0" stroke-dasharray="4 4"/>
                <text x="4" y="${yy + 4}" fill="#7b8298" font-size="10">${val}%</text>`;
      }).join('')}
      ${pts.length > 1 ? `<path d="${areaPath}" fill="url(#trendGrad)"/>` : ''}
      ${pts.length > 1 ? `<path d="${linePath}" fill="none" stroke="#4b44c6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      ${pts.map((p) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#4b44c6" stroke="#fff" stroke-width="2"/>
        <text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="#121629" font-size="10.5" font-weight="700">${p.pct}%</text>
        <text x="${p.x.toFixed(1)}" y="${h - 4}" text-anchor="middle" fill="#7b8298" font-size="10">${esc(p.label)}</text>
      `).join('')}
    </svg>
  `;
}

function renderReportsView() {
  const attempt = getSelectedReportAttempt();
  if (!attempt) {
    return `
      ${renderTopGreeting()}
      <div class="card" style="text-align:center;padding:38px 20px;">
        <div class="list-icon-box primary" style="margin:0 auto 12px;width:54px;height:54px;">${ICONS.chart}</div>
        <h1 style="margin:0 0 8px;font-size:21px;">No reports available yet</h1>
        <p style="margin:0 0 18px;color:var(--ink-secondary);font-size:14px;">Once you complete or auto-submit a Sunday test, your full subject-wise report, integrity audit log, and answer explanations appear here.</p>
        <button type="button" class="btn btn-primary" data-nav-tab="home">Back to Dashboard</button>
      </div>
    `;
  }

  const allSelectable = [];
  if (state.activeAttempt) allSelectable.push(state.activeAttempt);
  for (const a of state.pastAttempts) {
    if (!allSelectable.some((x) => x.id === a.id)) allSelectable.push(a);
  }

  const st = attempt.submissionType || (attempt.autoSubmitted ? 'time_up' : 'manual');
  const pct = attempt.maxScore > 0 ? Math.max(0, Math.round((attempt.score / attempt.maxScore) * 100)) : 0;
  const subjects = ['All', ...(attempt.subjectBreakdown || []).map((s) => s.subject)];
  const filteredReview = (attempt.review || []).filter((item) => {
    const matchStatus = state.reviewStatusFilter === 'all' || item.status === state.reviewStatusFilter;
    const matchSub = state.reviewSubjectFilter === 'All' || item.subject === state.reviewSubjectFilter;
    return matchStatus && matchSub;
  });

  const sortedSubs = [...(attempt.subjectBreakdown || [])].sort((a, b) => b.accuracy - a.accuracy);
  const strongest = sortedSubs[0];
  const weakest = sortedSubs[sortedSubs.length - 1];

  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0;font-size:22px;font-weight:800;">Full Exam Report</h1>
          <p style="margin:2px 0 0;font-size:13px;color:var(--ink-secondary);">${
            attempt.testType === 'quick'
              ? 'Complete NEET score breakdown and answer explanations.'
              : 'Complete NEET score breakdown, integrity log, and answer explanations.'
          }</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          ${
            allSelectable.length > 1
              ? `<select class="select-control" id="report-attempt-select" style="width:auto;min-width:210px;max-width:100%;" aria-label="Select attempt report">
                   ${allSelectable.map((a) => `<option value="${esc(a.id)}" ${a.id === attempt.id ? 'selected' : ''}>${esc(a.windowKey)} · ${esc(String(a.examTitle || '').replace(/^Quick Test — /i, '').slice(0, 28))} (${a.score}/${a.maxScore})</option>`).join('')}
                 </select>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" id="btn-print-report">Print / Save PDF</button>
        </div>
      </div>

      <div class="notice-banner ${st === 'violation' ? 'error' : st === 'time_up' ? 'warning' : 'success'}">
        <div class="notice-body">
          <strong>
            ${attempt.testType === 'quick' ? (st === 'time_up' ? 'Quick Test — Time Up & Graded' : 'Quick Test — Completed & Saved') : st === 'violation' ? 'Auto-Submitted — Proctoring Violation Lock' : st === 'time_up' ? 'Auto-Submitted & Locked (5:00 PM IST)' : 'Submitted & Locked'}
          </strong>
          <span>
            ${esc(attempt.examTitle)} • Window ${esc(attempt.windowKey)} • ${esc(formatIstDateTime(Date.parse(attempt.submittedAt)))}
            ${attempt.violationReason ? `<br/><strong>Reason:</strong> ${esc(attempt.violationReason)}` : ''}
          </span>
        </div>
      </div>

      <section class="card report-hero">
        <div class="score-dial-box">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:var(--primary);margin-bottom:4px;">Final NEET Score</div>
          <div class="score-big">${attempt.score}</div>
          <div class="mono" style="font-size:14px;color:var(--ink-secondary);">out of ${attempt.maxScore} (${pct}%)</div>
          <div style="margin-top:8px;font-size:12.5px;font-weight:700;color:var(--teal);">Accuracy: ${attempt.accuracy}%</div>
        </div>

        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="score-stats-grid">
            <div class="stat-tile ok"><div class="stat-tile-label">Correct (+4)</div><div class="stat-tile-val">${attempt.correctCount}</div></div>
            <div class="stat-tile bad"><div class="stat-tile-label">Wrong (−1)</div><div class="stat-tile-val">${attempt.wrongCount}</div></div>
            <div class="stat-tile"><div class="stat-tile-label">Skipped (0)</div><div class="stat-tile-val">${attempt.skippedCount}</div></div>
            <div class="stat-tile"><div class="stat-tile-label">Attempted</div><div class="stat-tile-val">${attempt.answeredCount}/${attempt.totalQuestions}</div></div>
          </div>
          ${
            strongest
              ? `<div style="font-size:13px;color:var(--ink-secondary);padding:10px 12px;border-radius:10px;background:var(--bg-subtle);">
                   <strong>Insight:</strong> Strongest in <strong>${esc(strongest.subject)}</strong> (${strongest.accuracy}% acc).
                   ${weakest && weakest.subject !== strongest.subject ? `Focus next on <strong>${esc(weakest.subject)}</strong> (${weakest.accuracy}% acc).` : ''}
                 </div>`
              : ''
          }
        </div>
      </section>

      <div class="charts-grid">
        <section class="card">
          <h2 style="margin:0 0 10px;font-size:16px;font-weight:800;">Score Trend Across Attempts</h2>
          ${renderTrendSvg(allSelectable)}
        </section>

        <section class="card">
          <h2 style="margin:0 0 8px;font-size:16px;font-weight:800;">Subject Mastery</h2>
          ${(attempt.subjectBreakdown || [])
            .map((s) => {
              const spct = s.maxScore > 0 ? Math.max(0, Math.round((s.score / s.maxScore) * 100)) : 0;
              return `
                <div class="subject-bar-row">
                  <div class="subject-bar-head">
                    <span>${esc(s.subject)}</span>
                    <span class="mono" style="font-size:12.5px;">${s.score}/${s.maxScore} (${s.accuracy}% acc)</span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill ${spct >= 65 ? 'teal' : spct >= 35 ? 'amber' : 'crimson'}" style="width:${spct}%;"></div>
                  </div>
                  <div style="font-size:11.5px;color:var(--ink-muted);">+${s.correct} Correct · −${s.wrong} Wrong · ${s.skipped} Skipped</div>
                </div>
              `;
            })
            .join('')}
        </section>
      </div>

      <section class="card">
        <h2 style="margin:0 0 10px;font-size:16px;font-weight:800;">Subject Score Table</h2>
        <div class="table-scroll">
          <table class="report-table">
            <thead>
              <tr>
                <th>Subject</th><th class="num">Total</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Skipped</th><th class="num">Accuracy</th><th class="num">Score</th>
              </tr>
            </thead>
            <tbody>
              ${(attempt.subjectBreakdown || [])
                .map(
                  (s) => `
                  <tr>
                    <td><strong>${esc(s.subject)}</strong></td>
                    <td class="num">${s.total}</td>
                    <td class="num" style="color:var(--teal);font-weight:700;">${s.correct}</td>
                    <td class="num" style="color:var(--crimson);font-weight:700;">${s.wrong}</td>
                    <td class="num">${s.skipped}</td>
                    <td class="num">${s.accuracy}%</td>
                    <td class="num"><strong>${s.score}</strong> / ${s.maxScore}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      ${
        attempt.testType === 'quick'
          ? ''
          : `<section class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h2 style="margin:0;font-size:16px;font-weight:800;">Proctoring &amp; Integrity Log</h2>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="status-badge ${attempt.cameraVerified ? 'completed' : 'locked'}">${attempt.cameraVerified ? 'Camera Verified' : 'No Camera Data'}</span>
            <span class="status-badge ${attempt.fullscreenUsed ? 'live' : 'locked'}">${attempt.fullscreenUsed ? 'Fullscreen Locked' : 'Viewport Lock'}</span>
            ${attempt.deviceLabel ? `<span class="status-badge locked">${esc(attempt.deviceLabel)}</span>` : ''}
          </div>
        </div>
        ${
          (attempt.proctoringLog || []).length === 0
            ? `<p style="margin:0;font-size:13px;color:var(--ink-muted);">No integrity events recorded for this attempt.</p>`
            : (attempt.proctoringLog || [])
                .map((ev) => {
                  const isBad = ['tab_or_app_switch', 'window_blur', 'fullscreen_exit', 'split_screen_resize', 'camera_revoked', 'camera_blocked', 'page_left'].includes(ev.type);
                  return `
                    <div class="audit-log-item ${isBad ? 'bad' : ''}">
                      <div>
                        <strong>${esc(ev.label)}</strong>
                        ${ev.detail ? `<div style="opacity:0.85;margin-top:2px;">${esc(ev.detail)}</div>` : ''}
                      </div>
                      <span class="mono" style="white-space:nowrap;font-size:11px;">${esc(ev.timestamp)}</span>
                    </div>
                  `;
                })
                .join('')
        }
      </section>`
      }

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div class="pill-tabs">
          ${[
            ['all', `All (${attempt.totalQuestions})`],
            ['correct', `Correct (${attempt.correctCount})`],
            ['wrong', `Wrong (${attempt.wrongCount})`],
            ['skipped', `Skipped (${attempt.skippedCount})`],
          ]
            .map(([k, lbl]) => `<button type="button" class="pill-tab ${state.reviewStatusFilter === k ? 'active' : ''}" data-rev-status="${k}">${lbl}</button>`)
            .join('')}
        </div>
        <div class="pill-tabs">
          ${subjects.map((sub) => `<button type="button" class="pill-tab ${state.reviewSubjectFilter === sub ? 'active' : ''}" data-rev-sub="${esc(sub)}">${esc(sub)}</button>`).join('')}
        </div>
      </div>

      <div class="list-grid">
        ${
          filteredReview.length === 0
            ? `<div class="card" style="text-align:center;color:var(--ink-muted);">No questions match these filters.</div>`
            : filteredReview
                .map((item) => {
                  const m = item.marks > 0 ? `+${item.marks}` : `${item.marks}`;
                  return `
                    <article class="card" style="display:flex;flex-direction:column;gap:12px;">
                      <div class="question-head">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="q-num-badge">Q${item.number}</span>
                          <span class="q-subject-badge">${esc(item.subject)}</span>
                        </div>
                        <span class="status-badge ${item.status === 'correct' ? 'completed' : item.status === 'wrong' ? 'violation' : 'locked'}">
                          ${item.status.toUpperCase()} (${m})
                        </span>
                      </div>
                      <p class="question-stem" style="font-size:15px;">${renderMathText(item.question)}</p>
                      ${renderQuestionImage(item.image, item.imageAlt, `Question ${item.number} figure`)}
                      <div class="options-list">
                        ${item.options
                          .map((opt, idx) => {
                            const isC = idx === item.correctIndex;
                            const isP = idx === item.selectedIndex;
                            const cls = isC ? 'correct-review' : isP ? 'wrong-review' : '';
                            const optKey = OPTION_KEYS[idx] || String(idx + 1);
                            return `
                              <div class="option-item ${cls}" style="cursor:default;">
                                <span class="option-key">${optKey}</span>
                                ${renderOptionContent(opt, item.optionImages, idx, optKey)}
                                ${isC ? `<span class="option-tag correct">${isP ? 'Your Pick · Correct' : 'Correct'}</span>` : isP ? `<span class="option-tag pick">Your Pick</span>` : ''}
                              </div>
                            `;
                          })
                          .join('')}
                      </div>
                      <div class="explanation-box">
                        <strong>Explanation</strong>
                        ${renderMathText(item.explanation)}
                        ${renderQuestionImage(item.explanationImage, item.explanationImageAlt, `Question ${item.number} solution diagram`, true)}
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function renderSavedBankView() {
  const allWrongItems = [];
  for (const a of state.pastAttempts) {
    const kind = a.testType === 'quick' ? 'quick' : 'sunday';
    for (const r of a.review || []) {
      if (r.status === 'wrong') {
        allWrongItems.push({ ...r, examTitle: a.examTitle, windowKey: a.windowKey, testType: kind });
      }
    }
  }
  const wrongItems = allWrongItems.filter((item) =>
    state.savedMistakeFilter === 'all' ? true : item.testType === state.savedMistakeFilter
  );

  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack">
      <section class="card">
        <h1 style="margin:0 0 10px;font-size:20px;font-weight:800;">Anti-Cheating &amp; Exam Rules</h1>
        <ul class="check-list">
          <li><span style="color:var(--teal);">${ICONS.camera}</span><span><strong>Live Front Camera Required (Sunday Mock):</strong> Camera check must pass before starting. Blocking or turning off the camera auto-submits immediately. Video stays private on your device.</span></li>
          <li><span style="color:var(--primary);">${ICONS.lock}</span><span><strong>Tab, App &amp; Split-Screen Lock:</strong> Leaving the browser, opening another app, exiting fullscreen, or shrinking the screen into split-screen/small window immediately auto-submits and locks your Sunday attempt.</span></li>
          <li><span style="color:var(--amber);">${ICONS.clock}</span><span><strong>Strict IST Window:</strong> Sunday Mock opens <strong>1:45 PM IST</strong> and auto-locks at <strong>5:00 PM IST</strong>. Quick Topic Drills can be taken anytime.</span></li>
          <li><span style="color:var(--teal);">${ICONS.award}</span><span><strong>NEET Marking:</strong> +4 Correct · −1 Wrong · 0 Skipped.</span></li>
        </ul>
      </section>

      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h2 style="margin:0;font-size:18px;font-weight:800;">Mistake Revision Bank (${wrongItems.length})</h2>
          <div class="pill-tabs">
            ${[
              ['all', `All (${allWrongItems.length})`],
              ['sunday', `Sunday Mock (${allWrongItems.filter((x) => x.testType === 'sunday').length})`],
              ['quick', `Quick Test (${allWrongItems.filter((x) => x.testType === 'quick').length})`],
            ]
              .map(([k, lbl]) => `<button type="button" class="pill-tab ${state.savedMistakeFilter === k ? 'active' : ''}" data-saved-filter="${k}">${lbl}</button>`)
              .join('')}
          </div>
        </div>
        ${
          wrongItems.length === 0
            ? `<div class="card" style="text-align:center;color:var(--ink-muted);padding:28px;">Questions you get wrong in Sunday mocks or Quick Tests appear here automatically for fast revision.</div>`
            : `<div class="list-grid">
                 ${wrongItems
                   .slice(0, 200)
                   .map(
                     (item) => `
                     <article class="card" style="display:flex;flex-direction:column;gap:10px;">
                       <div class="question-head">
                         <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                           <span class="status-badge ${item.testType === 'quick' ? 'live' : 'locked'}">${item.testType === 'quick' ? 'Quick Test' : 'Sunday Mock'}</span>
                           <span class="q-num-badge">${esc(item.windowKey)} • Q${item.number}</span>
                           <span class="q-subject-badge">${esc(item.subject)}</span>
                         </div>
                         <span class="status-badge violation">−1</span>
                       </div>
                       <p class="question-stem" style="font-size:14.5px;">${renderMathText(item.question)}</p>
                       ${renderQuestionImage(item.image, item.imageAlt, `Question ${item.number} figure`, true)}
                       <div style="font-size:13px;">
                         <span style="color:var(--crimson);font-weight:700;">Your pick:</span> ${renderMathText(item.options[item.selectedIndex] ?? '—')}
                         ${Array.isArray(item.optionImages) && sanitizeImageUrl(item.optionImages[item.selectedIndex]) ? renderQuestionImage(item.optionImages[item.selectedIndex], 'Your picked option diagram', 'Your picked option diagram', true) : ''}
                         <br/>
                         <span style="color:var(--teal);font-weight:700;">Correct:</span> ${renderMathText(item.options[item.correctIndex] ?? '—')}
                         ${Array.isArray(item.optionImages) && sanitizeImageUrl(item.optionImages[item.correctIndex]) ? renderQuestionImage(item.optionImages[item.correctIndex], 'Correct option diagram', 'Correct option diagram', true) : ''}
                       </div>
                       <div class="explanation-box">
                         <strong>Explanation</strong>${renderMathText(item.explanation)}
                         ${renderQuestionImage(item.explanationImage, item.explanationImageAlt, `Question ${item.number} solution diagram`, true)}
                       </div>
                     </article>
                   `
                   )
                   .join('')}
               </div>`
        }
      </div>
    </div>
  `;
}

function renderAccountView() {
  const stats = computeUserStats();
  if (STATIC_MODE) {
    const activeName = state.activeProfile?.name || 'Student 1';
    const profiles = state.localProfiles.length ? state.localProfiles : [{ id: 'default', name: activeName }];
    return `
      ${renderTopGreeting()}
      <div class="dashboard-stack" style="max-width:660px;margin:0 auto;">
        <section class="card" style="text-align:center;padding:28px 22px;background:linear-gradient(180deg,#f3f0fd 0%,#fff 45%);border-color:var(--border-lavender);">
          <div class="brand-row" style="justify-content:center;font-size:21px;margin-bottom:8px;">
            <span class="brand-check" style="width:26px;height:26px;">${ICONS.checkCircle}</span>
            <span>NEETFlow</span>
          </div>
          <div class="avatar-circle lg" style="margin:6px auto 10px;">${esc(initials(null))}</div>
          <h1 style="margin:0 0 6px;font-size:22px;font-weight:800;">${esc(activeName)}</h1>
          <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            <span class="status-badge completed">Private to this device</span>
            ${state.deviceId ? `<span class="status-badge locked mono">${esc(state.deviceId)}</span>` : ''}
          </div>
          <p style="margin:0 0 18px;color:var(--ink-secondary);font-size:13.5px;">
            Anyone opening this site on their own phone, laptop, or browser automatically gets a separate Device ID and sees <strong>only their own progress</strong>.
          </p>
          <div class="stat-cards-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));text-align:left;">
            <div class="card metric-card">
              <div class="metric-label">Tests Completed</div>
              <div class="metric-value mono">${stats.count}</div>
            </div>
            <div class="card metric-card">
              <div class="metric-label">Average Score</div>
              <div class="metric-value mono">${stats.count ? `${stats.avgPercent}%` : '—'}</div>
            </div>
          </div>
        </section>

        <section class="card" style="display:flex;flex-direction:column;gap:14px;">
          <div>
            <h2 style="margin:0 0 3px;font-size:17px;font-weight:800;">Profiles on This Device (${profiles.length})</h2>
            <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);">
              Sharing this phone or laptop with someone else? Add a separate profile so your attempts, reports, and Review Bank never mix.
            </p>
          </div>

          <div class="profile-list">
            ${profiles
              .map((p) => {
                const isActive = p.id === (state.activeProfile?.id || 'default');
                const pCount = getStaticSavedAttempts(p.id).length;
                return `
                  <div class="profile-row ${isActive ? 'active' : ''}">
                    <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                      <div class="avatar-circle sm">${esc(String(p.name || 'S').trim().charAt(0).toUpperCase() || 'S')}</div>
                      <div style="min-width:0;">
                        <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</div>
                        <div style="font-size:12px;color:var(--ink-muted);">${pCount} ${pCount === 1 ? 'attempt' : 'attempts'} saved</div>
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                      ${
                        isActive
                          ? `<span class="status-badge completed">Active</span>`
                          : `<button type="button" class="btn btn-secondary btn-sm" data-switch-profile="${esc(p.id)}">Switch</button>`
                      }
                      ${
                        p.id !== 'default'
                          ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--crimson);" data-delete-profile="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>`
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>

          <form id="new-profile-form" class="new-profile-form">
            <input
              type="text"
              id="new-profile-input"
              maxlength="40"
              placeholder="New student name (e.g. Riya, Brother)..."
              aria-label="New student profile name"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">Add &amp; Switch</button>
          </form>

          <div class="notice-banner info" style="padding:11px 13px;font-size:12.5px;">
            <div class="notice-body">
              <strong>Why Device Storage instead of IP address?</strong>
              <span>Two students on the same Wi-Fi/hotspot share one public IP, and mobile 4G/5G IPs change constantly. Keeping progress isolated per browser Device ID ensures your scores stay private and never clash with others.</span>
            </div>
          </div>
          <p style="margin:0;font-size:12px;color:var(--ink-muted);text-align:center;">
            Exam papers are managed exclusively by the site owner.
          </p>
        </section>
      </div>
    `;
  }
  if (!state.user) {
    return `
      ${renderTopGreeting()}
      <div class="login-card">
        <div class="brand-row" style="justify-content:center;font-size:24px;margin-bottom:8px;">
          <span class="brand-check" style="width:32px;height:32px;">${ICONS.checkCircle}</span>
          <span>NEETFlow</span>
        </div>
        <h1 style="margin:6px 0 6px;font-size:24px;font-weight:800;">Sign in to your Exam Portal</h1>
        <p style="margin:0;color:var(--ink-secondary);font-size:14px;">
          Take camera-proctored Sunday NEET mocks on laptop, tablet, or phone and track your complete performance history.
        </p>

        <ul class="login-features">
          <li>${ICONS.camera}<span>Local camera proctoring (never recorded or uploaded)</span></li>
          <li>${ICONS.shield}<span>Instant auto-submit on tab switch, exit, or split-screen</span></li>
          <li>${ICONS.chart}<span>Saved previous attempts, full reports &amp; mistake bank</span></li>
        </ul>

        <button type="button" class="btn btn-primary google-btn" id="btn-login-google">
          Continue with Google ${ICONS.arrowRight}
        </button>
      </div>
    `;
  }

  const isOwner = Boolean(state.isAdmin);
  return `
    ${renderTopGreeting()}
    <div class="dashboard-stack" style="max-width:680px;margin:0 auto;">
      <section class="card" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
        <div class="avatar-circle lg">
          ${state.user.photoURL ? `<img src="${esc(state.user.photoURL)}" alt="" referrerpolicy="no-referrer" />` : initials(state.user)}
        </div>
        <div style="flex:1;min-width:200px;">
          <h1 style="margin:0;font-size:22px;font-weight:800;">${esc(state.user.displayName || 'Student')}</h1>
          <p style="margin:2px 0 8px;color:var(--ink-secondary);font-size:13.5px;">${esc(state.user.email || '')}</p>
          <span class="status-badge ${isOwner ? 'live' : 'completed'}">${isOwner ? 'Owner / Admin' : 'Verified Student'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-sign-out">Sign out</button>
      </section>

      <div class="stat-cards-grid" style="grid-template-columns:repeat(2,1fr);">
        <div class="card metric-card">
          <div class="metric-label">Tests Completed</div>
          <div class="metric-value mono">${stats.count}</div>
        </div>
        <div class="card metric-card">
          <div class="metric-label">Average Score</div>
          <div class="metric-value mono">${stats.count ? `${stats.avgPercent}%` : '—'}</div>
        </div>
      </div>

      ${
        isOwner
          ? `<section class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:var(--bg-lavender);border-color:var(--border-lavender);">
               <div>
                 <h2 style="margin:0 0 2px;font-size:16px;font-weight:800;">Owner Admin Panel</h2>
                 <p style="margin:0;font-size:13px;color:var(--ink-secondary);">Upload a new Sunday <code>questions.json</code> paper (supports up to 300 Qs / 720+ marks).</p>
               </div>
               <button type="button" class="btn btn-primary btn-sm" id="btn-account-admin">Manage Paper</button>
             </section>`
          : ''
      }
    </div>
  `;
}

function renderPaletteContent(inDrawer = false) {
  const qs = getActiveSessionQuestions();
  const c = getCountsSummary();
  return `
    <div class="palette-summary">
      <div class="p-stat ans"><strong>${c.answered}</strong><span>Answered</span></div>
      <div class="p-stat mrk"><strong>${c.marked + c.answeredMarked}</strong><span>Marked</span></div>
      <div class="p-stat"><strong>${c.unanswered}</strong><span>Left</span></div>
    </div>
    <div class="palette-grid">
      ${qs
        .map((q, idx) => {
          const isAns = Object.prototype.hasOwnProperty.call(state.responses, q.id);
          const isMrk = state.markedForReview.has(q.id);
          const cls = ['palette-btn'];
          if (isAns && isMrk) cls.push('answered-marked');
          else if (isAns) cls.push('answered');
          else if (isMrk) cls.push('marked');
          if (idx === state.activeIndex) cls.push('current');
          return `<button type="button" class="${cls.join(' ')}" data-jump-index="${idx}">${q.number}</button>`;
        })
        .join('')}
    </div>
    <button type="button" class="btn btn-teal" style="width:100%;" id="${inDrawer ? 'btn-drawer-submit' : 'btn-sidebar-submit'}">
      Submit Test (${c.answered}/${c.total})
    </button>
  `;
}

function renderProctoredExamView() {
  if (state.violationLock) {
    return `
      <div class="card" style="max-width:540px;margin:40px auto;text-align:center;border-color:var(--crimson-border);">
        <div class="list-icon-box crimson" style="margin:0 auto 12px;width:54px;height:54px;">${ICONS.alert}</div>
        <h1 style="margin:0 0 8px;font-size:22px;color:var(--crimson);">Exam Locked (Violation Detected)</h1>
        <p style="margin:0 0 16px;color:var(--ink-secondary);">${esc(state.violationLock.reason)}</p>
        <p style="margin:0 0 18px;font-size:13px;color:var(--ink-muted);">Your attempt is locked and pending sync. Reconnect to the internet and retry submission.</p>
        <button type="button" class="btn btn-danger" id="btn-retry-violation-submit">Retry Submitting Locked Attempt</button>
      </div>
    `;
  }

  const isQuick = state.activeSessionKind === 'quick';
  const qs = getActiveSessionQuestions();
  const q = qs[state.activeIndex] || qs[0];
  const nowMs = nowAuthoritativeMs();
  const targetEnd = isQuick ? state.quickEndEpochMs : state.time.windowEndMs;
  const rem = Math.max(0, targetEnd - nowMs);
  const timerCls = ['timer-pill'];
  if (isQuick) {
    if (rem <= 60_000) timerCls.push('urgent');
    else if (rem <= 3 * 60_000) timerCls.push('warning');
  } else {
    if (rem <= 5 * 60_000) timerCls.push('urgent');
    else if (rem <= 15 * 60_000) timerCls.push('warning');
  }

  const selectedIdx = Object.prototype.hasOwnProperty.call(state.responses, q.id) ? state.responses[q.id] : null;
  const isMarked = state.markedForReview.has(q.id);
  const counts = getCountsSummary();
  const subjects = ['All', ...getActiveSessionSubjects()];

  return `
    <div class="exam-topbar">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <div class="${timerCls.join(' ')}" id="live-exam-timer">${formatShortClock(rem)}</div>
        ${
          isQuick
            ? `<span class="status-badge completed">QUICK PRACTICE • ANYTIME</span>`
            : `<div class="proctor-live-chip"><span class="pulse-dot"></span><span>PROCTORED</span></div>`
        }
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="status-badge completed">+4</span>
        <span class="status-badge violation">−1</span>
        ${isQuick ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-exit-quick">Exit</button>` : ''}
        <button type="button" class="btn btn-secondary btn-sm mobile-palette-trigger" id="btn-open-palette">
          Palette (${counts.answered}/${counts.total})
        </button>
      </div>
    </div>

    <div class="pill-tabs" style="margin-bottom:12px;">
      ${subjects.map((sub) => `<button type="button" class="pill-tab ${state.subjectFilter === sub ? 'active' : ''}" data-subject-tab="${esc(sub)}">${esc(sub)}</button>`).join('')}
    </div>

    <div class="exam-grid">
      <article class="card question-card">
        <div class="question-head">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="q-num-badge">Q${q.number} / ${qs.length}</span>
            <span class="q-subject-badge">${esc(q.subject)}</span>
            ${isQuick && q.topic ? `<span class="q-topic-badge">${esc(q.topic)}</span>` : ''}
            ${selectedIdx !== null ? `<span class="status-badge completed">Answered</span>` : isMarked ? `<span class="status-badge timeup">Marked</span>` : `<span class="status-badge locked">Unanswered</span>`}
          </div>
          <span style="font-size:12px;color:var(--ink-muted);font-weight:700;">${isQuick ? esc(state.activeCustomQuickTest?.topic || getActiveQuickTest()?.chapter || 'Quick Practice Drill') : 'No switching apps'}</span>
        </div>

        <h1 class="question-stem">${renderMathText(q.question)}</h1>
        ${renderQuestionImage(q.image, q.imageAlt, `Question ${q.number} figure`)}

        <div class="options-list" role="radiogroup">
          ${q.options
            .map((opt, idx) => {
              const optKey = OPTION_KEYS[idx] || String(idx + 1);
              return `
              <button type="button" class="option-item ${selectedIdx === idx ? 'selected' : ''}" data-select-opt="${idx}" data-qid="${esc(q.id)}" role="radio" aria-checked="${selectedIdx === idx}">
                <span class="option-key">${optKey}</span>
                ${renderOptionContent(opt, q.optionImages, idx, optKey)}
              </button>
            `;
            })
            .join('')}
        </div>

        <div class="question-actions">
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-prev-q" ${state.activeIndex === 0 ? 'disabled' : ''}>Prev</button>
            <button type="button" class="btn ${isMarked ? 'btn-amber' : 'btn-secondary'} btn-sm" id="btn-mark-q">${isMarked ? 'Marked' : 'Mark'}</button>
            <button type="button" class="btn btn-ghost btn-sm hide-xs" id="btn-clear-q" ${selectedIdx === null ? 'disabled' : ''}>Clear</button>
          </div>
          ${
            state.activeIndex < qs.length - 1
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-next-q">Save &amp; Next ${ICONS.arrowRight}</button>`
              : `<button type="button" class="btn btn-teal btn-sm" id="btn-finish-submit">Submit Test</button>`
          }
        </div>
      </article>

      <aside class="card palette-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h2 style="margin:0;font-size:15px;font-weight:800;">Question Palette</h2>
          <span class="mono" style="font-size:12px;color:var(--ink-muted);">${counts.answered}/${counts.total}</span>
        </div>
        ${renderPaletteContent(false)}
      </aside>
    </div>

    ${
      isQuick
        ? ''
        : `<div class="proctor-pip" aria-label="Live camera proctoring preview">
             <video id="pip-video" autoplay playsinline muted></video>
             <div class="proctor-pip-bar">
               <span style="display:flex;align-items:center;gap:4px;"><span class="pulse-dot"></span>LIVE CAM</span>
               <span>LOCKED</span>
             </div>
           </div>`
    }
  `;
}

function renderModals() {
  if (state.activeModal === 'preflight') {
    const fsAvail = isFullscreenSupported();
    return `
      <div class="overlay-backdrop" id="modal-backdrop">
        <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="pf-title">
          <div class="modal-header">
            <h2 id="pf-title">Exam Security &amp; Camera Check</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-close-preflight">Cancel</button>
          </div>

          <div class="camera-preview-box ${state.cameraVerified ? 'ready' : ''}">
            ${
              state.cameraVerified
                ? `<video id="preflight-video" autoplay playsinline muted></video>
                   <span class="camera-overlay-pill"><span class="pulse-dot"></span> Camera Ready (On-Device Only)</span>`
                : `<div style="text-align:center;color:#cbd5e1;padding:18px;">
                     <div style="width:42px;height:42px;margin:0 auto 10px;opacity:0.8;">${ICONS.camera}</div>
                     <div style="font-weight:700;font-size:14px;">Front Camera Required</div>
                     <div style="font-size:12px;opacity:0.8;margin-top:4px;">Video stays locally on your device for live proctoring.</div>
                   </div>`
            }
          </div>

          ${state.preflightError ? `<div class="notice-banner error" style="margin-bottom:12px;"><div class="notice-body"><span>${esc(state.preflightError)}</span></div></div>` : ''}

          <div style="margin-bottom:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="btn ${state.cameraVerified ? 'btn-teal' : 'btn-primary'} btn-sm" id="btn-enable-camera" ${state.preflightBusy ? 'disabled' : ''}>
              ${state.cameraVerified ? 'Camera Verified ✓ (Re-check)' : state.preflightBusy ? 'Requesting Camera...' : 'Enable Camera'}
            </button>
            <span class="status-badge locked">${esc(detectDeviceLabel())}</span>
            <span class="status-badge ${fsAvail ? 'live' : 'timeup'}">${fsAvail ? 'Fullscreen Lock Supported' : 'Viewport Lock Mode'}</span>
          </div>

          <ul class="check-list">
            <li><strong style="color:var(--crimson);">•</strong><span><strong>Switching tabs, minimizing, or opening another app</strong> auto-submits and locks your test immediately.</span></li>
            <li><strong style="color:var(--crimson);">•</strong><span><strong>Split-screen / small floating windows / exiting fullscreen</strong> triggers instant auto-submission.</span></li>
            <li><strong style="color:var(--crimson);">•</strong><span><strong>Turning off or covering the camera</strong> triggers instant auto-submission.</span></li>
            <li><strong style="color:var(--teal);">•</strong><span>Phone/tablet 90° rotation is safely allowed without false triggers.</span></li>
          </ul>

          <label class="agree-box">
            <input type="checkbox" id="chk-proctor-agree" ${state.preflightAgreed ? 'checked' : ''} />
            <span>I understand leaving this window, opening another app, using split-screen, or blocking my camera will immediately auto-submit and lock my attempt.</span>
          </label>

          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="btn-cancel-preflight">Cancel</button>
            <button type="button" class="btn btn-primary" id="btn-launch-exam" ${!state.cameraVerified || !state.preflightAgreed || state.preflightBusy ? 'disabled' : ''}>
              Enter Fullscreen &amp; Begin Test ${ICONS.arrowRight}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.activeModal === 'palette') {
    return `
      <div class="overlay-backdrop sheet-mode" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h2>Question Palette</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-close-modal">Close</button>
          </div>
          ${renderPaletteContent(true)}
        </div>
      </div>
    `;
  }

  if (state.activeModal === 'submit-confirm') {
    const c = getCountsSummary();
    return `
      <div class="overlay-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h2>Submit &amp; Lock Attempt?</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-close-modal">Close</button>
          </div>
          <p style="margin:0 0 14px;color:var(--ink-secondary);font-size:14px;">Once submitted, your answers are permanently locked and your full report and explanations will open.</p>
          <div class="palette-summary">
            <div class="p-stat ans"><strong>${c.answered}</strong><span>Answered</span></div>
            <div class="p-stat mrk"><strong>${c.marked + c.answeredMarked}</strong><span>Marked</span></div>
            <div class="p-stat"><strong>${c.unanswered}</strong><span>Skipped</span></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="btn-close-modal-cancel">Keep Testing</button>
            <button type="button" class="btn btn-teal" id="btn-confirm-submit">Confirm Submit</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.activeModal === 'notifications') {
    return `
      <div class="overlay-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h2>Schedule &amp; Security Notices</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-close-modal">Close</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;font-size:13.5px;">
            <div class="notice-banner info">
              <div class="notice-body">
                <strong>Next Sunday Window</strong>
                <span>${esc(state.time?.scheduleLabel || 'Sunday 1:45 PM – 5:00 PM IST')}</span>
              </div>
            </div>
            <div class="notice-banner warning">
              <div class="notice-body">
                <strong>Strict Anti-Cheat Enabled</strong>
                <span>Front camera check, fullscreen lock, split-screen detection, and instant auto-submit on app/tab switch are active during all live exams.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (state.activeModal === 'admin' && state.user && state.isAdmin) {
    const draft = state.adminDraft;
    return `
      <div class="overlay-backdrop" id="modal-backdrop">
        <div class="modal-card wide" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h2>Owner Admin · Manage Paper</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-close-modal">Close</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:14px;">
            ${state.adminStatusMsg ? `<div class="notice-banner ${state.adminStatusMsg.type === 'error' ? 'error' : 'success'}"><div class="notice-body"><strong>${esc(state.adminStatusMsg.text)}</strong></div></div>` : ''}
            <div class="list-card" style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:14px;">
              <div class="list-card-top">
                <div>
                  <strong>Active: ${esc(state.exam?.title || '')}</strong>
                  <div class="list-card-sub">${state.exam?.questionCount || 0} Qs • ${state.exam?.maxMarks || 0} Marks</div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-download-template">Template JSON</button>
              </div>
            </div>
            <label class="dropzone" id="admin-dropzone" for="admin-file-input">
              <input type="file" id="admin-file-input" accept=".json,application/json" class="sr-only" />
              <strong style="color:var(--primary);">Choose or drag &amp; drop questions.json</strong>
              <span style="font-size:12px;color:var(--ink-muted);">Up to 300 questions (180 Qs = 720 marks) • Optional image / explanationImage • 1 MB max</span>
            </label>
            ${draft?.error ? `<div class="notice-banner error"><div class="notice-body"><strong>${esc(draft.fileName)}</strong><span>${esc(draft.error)}</span></div></div>` : ''}
            ${
              draft?.normalized
                ? `<div class="card" style="background:var(--bg-subtle);box-shadow:none;">
                     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                       <strong>${esc(draft.fileName)}</strong>
                       <span class="status-badge completed">${draft.normalized.questionCount} Valid Qs • ${draft.normalized.maxMarks} Marks</span>
                     </div>
                     <div class="subject-pills-row">${draft.normalized.subjects.map((s) => `<span class="subject-pill">${esc(s)} ${draft.normalized.subjectCounts[s]} Q</span>`).join('')}</div>
                     <div class="form-grid two-col" style="margin-top:12px;">
                       <div class="field"><label for="admin-paper-title">Test Title</label><input id="admin-paper-title" type="text" maxlength="160" value="${esc(draft.title)}" /></div>
                       <div class="field"><label for="admin-paper-date">Specific Sunday (optional)</label><input id="admin-paper-date" type="date" value="${esc(draft.scheduledDate)}" /></div>
                     </div>
                     <div class="field" style="margin-top:10px;"><label for="admin-paper-desc">Description</label><textarea id="admin-paper-desc" maxlength="600">${esc(draft.description)}</textarea></div>
                   </div>`
                : ''
            }
            <div class="modal-footer" style="margin-top:4px;">
              ${!state.exam?.isSample ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-reset-sample">Restore Sample</button>` : ''}
              <button type="button" class="btn btn-secondary" id="btn-close-modal-cancel">Close</button>
              <button type="button" class="btn btn-primary" id="btn-publish-paper" ${!draft?.normalized || state.adminUploading ? 'disabled' : ''}>
                ${state.adminUploading ? 'Publishing...' : 'Publish Paper'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (state.activeModal === 'image-zoom' && state.zoomImage?.src) {
    const safeZoom = sanitizeImageUrl(state.zoomImage.src);
    if (!safeZoom) return '';
    return `
      <div class="overlay-backdrop lightbox-backdrop" id="lightbox-backdrop">
        <div class="lightbox-card" role="dialog" aria-modal="true" aria-label="${esc(state.zoomImage.alt || 'Diagram preview')}">
          <div class="lightbox-header">
            <span class="lightbox-title">${esc(state.zoomImage.alt || 'Diagram Preview')}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-close-lightbox">Close</button>
          </div>
          <div class="lightbox-stage">
            <img src="${esc(safeZoom)}" alt="${esc(state.zoomImage.alt || 'Diagram preview')}" />
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

function render() {
  if (state.loading) {
    appEl.innerHTML = `<div class="boot-screen" role="status"><div class="boot-spinner"></div><p>Syncing authoritative IST time...</p></div>`;
    return;
  }

  if (state.error && !state.exam) {
    appEl.innerHTML = `
      <div class="main-area">
        <div class="card" style="max-width:460px;margin:48px auto;text-align:center;">
          <h1 style="margin:0 0 8px;font-size:20px;">Unable to load portal</h1>
          <p style="margin:0 0 16px;color:var(--ink-secondary);">${esc(state.error)}</p>
          <button type="button" class="btn btn-primary" id="btn-retry-load">Retry</button>
        </div>
      </div>
    `;
    document.getElementById('btn-retry-load')?.addEventListener('click', () => { state.loading = true; render(); fetchExamPortalData(); });
    return;
  }

  if (state.examSessionActive || state.violationLock) {
    appEl.innerHTML = `
      <div class="portal-shell exam-mode">
        <main class="main-area">
          ${state.error ? `<div class="notice-banner error" style="margin-bottom:12px;"><div class="notice-body"><span>${esc(state.error)}</span></div></div>` : ''}
          ${renderProctoredExamView()}
        </main>
      </div>
      ${renderModals()}
    `;
    bindEvents();
    attachCameraElements();
    renderToastOnly();
    return;
  }

  let tabContent = '';
  if (state.activeTab === 'quick') tabContent = renderQuickTestsView();
  else if (state.activeTab === 'attempts') tabContent = renderAttemptsView();
  else if (state.activeTab === 'reports') tabContent = renderReportsView();
  else if (state.activeTab === 'saved') tabContent = renderSavedBankView();
  else if (state.activeTab === 'account') tabContent = renderAccountView();
  else tabContent = renderHomeView();

  appEl.innerHTML = `
    <div class="portal-shell">
      ${renderSidebar()}
      <main class="main-area">
        ${renderAuthAlert()}
        ${state.error ? `<div class="notice-banner error" style="margin-bottom:14px;"><div class="notice-body"><span>${esc(state.error)}</span></div></div>` : ''}
        ${tabContent}
      </main>
      ${renderBottomNav()}
    </div>
    ${renderModals()}
  `;

  bindEvents();
  attachCameraElements();
  renderToastOnly();
}

function handleAdminFile(file) {
  if (!file) return;
  state.adminStatusMsg = null;
  if (file.size > 1_000_000) {
    state.adminDraft = { fileName: file.name, error: 'File exceeds 1 MB limit.', normalized: null };
    render();
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      const normalized = normalizeQuestionsPayload(parsed);
      state.adminDraft = {
        fileName: file.name,
        rawPayload: parsed,
        normalized,
        error: null,
        title: normalized.title,
        description: normalized.description,
        scheduledDate: normalized.scheduledDate,
      };
    } catch (err) {
      state.adminDraft = { fileName: file.name, rawPayload: null, normalized: null, error: err.message };
    }
    render();
  };
  reader.readAsText(file);
}

async function publishAdminPaper() {
  if (!state.adminDraft?.rawPayload || state.adminUploading) return;
  state.adminUploading = true;
  state.adminStatusMsg = null;
  render();
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        payload: state.adminDraft.rawPayload,
        title: document.getElementById('admin-paper-title')?.value ?? state.adminDraft.title,
        description: document.getElementById('admin-paper-desc')?.value ?? state.adminDraft.description,
        scheduledDate: document.getElementById('admin-paper-date')?.value ?? state.adminDraft.scheduledDate,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Publish failed.');
    state.adminDraft = null;
    state.adminStatusMsg = { type: 'success', text: `Published "${data.summary.title}" (${data.summary.questionCount} Qs / ${data.summary.maxMarks} Marks).` };
    state.activeAttempt = null;
    await fetchExamPortalData();
    showToast('New question paper published!');
  } catch (err) {
    state.adminStatusMsg = { type: 'error', text: err.message };
  } finally {
    state.adminUploading = false;
    render();
  }
}

function bindEvents() {
  // Tab navigation
  document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.navTab;
      state.activeModal = null;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });

  // Quick practice test launch/exit, syllabus page controls & saved mistake filters
  document.querySelectorAll('[data-open-quick-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetSubj = btn.dataset.openQuickPage || 'All';
      state.quickSubject = targetSubj;
      if (targetSubj !== 'Chemistry') state.quickBranch = 'All';
      state.activeTab = 'quick';
      state.activeModal = null;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });
  document.querySelectorAll('[data-quick-subject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.quickSubject || 'All';
      state.quickSubject = next === 'All' || state.quickSubject === next ? 'All' : next;
      if (state.quickSubject !== 'Chemistry') state.quickBranch = 'All';
      render();
    });
  });
  document.querySelectorAll('[data-quick-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quickFilter = btn.dataset.quickFilter || 'all';
      render();
    });
  });
  document.querySelectorAll('[data-quick-branch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quickBranch = btn.dataset.quickBranch || 'All';
      render();
    });
  });
  document.getElementById('quick-search-input')?.addEventListener('input', (e) => {
    state.quickSearch = e.target.value;
    render();
    const el = document.getElementById('quick-search-input');
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });
  document.querySelectorAll('[data-toggle-chapter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleChapter;
      if (!id) return;
      if (state.expandedChapters.has(id)) state.expandedChapters.delete(id);
      else state.expandedChapters.add(id);
      render();
    });
  });
  document.getElementById('btn-qt-expand-all')?.addEventListener('click', () => {
    const idx = buildSyllabusIndex(state.quickTests);
    for (const s of idx.subjects) {
      if (state.quickSubject !== 'All' && s.id !== state.quickSubject) continue;
      for (const ch of s.chapters) state.expandedChapters.add(ch.id);
    }
    render();
  });
  document.getElementById('btn-qt-collapse-all')?.addEventListener('click', () => {
    state.expandedChapters.clear();
    render();
  });
  document.querySelectorAll('[data-start-quick]').forEach((btn) => {
    btn.addEventListener('click', () => handleStartQuickTest(btn.dataset.startQuick || ''));
  });
  document.querySelectorAll('[data-start-topic]').forEach((btn) => {
    btn.addEventListener('click', () =>
      handleStartTopicQuickTest(btn.dataset.startTopic || '', btn.dataset.topicSlug || '')
    );
  });
  document.getElementById('btn-exit-quick')?.addEventListener('click', handleExitQuickTest);
  document.querySelectorAll('[data-saved-filter]').forEach((btn) => {
    btn.addEventListener('click', () => { state.savedMistakeFilter = btn.dataset.savedFilter; render(); });
  });
  document.querySelectorAll('[data-topic-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.topicSort = btn.dataset.topicSort || 'syllabus';
      render();
    });
  });

  // Local device student profiles (static GitHub Pages mode)
  document.getElementById('new-profile-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('new-profile-input');
    const name = input?.value || '';
    try {
      const res = createLocalProfile(name);
      state.activeProfile = res.profile;
      state.localProfiles = res.profiles;
      state.pastAttempts = res.savedAttempts;
      state.activeAttempt = null;
      state.selectedReportId = 'latest';
      state.reviewStatusFilter = 'all';
      state.reviewSubjectFilter = 'All';
      showToast(`Switched to new profile: ${res.profile.name}`);
      render();
    } catch (err) {
      showToast(err.message || 'Could not create profile.');
    }
  });
  document.querySelectorAll('[data-switch-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        const res = switchLocalProfile(btn.dataset.switchProfile);
        state.activeProfile = res.profile;
        state.localProfiles = res.profiles;
        state.pastAttempts = res.savedAttempts;
        const currentAttempt = state.pastAttempts.find(
          (a) => a.testType !== 'quick' && a.examVersion === state.exam?.examVersion && a.windowKey === state.time?.windowKey
        );
        state.activeAttempt = currentAttempt || null;
        state.selectedReportId = state.pastAttempts[0]?.id || 'latest';
        state.reviewStatusFilter = 'all';
        state.reviewSubjectFilter = 'All';
        showToast(`Switched to ${res.profile.name}`);
        render();
      } catch (err) {
        showToast(err.message || 'Could not switch profile.');
      }
    });
  });
  document.querySelectorAll('[data-delete-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.deleteProfile;
      const target = state.localProfiles.find((p) => p.id === id);
      if (!target) return;
      if (!window.confirm(`Remove profile "${target.name}" and its saved attempts on this device?`)) return;
      try {
        const res = deleteLocalProfile(id);
        state.activeProfile = res.profile;
        state.localProfiles = res.profiles;
        state.pastAttempts = res.savedAttempts;
        state.activeAttempt = null;
        state.selectedReportId = state.pastAttempts[0]?.id || 'latest';
        showToast(`Removed profile: ${target.name}`);
        render();
      } catch (err) {
        showToast(err.message || 'Could not remove profile.');
      }
    });
  });

  // Home filters
  document.querySelectorAll('[data-home-filter]').forEach((btn) => {
    btn.addEventListener('click', () => { state.homeFilter = btn.dataset.homeFilter; render(); });
  });

  // Attempts filters & search
  document.getElementById('attempt-search-input')?.addEventListener('input', (e) => {
    state.attemptSearch = e.target.value;
    render();
    const el = document.getElementById('attempt-search-input');
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });
  document.querySelectorAll('[data-att-filter]').forEach((btn) => {
    btn.addEventListener('click', () => { state.attemptStatusFilter = btn.dataset.attFilter; render(); });
  });

  // Open report
  document.querySelectorAll('[data-open-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedReportId = btn.dataset.openReport;
      state.reviewStatusFilter = 'all';
      state.reviewSubjectFilter = 'All';
      state.activeTab = 'reports';
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });
  document.getElementById('btn-hero-report')?.addEventListener('click', () => {
    state.selectedReportId = state.activeAttempt?.id || 'active';
    state.activeTab = 'reports';
    render();
  });
  document.getElementById('report-attempt-select')?.addEventListener('change', (e) => {
    state.selectedReportId = e.target.value;
    state.reviewStatusFilter = 'all';
    state.reviewSubjectFilter = 'All';
    render();
  });
  document.getElementById('btn-print-report')?.addEventListener('click', () => window.print());

  // Review filters
  document.querySelectorAll('[data-rev-status]').forEach((btn) => {
    btn.addEventListener('click', () => { state.reviewStatusFilter = btn.dataset.revStatus; render(); });
  });
  document.querySelectorAll('[data-rev-sub]').forEach((btn) => {
    btn.addEventListener('click', () => { state.reviewSubjectFilter = btn.dataset.revSub; render(); });
  });

  // Auth
  document.getElementById('btn-login-google')?.addEventListener('click', handleSignIn);
  document.getElementById('btn-dismiss-auth')?.addEventListener('click', () => { state.authAlert = null; render(); });
  document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
    state.unsubAttempts?.();
    state.unsubAttempts = null;
    teardownProctoring();
    if (fbMod) await fbMod.signOutUser();
    state.isAdmin = false;
    state.activeAttempt = null;
    state.activeModal = null;
    showToast('Signed out.');
    await fetchExamPortalData();
  });

  // Admin modal (strictly owner-only)
  const openAdmin = () => {
    if (!state.user || !state.isAdmin) return;
    state.adminStatusMsg = null;
    state.activeModal = 'admin';
    render();
  };
  document.getElementById('btn-sidebar-admin')?.addEventListener('click', openAdmin);
  document.getElementById('btn-header-admin')?.addEventListener('click', openAdmin);
  document.getElementById('btn-sample-admin')?.addEventListener('click', openAdmin);
  document.getElementById('btn-account-admin')?.addEventListener('click', openAdmin);

  // Notifications
  document.getElementById('btn-open-notifs')?.addEventListener('click', () => { state.activeModal = 'notifications'; render(); });

  // Pre-flight camera check
  document.getElementById('btn-start-proctored')?.addEventListener('click', handleOpenPreflight);
  document.getElementById('btn-card-start')?.addEventListener('click', handleOpenPreflight);
  document.getElementById('btn-enable-camera')?.addEventListener('click', handleEnableCameraPreflight);
  document.getElementById('chk-proctor-agree')?.addEventListener('change', (e) => {
    state.preflightAgreed = e.target.checked;
    const btn = document.getElementById('btn-launch-exam');
    if (btn) btn.disabled = !state.cameraVerified || !state.preflightAgreed || state.preflightBusy;
  });
  document.getElementById('btn-launch-exam')?.addEventListener('click', handleLaunchProctoredExam);
  document.getElementById('btn-close-preflight')?.addEventListener('click', cancelPreflightModal);
  document.getElementById('btn-cancel-preflight')?.addEventListener('click', cancelPreflightModal);

  // Active exam controls
  document.querySelectorAll('[data-select-opt]').forEach((btn) => {
    btn.addEventListener('click', () => selectOption(btn.dataset.qid, Number(btn.dataset.selectOpt)));
  });
  document.querySelectorAll('[data-jump-index]').forEach((btn) => {
    btn.addEventListener('click', () => jumpToQuestion(Number(btn.dataset.jumpIndex)));
  });
  document.querySelectorAll('[data-subject-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sub = btn.dataset.subjectTab;
      state.subjectFilter = sub;
      const qs = getActiveSessionQuestions();
      const first = sub === 'All' ? 0 : qs.findIndex((q) => q.subject === sub);
      if (first >= 0) state.activeIndex = first;
      render();
    });
  });
  document.getElementById('btn-prev-q')?.addEventListener('click', () => jumpToQuestion(state.activeIndex - 1));
  document.getElementById('btn-next-q')?.addEventListener('click', () => jumpToQuestion(state.activeIndex + 1));
  document.getElementById('btn-clear-q')?.addEventListener('click', () => {
    const q = getActiveSessionQuestions()[state.activeIndex];
    if (q) { delete state.responses[q.id]; render(); }
  });
  document.getElementById('btn-mark-q')?.addEventListener('click', () => {
    const q = getActiveSessionQuestions()[state.activeIndex];
    if (!q) return;
    if (state.markedForReview.has(q.id)) state.markedForReview.delete(q.id);
    else state.markedForReview.add(q.id);
    render();
  });
  document.getElementById('btn-open-palette')?.addEventListener('click', () => { state.activeModal = 'palette'; render(); });

  const openConfirm = () => { state.activeModal = 'submit-confirm'; render(); };
  document.getElementById('btn-sidebar-submit')?.addEventListener('click', openConfirm);
  document.getElementById('btn-drawer-submit')?.addEventListener('click', openConfirm);
  document.getElementById('btn-finish-submit')?.addEventListener('click', openConfirm);
  document.getElementById('btn-confirm-submit')?.addEventListener('click', () => submitCurrentAttempt({ submissionType: 'manual', autoSubmitted: false }));
  document.getElementById('btn-retry-violation-submit')?.addEventListener('click', () => {
    submitCurrentAttempt({ submissionType: 'violation', autoSubmitted: true, violationReason: state.violationLock?.reason || 'Proctoring violation' });
  });

  // Modal close
  document.getElementById('btn-close-modal')?.addEventListener('click', () => { state.activeModal = null; render(); });
  document.getElementById('btn-close-modal-cancel')?.addEventListener('click', () => { state.activeModal = null; render(); });
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') {
      if (state.activeModal === 'preflight') cancelPreflightModal();
      else { state.activeModal = null; render(); }
    }
  });

  // Diagram zoom lightbox & graceful broken-image fallback
  document.querySelectorAll('[data-zoom-img]').forEach((el) => {
    const openZoom = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const src = el.dataset.zoomImg || '';
      if (!src) return;
      state.zoomImage = { src, alt: el.dataset.zoomAlt || 'Diagram Preview' };
      state.activeModal = 'image-zoom';
      render();
    };
    el.addEventListener('click', openZoom);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') openZoom(e);
    });
  });
  const closeLightbox = () => {
    state.zoomImage = null;
    if (state.activeModal === 'image-zoom') state.activeModal = null;
    render();
  };
  document.getElementById('btn-close-lightbox')?.addEventListener('click', closeLightbox);
  document.getElementById('lightbox-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'lightbox-backdrop') closeLightbox();
  });
  document.querySelectorAll('.q-image-figure img, .opt-image').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        const src = img.dataset.imgSrc || img.getAttribute('src') || '';
        const err = document.createElement('div');
        err.className = 'q-image-error';
        err.textContent = `Diagram unavailable (${src.length > 48 ? `${src.slice(0, 45)}...` : src})`;
        const wrap = img.closest('.q-image-zoom-btn') || img.parentElement;
        wrap?.replaceWith(err);
      },
      { once: true }
    );
  });

  // Admin file upload
  document.getElementById('admin-file-input')?.addEventListener('change', (e) => handleAdminFile(e.target.files?.[0]));
  const dropzone = document.getElementById('admin-dropzone');
  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); handleAdminFile(e.dataTransfer?.files?.[0]); });
  }
  document.getElementById('btn-publish-paper')?.addEventListener('click', publishAdminPaper);
  document.getElementById('btn-reset-sample')?.addEventListener('click', async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/reset-sample', { method: 'POST', headers });
      if (!res.ok) throw new Error('Could not restore sample paper.');
      state.activeAttempt = null;
      state.adminStatusMsg = { type: 'success', text: 'Sample paper restored.' };
      await fetchExamPortalData();
    } catch (err) {
      state.adminStatusMsg = { type: 'error', text: err.message };
      render();
    }
  });
  document.getElementById('btn-download-template')?.addEventListener('click', async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/template', { headers });
      if (!res.ok) throw new Error('Owner sign-in required.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'questions-template.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message);
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.activeModal === 'image-zoom') {
    state.zoomImage = null;
    state.activeModal = null;
    render();
  }
});

// Boot
(async () => {
  if (STATIC_MODE) {
    state.authReady = true;
    await fetchExamPortalData();
    startClockTicker();
    return;
  }
  const fb = await loadFirebaseModule();
  if (!fb.normalizeLocalhostRedirect()) {
    if (fb.isEmbeddedPreview()) {
      // External browser fallback link automatically shown if popup blocked
    }
    fb.subscribeAuth((user) => {
      state.user = user;
      state.authReady = true;
      state.unsubAttempts?.();
      state.unsubAttempts = null;
      state.pastAttempts = [];
      if (user) {
        state.unsubAttempts = fb.subscribeUserAttempts(
          user.uid,
          (items) => {
            state.pastAttempts = items;
            render();
          },
          () => {}
        );
      }
      fetchExamPortalData();
    });
    startClockTicker();
  }
})();

import './styles.css';
import {
  formatIstDateTime,
  normalizeQuestionsPayload,
} from '../lib/exam-utils.js';
import {
  buildTemplateQuestionsJson,
  clearStaticCustomPaper,
  getStaticExamResponse,
  getStaticTimePayload,
  saveStaticCustomPaper,
  submitStaticAttempt,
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

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

const state = {
  loading: true,
  error: null,
  exam: null,
  time: null,
  // Monotonic clock anchoring so modifying device clock cannot bypass lock or extend timer
  anchorServerMs: 0,
  anchorPerfMs: 0,
  lastSyncedPhase: null,

  user: null,
  authReady: false,
  authAlert: null, // { message, showExternalLink }
  isAdmin: false,
  pastAttempts: [],
  unsubAttempts: null,

  // Active exam state (in-memory only during live test)
  activeIndex: 0,
  subjectFilter: 'All',
  responses: {}, // { [questionId]: optionIndex }
  markedForReview: new Set(),
  submitting: false,
  autoSubmitTriggered: false,

  // Review state
  activeAttempt: null, // Locked attempt or post-5PM preview
  reviewPersisted: false,
  reviewStatusFilter: 'all',
  reviewSubjectFilter: 'All',

  // UI overlays & views
  activeModal: null, // 'palette' | 'submit-confirm' | 'admin' | 'history' | null
  toast: null,
  toastTimer: null,

  // Admin upload draft
  adminDraft: null, // { fileName, rawPayload, normalized, error, title, description, scheduledDate, showSampleAnswer }
  adminUploading: false,
  adminStatusMsg: null, // { type: 'success'|'error', text }
};

const appEl = document.getElementById('app');

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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
  }, 3200);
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
    totalSeconds: safe,
  };
}

function formatShortClock(ms) {
  const { hours, minutes, seconds, days } = formatDurationParts(ms);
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
    } else {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/exam', { headers, cache: 'no-store' });
      data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load exam portal.');
    }

    state.exam = data;
    state.isAdmin = STATIC_MODE ? false : Boolean(data.isAdmin);
    if (!state.isAdmin && state.activeModal === 'admin') {
      state.activeModal = null;
    }
    setTimeAnchor(data.time);
    state.lastSyncedPhase = data.time.phase;
    state.error = null;

    if (data.existingAttempt && !state.activeAttempt) {
      state.activeAttempt = data.existingAttempt;
      state.reviewPersisted = true;
    }

    // Reset active index if out of bounds after an admin swap
    if (data.questions?.length && state.activeIndex >= data.questions.length) {
      state.activeIndex = 0;
    }

    // If exam just ended and we don't have a locked attempt yet, fetch post-5PM grading automatically
    if (data.time.phase === 'ended' && !state.activeAttempt && !state.autoSubmitTriggered) {
      await triggerAutoSubmitAtWindowClose();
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
        showToast('Exam window is now open!');
        await fetchExamPortalData();
      } else if (nextTime.phase === 'ended' && prevPhase === 'active') {
        await triggerAutoSubmitAtWindowClose();
      }
    }
  } catch {
    // Keep using anchored monotonic clock until next sync succeeds
  }
}

let autoSubmitRetryAfterMs = 0;

async function triggerAutoSubmitAtWindowClose() {
  if (state.autoSubmitTriggered || state.submitting) return;
  if (Date.now() < autoSubmitRetryAfterMs) return;
  state.autoSubmitTriggered = true;
  state.submitting = true;
  state.activeModal = null;
  render();

  try {
    if (STATIC_MODE) {
      const data = await submitStaticAttempt(state.responses, true);
      state.activeAttempt = data.attempt;
      state.pastAttempts = data.savedAttempts || state.pastAttempts;
      state.reviewPersisted = true;
      state.error = null;
      if (data.time) {
        setTimeAnchor(data.time);
        state.lastSyncedPhase = data.time.phase;
      }
      showToast('Time is up (5:00 PM IST). Exam locked and graded.');
    } else if (state.user && state.exam?.persistenceAvailable) {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/attempts/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ responses: state.responses, autoSubmitted: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto-submission failed.');
      state.activeAttempt = data.attempt;
      state.reviewPersisted = true;
      state.error = null;
      if (data.time) {
        setTimeAnchor(data.time);
        state.lastSyncedPhase = data.time.phase;
      }
      showToast('Time is up! Your attempt was auto-submitted and locked.');
    } else {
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
        // Server clock is marginally behind client monotonic clock; retry shortly without flashing error banner
        setTimeAnchor(data.time);
        state.autoSubmitTriggered = false;
        autoSubmitRetryAfterMs = Date.now() + 900;
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Failed to compute post-exam review.');
      state.activeAttempt = data.attempt;
      state.reviewPersisted = false;
      state.error = null;
      if (data.time) {
        setTimeAnchor(data.time);
        state.lastSyncedPhase = data.time.phase;
      }
      showToast('Time is up (5:00 PM IST). Exam locked and graded.');
    }
  } catch (err) {
    state.autoSubmitTriggered = false;
    autoSubmitRetryAfterMs = Date.now() + 2000;
    state.error = err.message || 'Auto-submit encountered an error. Retrying...';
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
  if (result.redirected) return;
  if (result.error) {
    state.authAlert = {
      message: result.error,
      showExternalLink: result.showExternalLink,
    };
    render();
    return null;
  }
  return result.user;
}

async function handleManualSubmit(requireConfirm = false) {
  if (state.submitting) return;
  if (requireConfirm) {
    state.activeModal = 'submit-confirm';
    render();
    return;
  }

  state.activeModal = null;

  if (STATIC_MODE) {
    state.submitting = true;
    render();
    try {
      const data = await submitStaticAttempt(state.responses, getEffectivePhase() === 'ended');
      state.activeAttempt = data.attempt;
      state.pastAttempts = data.savedAttempts || state.pastAttempts;
      state.reviewPersisted = true;
      state.autoSubmitTriggered = true;
      if (data.time) setTimeAnchor(data.time);
      showToast(data.alreadySubmitted ? 'Loaded your previously locked attempt.' : 'Attempt submitted and locked!');
    } catch (err) {
      showToast(err.message || 'Submission failed.');
      state.error = err.message;
    } finally {
      state.submitting = false;
      render();
    }
    return;
  }

  // Ensure user is signed in before locking/persisting an attempt
  if (!STATIC_MODE && !state.user) {
    const user = await handleSignIn();
    if (!user) {
      render();
      return;
    }
  }

  if (!state.exam?.persistenceAvailable) {
    showToast('Cloud persistence is unavailable right now.');
    return;
  }

  state.submitting = true;
  render();

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/attempts/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        responses: state.responses,
        autoSubmitted: getEffectivePhase() === 'ended',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Unable to submit attempt.');
    state.activeAttempt = data.attempt;
    state.reviewPersisted = true;
    state.autoSubmitTriggered = true;
    if (data.time) setTimeAnchor(data.time);
    showToast(data.alreadySubmitted ? 'Loaded your previously locked attempt.' : 'Attempt submitted and locked!');
  } catch (err) {
    showToast(err.message || 'Submission failed.');
    state.error = err.message;
  } finally {
    state.submitting = false;
    render();
  }
}

async function handleSavePreviewAfterSignIn() {
  if (!state.user) {
    const user = await handleSignIn();
    if (!user) return;
  }
  await handleManualSubmit(false);
}

function getFilteredQuestions() {
  const qs = state.exam?.questions || [];
  if (state.subjectFilter === 'All') return qs;
  return qs.filter((q) => q.subject === state.subjectFilter);
}

function getCountsSummary() {
  const qs = state.exam?.questions || [];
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
  const unanswered = qs.length - answered - answeredMarked;
  return { total: qs.length, answered: answered + answeredMarked, marked, answeredMarked, unanswered };
}

function selectOption(questionId, optionIndex) {
  if (getEffectivePhase() !== 'active' || state.activeAttempt || state.submitting) return;
  if (state.responses[questionId] === optionIndex) {
    delete state.responses[questionId];
  } else {
    state.responses[questionId] = optionIndex;
  }
  render();
}

function clearCurrentResponse() {
  const q = state.exam?.questions?.[state.activeIndex];
  if (!q || getEffectivePhase() !== 'active' || state.activeAttempt) return;
  delete state.responses[q.id];
  render();
}

function toggleMarkForReview() {
  const q = state.exam?.questions?.[state.activeIndex];
  if (!q || getEffectivePhase() !== 'active' || state.activeAttempt) return;
  if (state.markedForReview.has(q.id)) {
    state.markedForReview.delete(q.id);
  } else {
    state.markedForReview.add(q.id);
  }
  render();
}

function jumpToQuestion(globalIndex) {
  const qs = state.exam?.questions || [];
  if (globalIndex < 0 || globalIndex >= qs.length) return;
  state.activeIndex = globalIndex;
  if (state.activeModal === 'palette') {
    state.activeModal = null;
  }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function navigateStep(delta) {
  const qs = state.exam?.questions || [];
  const next = state.activeIndex + delta;
  if (next >= 0 && next < qs.length) {
    jumpToQuestion(next);
  }
}

let lastBoundarySyncMs = 0;

// --- Live 1-second monotonic ticker (updates countdowns in place for zero jitter) ---
function startClockTicker() {
  setInterval(() => {
    if (!state.time) return;
    const nowMs = nowAuthoritativeMs();
    const clockEl = document.getElementById('header-ist-clock');
    if (clockEl) {
      clockEl.textContent = formatIstDateTime(nowMs);
    }

    const phase = getEffectivePhase();

    // Crossing 1:45 PM IST: server phase was locked, monotonic clock is now >= windowStartMs
    if (state.lastSyncedPhase === 'locked' && nowMs >= state.time.windowStartMs) {
      if (Date.now() - lastBoundarySyncMs >= 1000) {
        lastBoundarySyncMs = Date.now();
        syncServerTimeOnly();
      }
      return;
    }

    // Crossing 5:00 PM IST: immediately lock and auto-submit with preserved in-memory responses
    if (nowMs >= state.time.windowEndMs && !state.activeAttempt && state.time.phase !== 'locked') {
      triggerAutoSubmitAtWindowClose();
      return;
    }

    if (phase === 'locked' && !state.activeAttempt) {
      const rem = state.time.windowStartMs - nowMs;
      const d = formatDurationParts(rem);
      const dEl = document.getElementById('cd-days');
      const hEl = document.getElementById('cd-hours');
      const mEl = document.getElementById('cd-minutes');
      const sEl = document.getElementById('cd-seconds');
      if (dEl) dEl.textContent = d.days;
      if (hEl) hEl.textContent = d.hours;
      if (mEl) mEl.textContent = d.minutes;
      if (sEl) sEl.textContent = d.seconds;
      return;
    }

    if (phase === 'active' && !state.activeAttempt) {
      const rem = state.time.windowEndMs - nowMs;
      const timerEl = document.getElementById('live-exam-timer');
      if (timerEl) {
        timerEl.textContent = formatShortClock(rem);
        timerEl.classList.toggle('warning', rem <= 15 * 60_000 && rem > 5 * 60_000);
        timerEl.classList.toggle('urgent', rem <= 5 * 60_000);
      }
      return;
    }

    if (phase === 'ended' && state.time.nextWindowStartMs) {
      const rem = state.time.nextWindowStartMs - nowMs;
      const nextEl = document.getElementById('next-sunday-countdown');
      if (nextEl) {
        const d = formatDurationParts(rem);
        nextEl.textContent = `${d.days}d ${d.hours}h ${d.minutes}m ${d.seconds}s`;
      }
    }
  }, 500);

  // Periodic authoritative network re-sync every 60s
  setInterval(() => {
    syncServerTimeOnly();
  }, 60_000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncServerTimeOnly();
    }
  });
}

// --- Rendering Helpers ---
function renderHeader() {
  const nowMs = nowAuthoritativeMs();
  const isOverride = Boolean(state.time?.overrideActive);
  const timeSourceLabel = isOverride ? 'Test clock active' : 'Network IST synced';
  const userInitial = state.user?.displayName
    ? state.user.displayName.charAt(0).toUpperCase()
    : state.user?.email
      ? state.user.email.charAt(0).toUpperCase()
      : 'U';

  return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">SN</div>
          <div class="brand-text">
            <div class="brand-title">Sunday NEET Portal</div>
            <div class="brand-sub">
              <span class="sync-dot ${isOverride ? 'override' : ''}" aria-hidden="true"></span>
              <span>${esc(timeSourceLabel)}</span>
            </div>
          </div>
        </div>

        <div class="topbar-actions">
          <div class="ist-clock-pill mono" id="header-ist-clock" aria-label="Current India Standard Time">
            ${esc(formatIstDateTime(nowMs))}
          </div>

          ${
            (STATIC_MODE || state.user) && state.pastAttempts.length > 0
              ? `<button class="btn btn-ghost btn-sm" id="btn-open-history" type="button">
                   History (${state.pastAttempts.length})
                 </button>`
              : ''
          }

          ${
            !STATIC_MODE && state.user && state.isAdmin
              ? `<button class="btn btn-secondary btn-sm" id="btn-open-admin" type="button">Admin</button>`
              : ''
          }

          ${
            STATIC_MODE
              ? ''
              : state.user
                ? `<button class="user-chip" id="btn-sign-out" type="button" title="Sign out (${esc(state.user.email || '')})">
                   <span class="user-avatar">
                     ${
                       state.user.photoURL
                         ? `<img src="${esc(state.user.photoURL)}" alt="" referrerpolicy="no-referrer" />`
                         : esc(userInitial)
                     }
                   </span>
                   <span class="user-name-text">${esc(state.user.displayName || state.user.email || 'Account')}</span>
                 </button>`
              : `<button class="btn btn-primary btn-sm" id="btn-sign-in" type="button">
                   Sign in
                 </button>`
          }
        </div>
      </div>
    </header>
  `;
}

function renderAuthAlert() {
  if (!state.authAlert) return '';
  return `
    <div class="notice-banner warning" role="alert">
      <div class="notice-body">
        <strong>Sign-in attention needed</strong>
        <span>${esc(state.authAlert.message)}</span>
      </div>
      ${
        state.authAlert.showExternalLink
          ? `<a class="btn btn-secondary btn-sm" href="${esc(fbMod ? fbMod.getStandaloneUrl() : window.location.href)}" target="_blank" rel="noopener noreferrer">
               Open in Browser to Sign In
             </a>`
          : ''
      }
      <button class="btn btn-ghost btn-sm" id="btn-dismiss-auth-alert" type="button">Dismiss</button>
    </div>
  `;
}

function renderSampleNotice() {
  if (!state.exam?.isSample) return '';
  const isOwner = Boolean(!STATIC_MODE && state.user && state.isAdmin);
  return `
    <div class="notice-banner info">
      <div class="notice-body">
        <strong>Sample NEET question paper loaded</strong>
        <span>${
          isOwner
            ? 'No custom <code>questions.json</code> has been published yet. Replace it anytime from the Admin upload panel.'
            : 'Placeholder practice paper currently loaded until the exam administrator publishes the Sunday test.'
        }</span>
      </div>
      ${
        isOwner
          ? `<button class="btn btn-secondary btn-sm" id="btn-sample-to-admin" type="button">Upload questions.json</button>`
          : ''
      }
    </div>
  `;
}

function renderLockedView() {
  const nowMs = nowAuthoritativeMs();
  const rem = state.time.windowStartMs - nowMs;
  const cd = formatDurationParts(rem);
  const subjects = state.exam.subjects || [];
  const counts = state.exam.subjectCounts || {};

  return `
    <div class="locked-layout">
      ${renderSampleNotice()}

      <section class="card hero-lock-card" aria-labelledby="locked-heading">
        <div class="status-eyebrow">Portal Locked Until Test Window</div>
        <h1 id="locked-heading">${esc(state.exam.title)}</h1>
        <p class="hero-subtitle">
          ${esc(state.exam.description || 'Questions, answer options, and explanations stay strictly locked until Sunday 1:45 PM IST.')}
        </p>

        <div class="schedule-strip">
          <span>${esc(state.time.scheduleLabel)}</span>
        </div>

        <div class="countdown-grid" role="timer" aria-live="off" aria-label="Countdown to exam start">
          <div class="countdown-tile">
            <span class="countdown-value" id="cd-days">${cd.days}</span>
            <span class="countdown-label">Days</span>
          </div>
          <div class="countdown-tile">
            <span class="countdown-value" id="cd-hours">${cd.hours}</span>
            <span class="countdown-label">Hours</span>
          </div>
          <div class="countdown-tile">
            <span class="countdown-value" id="cd-minutes">${cd.minutes}</span>
            <span class="countdown-label">Mins</span>
          </div>
          <div class="countdown-tile">
            <span class="countdown-value" id="cd-seconds">${cd.seconds}</span>
            <span class="countdown-label">Secs</span>
          </div>
        </div>

        <div class="time-integrity-note">
          <span class="sync-dot ${state.time.overrideActive ? 'override' : ''}" aria-hidden="true"></span>
          <span>
            ${
              state.time.overrideActive
                ? 'Verification override timestamp active (server-controlled).'
                : `Verified Asia/Kolkata network time (${esc(state.time.source)}) · Device clock ignored.`
            }
          </span>
        </div>

        ${
          state.pastAttempts.length > 0
            ? `<div class="locked-footer-actions">
                 <button class="btn btn-secondary btn-sm" id="btn-locked-view-history" type="button">
                   Review Past Sunday Attempts (${state.pastAttempts.length})
                 </button>
               </div>`
            : ''
        }
      </section>

      <section class="exam-meta-grid" aria-label="Exam summary">
        <div class="meta-box">
          <div class="meta-box-label">Questions</div>
          <div class="meta-box-value mono">${state.exam.questionCount}</div>
        </div>
        <div class="meta-box">
          <div class="meta-box-label">Max Score</div>
          <div class="meta-box-value mono">${state.exam.maxMarks}</div>
        </div>
        <div class="meta-box">
          <div class="meta-box-label">Duration</div>
          <div class="meta-box-value mono">3h 15m</div>
        </div>
        <div class="meta-box">
          <div class="meta-box-label">Marking</div>
          <div class="meta-box-value mono">+4 / -1 / 0</div>
        </div>
      </section>

      <section class="card">
        <h2 style="margin:0 0 6px;font-size:16px;font-weight:800;">Subject Coverage & Exam Rules</h2>
        <div class="subject-pills-row">
          ${subjects
            .map(
              (sub) =>
                `<div class="subject-pill">${esc(sub)} <span class="mono">${counts[sub] || 0} Q</span></div>`
            )
            .join('')}
        </div>
        <ul class="rules-list">
          <li>The exam unlocks automatically at <strong>1:45 PM IST</strong> and auto-locks/submits at exactly <strong>5:00 PM IST</strong>.</li>
          <li>Time is enforced strictly from authoritative network time (<code>Asia/Kolkata</code>); changing your device clock has no effect.</li>
          <li>NEET marking applies: <strong>+4</strong> for correct answers, <strong>−1</strong> for wrong answers, and <strong>0</strong> for skipped questions.</li>
          <li>Correct answers and explanations remain hidden during the live test and reveal only upon submission or at 5:00 PM IST.</li>
        </ul>
      </section>
    </div>
  `;
}

function renderPaletteContent(inDrawer = false) {
  const qs = state.exam?.questions || [];
  const counts = getCountsSummary();

  return `
    <div class="palette-summary">
      <div class="p-stat ans">
        <strong>${counts.answered}</strong>
        <span>Answered</span>
      </div>
      <div class="p-stat mrk">
        <strong>${counts.marked + counts.answeredMarked}</strong>
        <span>Marked</span>
      </div>
      <div class="p-stat">
        <strong>${counts.unanswered}</strong>
        <span>Left</span>
      </div>
    </div>

    <div class="palette-grid" aria-label="Question palette">
      ${qs
        .map((q, idx) => {
          const isAns = Object.prototype.hasOwnProperty.call(state.responses, q.id);
          const isMrk = state.markedForReview.has(q.id);
          const classes = ['palette-btn'];
          if (isAns && isMrk) classes.push('answered-marked');
          else if (isAns) classes.push('answered');
          else if (isMrk) classes.push('marked');
          if (idx === state.activeIndex) classes.push('current');

          const statusText = isAns && isMrk
            ? 'Answered and marked for review'
            : isAns
              ? 'Answered'
              : isMrk
                ? 'Marked for review'
                : 'Unanswered';
          return `<button
            type="button"
            class="${classes.join(' ')}"
            data-jump-index="${idx}"
            aria-label="Question ${q.number}, ${statusText}"
          >${q.number}</button>`;
        })
        .join('')}
    </div>

    <div class="palette-legend">
      <div class="legend-item"><span class="legend-swatch ans"></span> Answered</div>
      <div class="legend-item"><span class="legend-swatch"></span> Unanswered</div>
      <div class="legend-item"><span class="legend-swatch mrk"></span> Marked</div>
      <div class="legend-item"><span class="legend-swatch ans-mrk"></span> Ans + Marked</div>
    </div>

    <button
      type="button"
      class="btn btn-emerald"
      style="width:100%;"
      id="${inDrawer ? 'btn-drawer-submit' : 'btn-sidebar-submit'}"
      ${state.submitting ? 'disabled' : ''}
    >
      Submit Test (${counts.answered}/${counts.total})
    </button>
  `;
}

function renderActiveExamView() {
  const qs = state.exam?.questions || [];
  if (!qs.length) {
    return `
      <div class="card" style="max-width:560px;margin:24px auto;text-align:center;">
        <h1>No questions available</h1>
        <p>Upload a valid <code>questions.json</code> file from the Admin panel.</p>
      </div>
    `;
  }

  const nowMs = nowAuthoritativeMs();
  const rem = Math.max(0, state.time.windowEndMs - nowMs);
  const timerClasses = ['timer-badge'];
  if (rem <= 5 * 60_000) timerClasses.push('urgent');
  else if (rem <= 15 * 60_000) timerClasses.push('warning');

  const q = qs[state.activeIndex] || qs[0];
  const selectedIdx = Object.prototype.hasOwnProperty.call(state.responses, q.id)
    ? state.responses[q.id]
    : null;
  const isMarked = state.markedForReview.has(q.id);
  const counts = getCountsSummary();
  const subjects = ['All', ...(state.exam.subjects || [])];

  return `
    ${renderSampleNotice()}
    ${
      !STATIC_MODE && !state.user
        ? `<div class="notice-banner info">
             <div class="notice-body">
               <strong>Answers stay hidden until submission or 5:00 PM IST</strong>
               <span>Sign in with Google anytime (or when you tap Submit) to permanently lock and save your score.</span>
             </div>
             <button class="btn btn-secondary btn-sm" id="btn-exam-signin-nudge" type="button">Sign in</button>
           </div>`
        : ''
    }

    <div class="exam-toolbar" aria-label="Exam status bar">
      <div class="exam-timer-block">
        <div class="${timerClasses.join(' ')}" id="live-exam-timer" role="timer" aria-label="Time remaining until 5:00 PM IST">
          ${formatShortClock(rem)}
        </div>
        <div class="timer-caption">
          <div>Ends 5:00 PM IST</div>
          <div>Auto-submit enabled</div>
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <div class="marking-chip" aria-label="NEET Marking Scheme">
          <span class="m-pos">+4</span>
          <span class="m-neg">−1</span>
          <span class="m-zero">0</span>
        </div>
        <button class="btn btn-secondary btn-sm mobile-palette-trigger" id="btn-open-palette" type="button">
          Palette (${counts.answered}/${counts.total})
        </button>
      </div>
    </div>

    <nav class="subject-tabs" aria-label="Filter by subject">
      ${subjects
        .map(
          (sub) =>
            `<button
              type="button"
              class="tab-btn ${state.subjectFilter === sub ? 'active' : ''}"
              data-subject-tab="${esc(sub)}"
            >${esc(sub)}</button>`
        )
        .join('')}
    </nav>

    <div class="exam-grid">
      <article class="card question-card" aria-labelledby="active-question-stem">
        <div class="question-head">
          <div class="q-meta-left">
            <span class="q-num-badge">Q${q.number} / ${qs.length}</span>
            <span class="q-subject-badge">${esc(q.subject)}</span>
            ${
              selectedIdx !== null
                ? `<span class="q-state-pill answered">Answered</span>`
                : isMarked
                  ? `<span class="q-state-pill marked">Marked for Review</span>`
                  : `<span class="q-state-pill">Not Answered</span>`
            }
          </div>
          <span style="font-size:12px;color:var(--ink-muted);font-weight:600;">Single Choice</span>
        </div>

        <h1 class="question-stem" id="active-question-stem">${esc(q.question)}</h1>

        <div class="options-list" role="radiogroup" aria-label="Answer options">
          ${q.options
            .map(
              (opt, optIdx) => `
              <button
                type="button"
                class="option-item ${selectedIdx === optIdx ? 'selected' : ''}"
                data-select-option="${optIdx}"
                data-qid="${esc(q.id)}"
                role="radio"
                aria-checked="${selectedIdx === optIdx ? 'true' : 'false'}"
                ${state.submitting ? 'disabled' : ''}
              >
                <span class="option-key">${OPTION_KEYS[optIdx] || optIdx + 1}</span>
                <span class="option-text">${esc(opt)}</span>
              </button>
            `
            )
            .join('')}
        </div>

        <div class="question-actions">
          <div class="action-group">
            <button
              type="button"
              class="btn btn-secondary"
              id="btn-prev-q"
              ${state.activeIndex === 0 ? 'disabled' : ''}
            >
              Previous
            </button>
            <button
              type="button"
              class="btn ${isMarked ? 'btn-amber' : 'btn-secondary'}"
              id="btn-mark-q"
            >
              ${isMarked ? 'Marked' : 'Mark<span class="hide-xs"> for Review</span>'}
            </button>
            <button
              type="button"
              class="btn btn-ghost hide-xs"
              id="btn-clear-q"
              ${selectedIdx === null ? 'disabled' : ''}
            >
              Clear
            </button>
          </div>

          <div class="action-group">
            ${
              state.activeIndex < qs.length - 1
                ? `<button type="button" class="btn btn-primary" id="btn-next-q">Save &amp; Next</button>`
                : `<button type="button" class="btn btn-emerald" id="btn-finish-submit">Submit Test</button>`
            }
          </div>
        </div>
      </article>

      <aside class="card palette-card" aria-label="Desktop question palette">
        <div class="palette-header">
          <h2>Question Palette</h2>
          <span class="mono" style="font-size:12px;color:var(--ink-muted);">${counts.answered}/${counts.total}</span>
        </div>
        ${renderPaletteContent(false)}
      </aside>
    </div>
  `;
}

function renderReviewView() {
  const attempt = state.activeAttempt;
  if (!attempt) {
    return `
      <div class="card" style="max-width:560px;margin:24px auto;text-align:center;">
        <div class="boot-spinner" style="margin:0 auto 12px;"></div>
        <h1 style="font-size:20px;margin:0 0 6px;">Locking &amp; grading your attempt...</h1>
        <p style="margin:0;color:var(--ink-secondary);">Calculating your subject-wise NEET score (+4 / −1 / 0).</p>
      </div>
    `;
  }

  const subjects = ['All', ...(attempt.subjectBreakdown || []).map((s) => s.subject)];
  const filteredReview = (attempt.review || []).filter((item) => {
    const matchStatus = state.reviewStatusFilter === 'all' || item.status === state.reviewStatusFilter;
    const matchSubject = state.reviewSubjectFilter === 'All' || item.subject === state.reviewSubjectFilter;
    return matchStatus && matchSubject;
  });

  const phase = getEffectivePhase();
  const nextRem = state.time?.nextWindowStartMs ? formatDurationParts(state.time.nextWindowStartMs - nowAuthoritativeMs()) : null;

  return `
    <div class="review-layout">
      <div class="notice-banner ${attempt.autoSubmitted ? 'warning' : 'success'}">
        <div class="notice-body">
          <strong>${attempt.autoSubmitted ? 'Auto-Submitted & Locked (5:00 PM IST)' : 'Attempt Locked & Submitted'}</strong>
          <span>
            ${esc(attempt.examTitle)} · Window: ${esc(attempt.windowKey)} ·
            Submitted ${esc(formatIstDateTime(Date.parse(attempt.submittedAt)))}
          </span>
        </div>
        ${
          phase === 'ended' && nextRem
            ? `<div style="font-size:12.5px;font-weight:700;">
                 Next Sunday test in <span class="mono" id="next-sunday-countdown">${nextRem.days}d ${nextRem.hours}h ${nextRem.minutes}m ${nextRem.seconds}s</span>
               </div>`
            : ''
        }
      </div>

      ${
        !state.reviewPersisted && state.exam?.persistenceAvailable
          ? `<div class="notice-banner info">
               <div class="notice-body">
                 <strong>Result not yet saved to your account</strong>
                 <span>Sign in with Google to permanently save this locked attempt and review it anytime.</span>
               </div>
               <button class="btn btn-primary btn-sm" id="btn-save-preview-result" type="button">
                 Sign in &amp; Save Result
               </button>
             </div>`
          : ''
      }

      <section class="card score-hero-card" aria-label="Final NEET score summary">
        <div class="score-dial">
          <div class="score-dial-eyebrow">Final NEET Score</div>
          <div>
            <span class="score-big">${attempt.score}</span>
            <span class="score-max"> / ${attempt.maxScore}</span>
          </div>
          <div style="margin-top:6px;font-size:12.5px;font-weight:600;color:var(--ink-secondary);">
            Accuracy: <span class="mono">${attempt.accuracy}%</span>
          </div>
        </div>

        <div class="score-stats-grid">
          <div class="stat-tile correct">
            <div class="stat-tile-label">Correct (+4)</div>
            <div class="stat-tile-value">${attempt.correctCount}</div>
          </div>
          <div class="stat-tile wrong">
            <div class="stat-tile-label">Wrong (−1)</div>
            <div class="stat-tile-value">${attempt.wrongCount}</div>
          </div>
          <div class="stat-tile">
            <div class="stat-tile-label">Skipped (0)</div>
            <div class="stat-tile-value">${attempt.skippedCount}</div>
          </div>
          <div class="stat-tile">
            <div class="stat-tile-label">Attempted</div>
            <div class="stat-tile-value">${attempt.answeredCount}/${attempt.totalQuestions}</div>
          </div>
        </div>
      </section>

      <section class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:17px;font-weight:800;">Score Breakdown by Subject</h2>
          <button class="btn btn-secondary btn-sm" id="btn-print-review" type="button">Print / Save PDF</button>
        </div>
        <div class="table-scroll">
          <table class="breakdown-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th class="num">Total</th>
                <th class="num">Correct</th>
                <th class="num">Wrong</th>
                <th class="num">Skipped</th>
                <th class="num">Accuracy</th>
                <th class="num">Score</th>
              </tr>
            </thead>
            <tbody>
              ${(attempt.subjectBreakdown || [])
                .map(
                  (s) => `
                  <tr>
                    <td><strong>${esc(s.subject)}</strong></td>
                    <td class="num">${s.total}</td>
                    <td class="num" style="color:var(--emerald);font-weight:700;">${s.correct}</td>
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

      <section class="review-controls" aria-label="Filter reviewed questions">
        <div class="filter-pills">
          ${[
            ['all', `All (${attempt.totalQuestions})`],
            ['correct', `Correct (${attempt.correctCount})`],
            ['wrong', `Wrong (${attempt.wrongCount})`],
            ['skipped', `Skipped (${attempt.skippedCount})`],
          ]
            .map(
              ([key, label]) =>
                `<button type="button" class="tab-btn ${state.reviewStatusFilter === key ? 'active' : ''}" data-rev-status="${key}">${label}</button>`
            )
            .join('')}
        </div>

        <div class="filter-pills">
          ${subjects
            .map(
              (sub) =>
                `<button type="button" class="tab-btn ${state.reviewSubjectFilter === sub ? 'active' : ''}" data-rev-subject="${esc(sub)}">${esc(sub)}</button>`
            )
            .join('')}
        </div>
      </section>

      <div style="display:flex;flex-direction:column;gap:14px;">
        ${
          filteredReview.length === 0
            ? `<div class="card" style="text-align:center;color:var(--ink-secondary);">No questions match the selected filters.</div>`
            : filteredReview
                .map((item) => {
                  const badgeText = item.marks > 0 ? `+${item.marks}` : `${item.marks}`;
                  return `
                    <article class="card review-card">
                      <div class="question-head">
                        <div class="q-meta-left">
                          <span class="q-num-badge">Q${item.number}</span>
                          <span class="q-subject-badge">${esc(item.subject)}</span>
                        </div>
                        <span class="marks-badge ${item.status}">
                          ${item.status.toUpperCase()} (${badgeText})
                        </span>
                      </div>

                      <p class="question-stem" style="font-size:15.5px;">${esc(item.question)}</p>

                      <div class="options-list">
                        ${item.options
                          .map((opt, idx) => {
                            const isCorrect = idx === item.correctIndex;
                            const isPick = idx === item.selectedIndex;
                            const classes = ['option-item'];
                            if (isCorrect) classes.push('correct-review');
                            else if (isPick) classes.push('wrong-review');
                            return `
                              <div class="${classes.join(' ')}" style="cursor:default;">
                                <span class="option-key">${OPTION_KEYS[idx] || idx + 1}</span>
                                <span class="option-text">${esc(opt)}</span>
                                ${
                                  isCorrect
                                    ? `<span class="option-tag correct">${isPick ? 'Your Pick · Correct' : 'Correct Answer'}</span>`
                                    : isPick
                                      ? `<span class="option-tag pick">Your Pick</span>`
                                      : ''
                                }
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      <div class="explanation-box">
                        <strong>Explanation</strong>
                        ${esc(item.explanation)}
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

function renderPaletteDrawer() {
  if (state.activeModal !== 'palette') return '';
  return `
    <div class="overlay-backdrop sheet-mode" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Question Palette">
        <div class="modal-header">
          <h2>Question Palette</h2>
          <button class="btn btn-ghost btn-sm" id="btn-close-modal" type="button">Close</button>
        </div>
        ${renderPaletteContent(true)}
      </div>
    </div>
  `;
}

function renderSubmitConfirmModal() {
  if (state.activeModal !== 'submit-confirm') return '';
  const counts = getCountsSummary();
  return `
    <div class="overlay-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="submit-modal-title">
        <div class="modal-header">
          <h2 id="submit-modal-title">Submit &amp; Lock Attempt?</h2>
          <button class="btn btn-ghost btn-sm" id="btn-close-modal" type="button">Close</button>
        </div>
        <p style="margin:0 0 14px;color:var(--ink-secondary);font-size:14px;">
          Once submitted, your answers are permanently locked for this Sunday window and your subject-wise score and explanations will be revealed.
        </p>
        <div class="palette-summary">
          <div class="p-stat ans"><strong>${counts.answered}</strong><span>Answered</span></div>
          <div class="p-stat mrk"><strong>${counts.marked + counts.answeredMarked}</strong><span>Marked</span></div>
          <div class="p-stat"><strong>${counts.unanswered}</strong><span>Skipped</span></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="btn-close-modal-cancel" type="button">Keep Reviewing</button>
          <button class="btn btn-emerald" id="btn-confirm-submit" type="button">
            ${STATIC_MODE || state.user ? 'Confirm Submit' : 'Sign in & Submit'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderAdminModal() {
  if (state.activeModal !== 'admin') return '';
  const draft = state.adminDraft;

  let bodyHtml = '';
  if (!state.user) {
    bodyHtml = `
      <div style="text-align:center;padding:18px 8px;">
        <p style="color:var(--ink-secondary);margin:0 0 16px;">
          Sign in with your administrator Google account to upload or replace the Sunday <code>questions.json</code> paper.
        </p>
        <button class="btn btn-primary btn-lg" id="btn-admin-signin" type="button">Sign in with Google</button>

      </div>
    `;
  } else if (!STATIC_MODE && !state.isAdmin) {
    bodyHtml = `
      <div class="notice-banner warning" style="margin-bottom:0;">
        <div class="notice-body">
          <strong>Administrator access required</strong>
          <span>Signed in as ${esc(state.user.email || 'student')}. Only the portal owner can upload a new <code>questions.json</code> file.</span>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="admin-grid">
        ${
          state.adminStatusMsg
            ? `<div class="notice-banner ${state.adminStatusMsg.type === 'error' ? 'error' : 'success'}" style="margin:0;">
                 <div class="notice-body"><strong>${esc(state.adminStatusMsg.text)}</strong></div>
               </div>`
            : ''
        }

        <div class="attempt-row">
          <div class="attempt-row-info">
            <strong>Current Paper: ${esc(state.exam?.title || '')}</strong>
            <span>
              ${state.exam?.questionCount || 0} questions · ${state.exam?.maxMarks || 0} marks ·
              ${state.exam?.isSample ? 'Sample template' : 'Uploaded custom paper'}
            </span>
          </div>
          ${
            STATIC_MODE
              ? `<button class="btn btn-secondary btn-sm" id="btn-download-template" type="button">Download Template</button>`
              : `<button class="btn btn-secondary btn-sm" id="btn-download-template" type="button">Download Template</button>`
          }
        </div>

        <label class="dropzone" id="admin-dropzone" for="admin-file-input">
          <input type="file" id="admin-file-input" accept=".json,application/json" class="sr-only" />
          <strong style="color:var(--primary);">Click to choose or drag &amp; drop questions.json</strong>
          <span style="font-size:12.5px;color:var(--ink-muted);">
            Supports array or <code>{ title, questions: [...] }</code> up to 300 questions (1 MB max).
          </span>
        </label>

        ${
          draft?.error
            ? `<div class="notice-banner error" style="margin:0;">
                 <div class="notice-body">
                   <strong>Validation error in ${esc(draft.fileName)}</strong>
                   <span>${esc(draft.error)}</span>
                 </div>
               </div>`
            : ''
        }

        ${
          draft?.normalized
            ? `<div class="card" style="padding:16px;background:var(--bg-subtle);box-shadow:none;">
                 <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                   <strong>Ready to publish: ${esc(draft.fileName)}</strong>
                   <span class="q-state-pill answered">${draft.normalized.questionCount} Valid Questions</span>
                 </div>
                 <div class="subject-pills-row" style="margin:0 0 12px;">
                   ${draft.normalized.subjects
                     .map(
                       (s) =>
                         `<span class="subject-pill">${esc(s)} <span class="mono">${draft.normalized.subjectCounts[s]} Q</span></span>`
                     )
                     .join('')}
                 </div>

                 <div class="form-grid two-col">
                   <div class="field">
                     <label for="admin-paper-title">Test Title</label>
                     <input id="admin-paper-title" type="text" maxlength="160" value="${esc(draft.title)}" />
                   </div>
                   <div class="field">
                     <label for="admin-paper-date">Specific Sunday Date (optional)</label>
                     <input id="admin-paper-date" type="date" value="${esc(draft.scheduledDate)}" />
                     <div class="field-hint">Leave blank for recurring every Sunday 1:45–5:00 PM IST.</div>
                   </div>
                 </div>
                 <div class="field" style="margin-top:10px;">
                   <label for="admin-paper-desc">Description / Syllabus</label>
                   <textarea id="admin-paper-desc" maxlength="600">${esc(draft.description)}</textarea>
                 </div>
               </div>`
            : ''
        }

        ${
          STATIC_MODE
            ? `<div class="notice-banner info" style="margin:0;">
                 <div class="notice-body">
                   <span><strong>GitHub Pages note:</strong> Publishing here applies immediately in this browser. To update the exam for everyone, replace <code>public/questions.json</code> in your repository and push to <code>main</code>.</span>
                 </div>
               </div>`
            : ''
        }

        <div class="modal-footer" style="margin-top:4px;">
          ${
            (STATIC_MODE ? state.exam?.isLocalOverride : !state.exam?.isSample)
              ? `<button class="btn btn-ghost btn-sm" id="btn-reset-sample" type="button" ${state.adminUploading ? 'disabled' : ''}>
                   ${STATIC_MODE ? 'Restore Repo Paper' : 'Restore Sample Paper'}
                 </button>`
              : ''
          }
          ${
            STATIC_MODE && draft?.rawPayload
              ? `<button class="btn btn-secondary btn-sm" id="btn-download-draft" type="button">Download for GitHub</button>`
              : ''
          }
          <button class="btn btn-secondary" id="btn-close-modal-cancel" type="button">Close</button>
          <button
            class="btn btn-primary"
            id="btn-publish-paper"
            type="button"
            ${!draft?.normalized || state.adminUploading ? 'disabled' : ''}
          >
            ${state.adminUploading ? 'Publishing...' : 'Publish Paper'}
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="overlay-backdrop" id="modal-backdrop">
      <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="admin-modal-title">
        <div class="modal-header">
          <h2 id="admin-modal-title">Admin · Swap Question Paper</h2>
          <button class="btn btn-ghost btn-sm" id="btn-close-modal" type="button">Close</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;
}

function renderHistoryModal() {
  if (state.activeModal !== 'history') return '';
  return `
    <div class="overlay-backdrop" id="modal-backdrop">
      <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="history-modal-title">
        <div class="modal-header">
          <h2 id="history-modal-title">Your Past Sunday Attempts</h2>
          <button class="btn btn-ghost btn-sm" id="btn-close-modal" type="button">Close</button>
        </div>
        ${
          state.pastAttempts.length === 0
            ? `<p style="color:var(--ink-secondary);margin:0;">No saved attempts yet.</p>`
            : state.pastAttempts
                .map(
                  (a, idx) => `
                  <div class="attempt-row">
                    <div class="attempt-row-info">
                      <strong>${esc(a.examTitle)}</strong>
                      <span>
                        Window ${esc(a.windowKey)} · Score <span class="mono">${a.score}/${a.maxScore}</span> (${a.accuracy}% accuracy)
                      </span>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-open-attempt="${idx}" type="button">
                      View Review
                    </button>
                  </div>
                `
                )
                .join('')
        }
        <div class="modal-footer">
          <button class="btn btn-secondary" id="btn-close-modal-cancel" type="button">Close</button>
        </div>
      </div>
    </div>
  `;
}

function render() {
  if (state.loading) {
    appEl.innerHTML = `
      <div class="boot-screen" role="status" aria-live="polite">
        <div class="boot-spinner" aria-hidden="true"></div>
        <p>Syncing authoritative IST exam time...</p>
      </div>
    `;
    return;
  }

  const phase = getEffectivePhase();
  let mainHtml = '';

  if (state.error && !state.exam) {
    mainHtml = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;">
        <h1 style="margin:0 0 8px;font-size:22px;">Unable to load exam portal</h1>
        <p style="color:var(--ink-secondary);margin:0 0 18px;">${esc(state.error)}</p>
        <button class="btn btn-primary" id="btn-retry-load" type="button">Retry</button>
      </div>
    `;
  } else if (state.activeAttempt && (phase !== 'locked' || state.activeAttempt.locked)) {
    mainHtml = renderReviewView();
  } else if (phase === 'locked') {
    mainHtml = renderLockedView();
  } else if (phase === 'active') {
    mainHtml = renderActiveExamView();
  } else {
    mainHtml = renderReviewView();
  }

  appEl.innerHTML = `
    <div class="app-shell">
      ${renderHeader()}
      <main class="main-container">
        ${renderAuthAlert()}
        ${
          state.error && state.exam
            ? `<div class="notice-banner error" role="alert"><div class="notice-body"><span>${esc(state.error)}</span></div></div>`
            : ''
        }
        ${mainHtml}
      </main>
    </div>
    ${renderPaletteDrawer()}
    ${renderSubmitConfirmModal()}
    ${renderAdminModal()}
    ${renderHistoryModal()}
  `;

  bindEvents();
  renderToastOnly();
}

function handleAdminFile(file) {
  if (!file) return;
  state.adminStatusMsg = null;
  if (file.size > 1_000_000) {
    state.adminDraft = {
      fileName: file.name,
      error: 'File exceeds the 1 MB maximum size limit.',
      normalized: null,
    };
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
      state.adminDraft = {
        fileName: file.name,
        rawPayload: null,
        normalized: null,
        error: err.message || 'Invalid JSON format.',
      };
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
    const titleInput = document.getElementById('admin-paper-title');
    const dateInput = document.getElementById('admin-paper-date');
    const descInput = document.getElementById('admin-paper-desc');
    if (STATIC_MODE) {
      const normalized = saveStaticCustomPaper(state.adminDraft.rawPayload, {
        title: titleInput?.value ?? state.adminDraft.title,
        description: descInput?.value ?? state.adminDraft.description,
        scheduledDate: dateInput?.value ?? state.adminDraft.scheduledDate,
      });
      state.adminDraft = null;
      state.adminStatusMsg = {
        type: 'success',
        text: `Applied "${normalized.title}" (${normalized.questionCount} questions) in this browser.`,
      };
    } else {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          payload: state.adminDraft.rawPayload,
          title: titleInput?.value ?? state.adminDraft.title,
          description: descInput?.value ?? state.adminDraft.description,
          scheduledDate: dateInput?.value ?? state.adminDraft.scheduledDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Publish failed.');

      state.adminDraft = null;
      state.adminStatusMsg = {
        type: 'success',
        text: `Published "${data.summary.title}" (${data.summary.questionCount} questions).`,
      };
    }
    state.responses = {};
    state.markedForReview.clear();
    state.activeIndex = 0;
    state.activeAttempt = null;
    state.autoSubmitTriggered = false;
    await fetchExamPortalData();
    showToast('New question paper published!');
  } catch (err) {
    state.adminStatusMsg = { type: 'error', text: err.message || 'Upload failed.' };
  } finally {
    state.adminUploading = false;
    render();
  }
}

async function resetSamplePaper() {
  state.adminUploading = true;
  render();
  try {
    if (STATIC_MODE) {
      clearStaticCustomPaper();
      state.adminStatusMsg = { type: 'success', text: 'Restored repo public/questions.json paper.' };
    } else {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/reset-sample', { method: 'POST', headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not restore sample paper.');
      state.adminStatusMsg = { type: 'success', text: 'Sample NEET question paper restored.' };
    }
    state.activeAttempt = null;
    state.responses = {};
    state.markedForReview.clear();
    state.autoSubmitTriggered = false;
    await fetchExamPortalData();
  } catch (err) {
    state.adminStatusMsg = { type: 'error', text: err.message };
  } finally {
    state.adminUploading = false;
    render();
  }
}

function bindEvents() {
  document.getElementById('btn-retry-load')?.addEventListener('click', () => {
    state.loading = true;
    render();
    fetchExamPortalData();
  });

  document.getElementById('btn-sign-in')?.addEventListener('click', handleSignIn);
  document.getElementById('btn-exam-signin-nudge')?.addEventListener('click', handleSignIn);
  document.getElementById('btn-admin-signin')?.addEventListener('click', handleSignIn);
  document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
    state.unsubAttempts?.();
    state.unsubAttempts = null;
    if (fbMod) await fbMod.signOutUser();
    state.isAdmin = false;
    if (state.activeModal === 'admin') {
      state.activeModal = null;
    }
    if (state.reviewPersisted) {
      state.activeAttempt = null;
      state.reviewPersisted = false;
    }
    showToast('Signed out.');
    await fetchExamPortalData();
  });
  document.getElementById('btn-dismiss-auth-alert')?.addEventListener('click', () => {
    state.authAlert = null;
    render();
  });

  const openAdmin = () => {
    if (STATIC_MODE || !state.user || !state.isAdmin) return;
    state.adminStatusMsg = null;
    state.activeModal = 'admin';
    render();
  };
  document.getElementById('btn-open-admin')?.addEventListener('click', openAdmin);
  document.getElementById('btn-sample-to-admin')?.addEventListener('click', openAdmin);

  const openHistory = () => {
    state.activeModal = 'history';
    render();
  };
  document.getElementById('btn-open-history')?.addEventListener('click', openHistory);
  document.getElementById('btn-locked-view-history')?.addEventListener('click', openHistory);

  document.getElementById('btn-open-palette')?.addEventListener('click', () => {
    state.activeModal = 'palette';
    render();
  });

  document.getElementById('btn-close-modal')?.addEventListener('click', () => {
    state.activeModal = null;
    render();
  });
  document.getElementById('btn-close-modal-cancel')?.addEventListener('click', () => {
    state.activeModal = null;
    render();
  });
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') {
      state.activeModal = null;
      render();
    }
  });

  // Active exam controls
  document.querySelectorAll('[data-select-option]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectOption(btn.dataset.qid, Number(btn.dataset.selectOption));
    });
  });

  document.querySelectorAll('[data-jump-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      jumpToQuestion(Number(btn.dataset.jumpIndex));
    });
  });

  document.querySelectorAll('[data-subject-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sub = btn.dataset.subjectTab;
      state.subjectFilter = sub;
      const filtered = getFilteredQuestions();
      if (filtered.length > 0) {
        const globalIdx = (state.exam.questions || []).findIndex((q) => q.id === filtered[0].id);
        if (globalIdx >= 0) state.activeIndex = globalIdx;
      }
      render();
    });
  });

  document.getElementById('btn-prev-q')?.addEventListener('click', () => navigateStep(-1));
  document.getElementById('btn-next-q')?.addEventListener('click', () => navigateStep(1));
  document.getElementById('btn-clear-q')?.addEventListener('click', clearCurrentResponse);
  document.getElementById('btn-mark-q')?.addEventListener('click', toggleMarkForReview);

  document.getElementById('btn-sidebar-submit')?.addEventListener('click', () => handleManualSubmit(true));
  document.getElementById('btn-drawer-submit')?.addEventListener('click', () => handleManualSubmit(true));
  document.getElementById('btn-finish-submit')?.addEventListener('click', () => handleManualSubmit(true));
  document.getElementById('btn-confirm-submit')?.addEventListener('click', () => handleManualSubmit(false));
  document.getElementById('btn-save-preview-result')?.addEventListener('click', handleSavePreviewAfterSignIn);

  // Review filters
  document.querySelectorAll('[data-rev-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewStatusFilter = btn.dataset.revStatus;
      render();
    });
  });
  document.querySelectorAll('[data-rev-subject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewSubjectFilter = btn.dataset.revSubject;
      render();
    });
  });
  document.getElementById('btn-print-review')?.addEventListener('click', () => window.print());

  // History open attempt
  document.querySelectorAll('[data-open-attempt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.openAttempt);
      if (state.pastAttempts[idx]) {
        state.activeAttempt = state.pastAttempts[idx];
        state.reviewPersisted = true;
        state.reviewStatusFilter = 'all';
        state.reviewSubjectFilter = 'All';
        state.activeModal = null;
        render();
      }
    });
  });

  // Admin file upload
  const fileInput = document.getElementById('admin-file-input');
  fileInput?.addEventListener('change', (e) => {
    handleAdminFile(e.target.files?.[0]);
  });
  const dropzone = document.getElementById('admin-dropzone');
  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      handleAdminFile(e.dataTransfer?.files?.[0]);
    });
  }
  document.getElementById('btn-publish-paper')?.addEventListener('click', publishAdminPaper);
  document.getElementById('btn-reset-sample')?.addEventListener('click', resetSamplePaper);
  document.getElementById('btn-download-template')?.addEventListener('click', async () => {
    if (STATIC_MODE) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/template', { headers });
      if (!res.ok) throw new Error('Administrator sign-in required.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'questions-template.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message || 'Unable to download template.');
    }
  });
  document.getElementById('btn-download-draft')?.addEventListener('click', () => {
    if (!state.adminDraft?.rawPayload) return;
    const blob = new Blob([JSON.stringify(state.adminDraft.rawPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'questions.json';
    a.click();
    URL.revokeObjectURL(url);
  });
}

// Keyboard shortcuts during live exam
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.activeModal) {
    state.activeModal = null;
    render();
    return;
  }
  if (state.activeModal || getEffectivePhase() !== 'active' || state.activeAttempt) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

  if (e.key === 'ArrowRight') navigateStep(1);
  else if (e.key === 'ArrowLeft') navigateStep(-1);
  else if (e.key.toLowerCase() === 'm') toggleMarkForReview();
  else {
    const numMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
    const idx = numMap[e.key.toLowerCase()];
    const q = state.exam?.questions?.[state.activeIndex];
    if (idx !== undefined && q && idx < q.options.length) {
      selectOption(q.id, idx);
    }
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
      // Ready immediately; fallback link shown automatically if popup sign-in is blocked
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
          () => {
            // Handled via structured FirestoreErrorInfo logging
          }
        );
      }
      fetchExamPortalData();
    });

    startClockTicker();
  }
})();

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  computeExamWindow,
  formatIstDateTime,
  gradeAttempt,
  normalizeQuestionsPayload,
  stripAnswersForLiveExam,
} from './lib/exam-utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'gouravchakraborty410@gmail.com').trim().toLowerCase();
const ACTIVE_EXAM_DOC = 'active';
const SAMPLE_QUESTIONS_PATH = path.join(__dirname, 'sample-questions.json');
const FIREBASE_CONFIG_PATH = path.join(__dirname, 'firebase-applet-config.json');
const DIST_DIR = path.join(__dirname, 'dist');

const firebaseConfig = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8'));
const sampleRaw = JSON.parse(fs.readFileSync(SAMPLE_QUESTIONS_PATH, 'utf8'));
const normalizedSample = normalizeQuestionsPayload(sampleRaw);

function buildSampleExamDoc() {
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(normalizedSample.questions))
    .digest('hex')
    .slice(0, 12);
  return {
    ...normalizedSample,
    examVersion: `sample-${hash}`,
    isSample: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
    updatedBy: 'default-template',
    updatedByUid: 'system',
  };
}

const DEFAULT_SAMPLE_DOC = buildSampleExamDoc();

// --- Firebase Admin SDK setup ---
const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: applicationDefault(),
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

let firestoreAvailable = true;
let lastFirestoreError = '';

function isAuthUnavailableError(err) {
  const msg = String(err?.message || err || '');
  return (
    msg.includes('Could not load the default credentials') ||
    msg.includes('Unable to detect a Project Id') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('invalid_grant')
  );
}

// --- Authoritative Network Time Engine ---
const overrideIsoRaw = (process.env.TEST_TIME_OVERRIDE_ISO || '').trim();
const overrideEpochMs = overrideIsoRaw ? Date.parse(overrideIsoRaw) : Number.NaN;
const overrideStartHr = process.hrtime.bigint();
const hasTimeOverride = Number.isFinite(overrideEpochMs);

if (overrideIsoRaw && !hasTimeOverride) {
  console.warn(`Ignoring invalid TEST_TIME_OVERRIDE_ISO="${overrideIsoRaw}"`);
}

let timeState = {
  anchorEpochMs: Date.now(),
  anchorHrNs: process.hrtime.bigint(),
  syncedAtMs: 0,
  source: 'server-ntp',
};
let syncInFlight = null;

async function fetchWithTimeout(url, options = {}, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

async function queryCloudflareTrace() {
  const res = await fetchWithTimeout('https://cloudflare.com/cdn-cgi/trace', { method: 'GET' });
  if (!res.ok) throw new Error(`Cloudflare trace HTTP ${res.status}`);
  const text = await res.text();
  const match = text.match(/^ts=(\d+(?:\.\d+)?)$/m);
  if (!match) throw new Error('Cloudflare trace missing ts field');
  const epochMs = Math.round(Number(match[1]) * 1000);
  if (!Number.isFinite(epochMs) || epochMs < 1_700_000_000_000) {
    throw new Error('Cloudflare trace timestamp out of range');
  }
  return { epochMs, source: 'cloudflare-trace' };
}

async function queryHttpDateHeader(url, label) {
  const res = await fetchWithTimeout(url, { method: 'HEAD' });
  const dateHeader = res.headers.get('date');
  if (!dateHeader) throw new Error(`${label} missing Date header`);
  const epochMs = Date.parse(dateHeader);
  if (!Number.isFinite(epochMs) || epochMs < 1_700_000_000_000) {
    throw new Error(`${label} invalid Date header`);
  }
  return { epochMs, source: label };
}

async function syncNetworkTime(force = false) {
  if (hasTimeOverride) {
    return;
  }
  const ageMs = Number(process.hrtime.bigint() - timeState.anchorHrNs) / 1e6;
  if (!force && timeState.syncedAtMs > 0 && ageMs < 45_000) {
    return;
  }
  if (syncInFlight) {
    return syncInFlight;
  }

  syncInFlight = (async () => {
    const startHr = process.hrtime.bigint();
    const probes = [
      queryCloudflareTrace(),
      queryHttpDateHeader('https://www.google.com', 'google-https-date'),
      queryHttpDateHeader('https://www.cloudflare.com', 'cloudflare-https-date'),
    ];
    try {
      const result = await Promise.any(probes);
      const endHr = process.hrtime.bigint();
      const halfRttMs = Number(endHr - startHr) / 2e6;
      timeState = {
        anchorEpochMs: Math.round(result.epochMs + halfRttMs),
        anchorHrNs: endHr,
        syncedAtMs: Math.round(result.epochMs + halfRttMs),
        source: result.source,
      };
    } catch {
      // Fallback to host OS clock (NTP-synced on Cloud Run)
      timeState = {
        anchorEpochMs: Date.now(),
        anchorHrNs: process.hrtime.bigint(),
        syncedAtMs: Date.now(),
        source: 'server-ntp-fallback',
      };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

function getCurrentEpochMs() {
  if (hasTimeOverride) {
    const elapsedMs = Number(process.hrtime.bigint() - overrideStartHr) / 1e6;
    return Math.round(overrideEpochMs + elapsedMs);
  }
  const elapsedMs = Number(process.hrtime.bigint() - timeState.anchorHrNs) / 1e6;
  return Math.round(timeState.anchorEpochMs + elapsedMs);
}

async function getAuthoritativeTimePayload(scheduledDate = '') {
  await syncNetworkTime(false);
  const epochMs = getCurrentEpochMs();
  const win = computeExamWindow(epochMs, scheduledDate);
  return {
    epochMs,
    isoUtc: new Date(epochMs).toISOString(),
    istFormatted: formatIstDateTime(epochMs),
    source: hasTimeOverride ? 'verification-override' : timeState.source,
    syncedAtMs: hasTimeOverride ? epochMs : timeState.syncedAtMs,
    overrideActive: hasTimeOverride,
    ...win,
  };
}

// --- Active Exam Repository ---
let activeExamCache = { doc: DEFAULT_SAMPLE_DOC, fetchedAtMs: 0 };

async function getActiveExamDoc(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && activeExamCache.fetchedAtMs > 0 && now - activeExamCache.fetchedAtMs < 15_000) {
    return activeExamCache.doc;
  }
  if (process.env.LOCAL_SAMPLE_ONLY === '1') {
    activeExamCache = { doc: DEFAULT_SAMPLE_DOC, fetchedAtMs: now };
    return DEFAULT_SAMPLE_DOC;
  }

  try {
    const snap = await adminDb.collection('examConfigs').doc(ACTIVE_EXAM_DOC).get();
    firestoreAvailable = true;
    lastFirestoreError = '';
    if (!snap.exists) {
      // Seed sample exam doc once so Firestore holds the active exam configuration
      await adminDb.collection('examConfigs').doc(ACTIVE_EXAM_DOC).set(DEFAULT_SAMPLE_DOC);
      activeExamCache = { doc: DEFAULT_SAMPLE_DOC, fetchedAtMs: now };
      return DEFAULT_SAMPLE_DOC;
    }
    const data = snap.data();
    const subjectCounts = {};
    for (const q of data.questions || []) {
      subjectCounts[q.subject] = (subjectCounts[q.subject] || 0) + 1;
    }
    const doc = {
      ...data,
      subjectCounts,
    };
    activeExamCache = { doc, fetchedAtMs: now };
    return doc;
  } catch (err) {
    if (!process.env.K_SERVICE && isAuthUnavailableError(err)) {
      firestoreAvailable = false;
      lastFirestoreError = 'Local server credentials are not configured; running with read-only sample paper.';
      activeExamCache = { doc: DEFAULT_SAMPLE_DOC, fetchedAtMs: now };
      return DEFAULT_SAMPLE_DOC;
    }
    console.error('Failed to read active exam from Firestore:', err);
    if (activeExamCache.fetchedAtMs > 0) {
      return activeExamCache.doc;
    }
    throw err;
  }
}

function makeAttemptDocId(uid, examVersion, windowKey) {
  const safe = (v, maxLen = 64) => String(v || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  const uidPart = safe(uid, 128);
  const uidHash = crypto.createHash('sha256').update(String(uid || '')).digest('hex').slice(0, 12);
  return `${uidPart}_${uidHash}_${safe(examVersion)}_${safe(windowKey)}`;
}

async function verifyBearerToken(req, required = true) {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    if (required) {
      const err = new Error('Please sign in with Google to continue.');
      err.status = 401;
      throw err;
    }
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    if (required) {
      const err = new Error('Missing authentication token.');
      err.status = 401;
      throw err;
    }
    return null;
  }
  try {
    return await adminAuth.verifyIdToken(token);
  } catch (err) {
    if (!required) return null;
    const authErr = new Error('Your sign-in session expired. Please sign in again.');
    authErr.status = 401;
    authErr.cause = err;
    throw authErr;
  }
}

function isAdminUser(decoded) {
  if (!decoded || !ADMIN_EMAIL) return false;
  return decoded.email_verified === true && String(decoded.email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

// --- Express App ---
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  await syncNetworkTime(false);
  res.json({
    ok: true,
    timeSource: hasTimeOverride ? 'verification-override' : timeState.source,
    overrideActive: hasTimeOverride,
    firestoreAvailable,
  });
});

app.get('/api/time', async (_req, res) => {
  try {
    const exam = await getActiveExamDoc(false);
    const time = await getAuthoritativeTimePayload(exam.scheduledDate || '');
    res.json(time);
  } catch (err) {
    console.error('/api/time error:', err);
    res.status(500).json({ error: 'Unable to determine authoritative exam time.' });
  }
});

app.get('/api/exam', async (req, res) => {
  try {
    const exam = await getActiveExamDoc(false);
    const time = await getAuthoritativeTimePayload(exam.scheduledDate || '');
    const decoded = await verifyBearerToken(req, false);

    let existingAttempt = null;
    if (decoded && firestoreAvailable && process.env.LOCAL_SAMPLE_ONLY !== '1') {
      const attemptId = makeAttemptDocId(decoded.uid, exam.examVersion, time.windowKey);
      try {
        const snap = await adminDb.collection('attempts').doc(attemptId).get();
        if (snap.exists && snap.data()?.ownerId === decoded.uid) {
          existingAttempt = { id: snap.id, ...snap.data() };
        }
      } catch (readErr) {
        if (!isAuthUnavailableError(readErr)) {
          console.error('Failed reading existing attempt:', readErr);
        }
      }
    }

    const basePayload = {
      title: exam.title,
      description: exam.description || '',
      scheduledDate: exam.scheduledDate || '',
      examVersion: exam.examVersion,
      questionCount: exam.questionCount,
      maxMarks: exam.maxMarks,
      subjects: exam.subjects || [],
      subjectCounts: exam.subjectCounts || {},
      isSample: Boolean(exam.isSample),
      updatedAt: exam.updatedAt,
      time,
      existingAttempt,
      isAdmin: isAdminUser(decoded),
      persistenceAvailable: firestoreAvailable && process.env.LOCAL_SAMPLE_ONLY !== '1',
    };

    // Strict server-side lock: zero questions sent before 1:45 PM IST
    if (time.phase === 'locked') {
      res.json({ ...basePayload, questions: [] });
      return;
    }

    // Strict server-side leak protection: answers & explanations NEVER leave server in /api/exam
    res.json({
      ...basePayload,
      questions: stripAnswersForLiveExam(exam.questions || []),
    });
  } catch (err) {
    console.error('/api/exam error:', err);
    res.status(500).json({ error: 'Failed to load exam portal data.' });
  }
});

app.post('/api/attempts/submit', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, true);
    const exam = await getActiveExamDoc(false);
    const time = await getAuthoritativeTimePayload(exam.scheduledDate || '');

    if (time.phase === 'locked') {
      res.status(403).json({
        error: `This exam is locked until ${time.scheduleLabel}.`,
        time,
      });
      return;
    }

    if (!firestoreAvailable || process.env.LOCAL_SAMPLE_ONLY === '1') {
      res.status(503).json({
        error: lastFirestoreError || 'Cloud persistence is temporarily unavailable.',
      });
      return;
    }

    const rawResponses = req.body?.responses && typeof req.body.responses === 'object' ? req.body.responses : {};
    const attemptId = makeAttemptDocId(decoded.uid, exam.examVersion, time.windowKey);
    const attemptRef = adminDb.collection('attempts').doc(attemptId);

    const existingSnap = await attemptRef.get();
    if (existingSnap.exists) {
      res.json({
        attempt: { id: existingSnap.id, ...existingSnap.data() },
        alreadySubmitted: true,
        time,
      });
      return;
    }

    const graded = gradeAttempt(exam.questions || [], rawResponses);
    const allowedSubTypes = new Set(['manual', 'time_up', 'violation']);
    const rawSubType = String(req.body?.submissionType || '').trim();
    const submissionType = allowedSubTypes.has(rawSubType)
      ? rawSubType
      : time.phase === 'ended'
        ? 'time_up'
        : req.body?.autoSubmitted
          ? 'violation'
          : 'manual';
    const autoSubmitted = submissionType !== 'manual' || time.phase === 'ended' || Boolean(req.body?.autoSubmitted);
    const violationReason = submissionType === 'violation'
      ? String(req.body?.violationReason || 'Proctoring rule violation detected.').slice(0, 200)
      : '';
    const rawLog = Array.isArray(req.body?.proctoringLog) ? req.body.proctoringLog : [];
    const proctoringLog = rawLog.slice(-25).map((entry) => ({
      type: String(entry?.type || 'event').slice(0, 40),
      label: String(entry?.label || 'Proctoring event').slice(0, 120),
      timestamp: String(entry?.timestamp || '').slice(0, 40),
      detail: String(entry?.detail || '').slice(0, 200),
    }));
    const attemptDoc = {
      ownerId: decoded.uid,
      ownerEmail: String(decoded.email || '').slice(0, 200),
      ownerName: String(decoded.name || decoded.email || 'Student').slice(0, 160),
      examVersion: exam.examVersion,
      examTitle: exam.title,
      windowKey: time.windowKey,
      submittedAt: new Date(time.epochMs).toISOString(),
      autoSubmitted,
      submissionType,
      violationReason,
      proctoringLog,
      cameraVerified: Boolean(req.body?.cameraVerified),
      fullscreenUsed: Boolean(req.body?.fullscreenUsed),
      deviceLabel: String(req.body?.deviceLabel || '').slice(0, 40),
      locked: true,
      ...graded,
    };

    try {
      await attemptRef.create(attemptDoc);
    } catch (createErr) {
      // Handle concurrent double-submit cleanly by returning the locked attempt
      const retrySnap = await attemptRef.get();
      if (retrySnap.exists) {
        res.json({
          attempt: { id: retrySnap.id, ...retrySnap.data() },
          alreadySubmitted: true,
          time,
        });
        return;
      }
      throw createErr;
    }

    res.status(201).json({
      attempt: { id: attemptId, ...attemptDoc },
      alreadySubmitted: false,
      time,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('/api/attempts/submit error:', err);
    res.status(status).json({ error: err.message || 'Failed to submit and lock attempt.' });
  }
});

// Stateless post-window grading ONLY after 5:00 PM IST (never usable while active to prevent answer leaks)
app.post('/api/attempts/grade-preview', async (req, res) => {
  try {
    const exam = await getActiveExamDoc(false);
    const time = await getAuthoritativeTimePayload(exam.scheduledDate || '');

    if (time.phase !== 'ended') {
      res.status(403).json({
        error:
          time.phase === 'locked'
            ? 'The exam has not started yet.'
            : 'Answers and explanations stay hidden until 5:00 PM IST or after you sign in and submit to lock your attempt.',
        time,
      });
      return;
    }

    const rawResponses = req.body?.responses && typeof req.body.responses === 'object' ? req.body.responses : {};
    const graded = gradeAttempt(exam.questions || [], rawResponses);
    res.json({
      persisted: false,
      time,
      attempt: {
        examVersion: exam.examVersion,
        examTitle: exam.title,
        windowKey: time.windowKey,
        submittedAt: new Date(time.epochMs).toISOString(),
        autoSubmitted: true,
        locked: true,
        ...graded,
      },
    });
  } catch (err) {
    console.error('/api/attempts/grade-preview error:', err);
    res.status(500).json({ error: 'Unable to calculate exam review.' });
  }
});

app.get('/api/attempts/mine', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, true);
    if (!firestoreAvailable || process.env.LOCAL_SAMPLE_ONLY === '1') {
      res.json({ attempts: [] });
      return;
    }
    const snap = await adminDb
      .collection('attempts')
      .where('ownerId', '==', decoded.uid)
      .limit(25)
      .get();
    const attempts = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
    res.json({ attempts });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('/api/attempts/mine error:', err);
    res.status(status).json({ error: err.message || 'Unable to load past attempts.' });
  }
});

app.get('/api/admin/status', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, false);
    res.json({
      signedIn: Boolean(decoded),
      isAdmin: isAdminUser(decoded),
      adminConfigured: Boolean(ADMIN_EMAIL),
      userEmail: decoded?.email || null,
      persistenceAvailable: firestoreAvailable && process.env.LOCAL_SAMPLE_ONLY !== '1',
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to check admin status.' });
  }
});

app.get('/api/admin/template', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, true);
    if (!isAdminUser(decoded)) {
      res.status(403).json({ error: 'Only the portal owner can access admin resources.' });
      return;
    }
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message || 'Administrator sign-in required.' });
    return;
  }
  const template = {
    title: 'Sunday NEET Mock Test — Set 01',
    description: '180-question or custom practice paper (+4 correct, -1 wrong, 0 skipped).',
    scheduledDate: '',
    questions: [
      {
        id: 'phy-1',
        subject: 'Physics',
        question: 'The SI unit of electric potential is:',
        options: ['Joule', 'Volt', 'Coulomb', 'Ampere'],
        answer: 'B',
        explanation: 'Electric potential is work done per unit charge: 1 V = 1 J/C.',
      },
      {
        id: 'che-1',
        subject: 'Chemistry',
        question: 'Which gas is known as laughing gas?',
        options: ['NO', 'NO₂', 'N₂O', 'N₂O₅'],
        answer: 'C',
        explanation: 'Nitrous oxide (N₂O) produces mild euphoria and analgesia.',
      },
      {
        id: 'bio-1',
        subject: 'Biology',
        question: 'Which cell organelle is called the powerhouse of the cell?',
        options: ['Ribosome', 'Golgi body', 'Mitochondrion', 'Lysosome'],
        answer: 'C',
        explanation: 'Mitochondria synthesize most cellular ATP through aerobic respiration.',
      },
    ],
  };
  res.setHeader('Content-Disposition', 'attachment; filename="questions-template.json"');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.send(JSON.stringify(template, null, 2));
});

app.post('/api/admin/upload', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, true);
    if (!isAdminUser(decoded)) {
      res.status(403).json({
        error: 'Only the portal administrator account can upload or replace the Sunday question paper.',
      });
      return;
    }
    if (!firestoreAvailable || process.env.LOCAL_SAMPLE_ONLY === '1') {
      res.status(503).json({
        error: lastFirestoreError || 'Cloud persistence is required to publish a new exam paper.',
      });
      return;
    }

    const { payload, title, description, scheduledDate } = req.body || {};
    if (!payload) {
      res.status(400).json({ error: 'Missing JSON question paper payload.' });
      return;
    }

    let normalized;
    try {
      normalized = normalizeQuestionsPayload(payload, {
        title: title !== undefined && String(title).trim() ? String(title) : undefined,
        description: description !== undefined && String(description).trim() ? String(description) : undefined,
        scheduledDate: scheduledDate !== undefined ? String(scheduledDate) : undefined,
      });
    } catch (validationErr) {
      res.status(400).json({ error: validationErr.message });
      return;
    }

    const nowIso = new Date(getCurrentEpochMs()).toISOString();
    const versionHash = crypto
      .createHash('sha256')
      .update(`${nowIso}-${JSON.stringify(normalized.questions)}`)
      .digest('hex')
      .slice(0, 12);
    const examVersion = `exam-${versionHash}`;

    const docData = {
      ...normalized,
      examVersion,
      isSample: false,
      updatedAt: nowIso,
      updatedBy: String(decoded.email || '').slice(0, 200),
      updatedByUid: decoded.uid,
    };

    const batch = adminDb.batch();
    batch.set(adminDb.collection('examConfigs').doc(ACTIVE_EXAM_DOC), docData);
    batch.set(adminDb.collection('examConfigs').doc(examVersion), docData);
    await batch.commit();

    activeExamCache = { doc: docData, fetchedAtMs: Date.now() };
    const time = await getAuthoritativeTimePayload(docData.scheduledDate);

    res.status(201).json({
      ok: true,
      summary: {
        title: docData.title,
        description: docData.description,
        scheduledDate: docData.scheduledDate,
        examVersion: docData.examVersion,
        questionCount: docData.questionCount,
        maxMarks: docData.maxMarks,
        subjects: docData.subjects,
        subjectCounts: docData.subjectCounts,
        isSample: false,
        updatedAt: docData.updatedAt,
      },
      time,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('/api/admin/upload error:', err);
    res.status(status).json({ error: err.message || 'Failed to publish uploaded question paper.' });
  }
});

app.post('/api/admin/reset-sample', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req, true);
    if (!isAdminUser(decoded)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    if (!firestoreAvailable || process.env.LOCAL_SAMPLE_ONLY === '1') {
      res.status(503).json({ error: 'Cloud persistence is unavailable.' });
      return;
    }
    const resetDoc = {
      ...DEFAULT_SAMPLE_DOC,
      updatedAt: new Date(getCurrentEpochMs()).toISOString(),
      updatedBy: String(decoded.email || '').slice(0, 200),
      updatedByUid: decoded.uid,
    };
    await adminDb.collection('examConfigs').doc(ACTIVE_EXAM_DOC).set(resetDoc);
    activeExamCache = { doc: resetDoc, fetchedAtMs: Date.now() };
    res.json({ ok: true, summary: { title: resetDoc.title, questionCount: resetDoc.questionCount } });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to restore sample paper.' });
  }
});

// Payload size error handler
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Uploaded JSON file is too large (maximum 1 MB).' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON syntax in request body.' });
    return;
  }
  next(err);
});

// Serve built static frontend assets
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { maxAge: '1h' }));
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'API endpoint not found.' });
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/{*splat}', (_req, res) => {
    res.status(503).send('Application build missing. Run `npm run build` first.');
  });
}

// Initial background sync without delaying listen
syncNetworkTime(true).catch(() => {});

app.listen(PORT, HOST, () => {
  console.log(`Sunday NEET Exam Portal running at http://localhost:${PORT}`);
  if (hasTimeOverride) {
    console.log(`[VERIFICATION MODE] TEST_TIME_OVERRIDE_ISO active: ${new Date(overrideEpochMs).toISOString()}`);
  }
});

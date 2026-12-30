import {
  computeExamWindow,
  formatIstDateTime,
  gradeAttempt,
  normalizeQuestionsPayload,
  stripAnswersForLiveExam,
} from '../lib/exam-utils.js';

const STORAGE_CUSTOM_PAPER_KEY = 'sunday_neet_custom_paper_v1';
const STORAGE_ATTEMPTS_KEY = 'sunday_neet_attempts_v1';
const STORAGE_DEVICE_ID_KEY = 'sunday_neet_device_id_v1';
const STORAGE_PROFILES_KEY = 'sunday_neet_profiles_v1';
const STORAGE_ACTIVE_PROFILE_KEY = 'sunday_neet_active_profile_v1';

// Optional build-time verification override (never set in production GitHub Actions builds)
const buildOverrideIso = String(import.meta.env.VITE_TEST_TIME_OVERRIDE_ISO || '').trim();
const buildOverrideEpochMs = buildOverrideIso ? Date.parse(buildOverrideIso) : Number.NaN;
const overrideStartPerfMs = typeof performance !== 'undefined' ? performance.now() : 0;
const hasBuildOverride = Number.isFinite(buildOverrideEpochMs);

let staticTimeState = {
  anchorEpochMs: 0,
  anchorPerfMs: 0,
  syncedAtMs: 0,
  source: '',
};
let staticSyncInFlight = null;
let loadedPaperCache = null;

function randomShortHex(len = 8) {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID().replace(/-/g, '').slice(0, len);
    }
  } catch {
    // Fallback below
  }
  return Math.random().toString(16).slice(2, 2 + len).padEnd(len, '0');
}

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
    if (!id || !/^dev-[a-z0-9]{6,20}$/i.test(id)) {
      id = `dev-${randomShortHex(10)}`;
      localStorage.setItem(STORAGE_DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dev-ephemeral';
  }
}

export function getLocalProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      : [];
    if (!list.some((p) => p.id === 'default')) {
      list.unshift({ id: 'default', name: 'Student 1', createdAt: new Date().toISOString() });
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(list));
    }
    return list;
  } catch {
    return [{ id: 'default', name: 'Student 1', createdAt: new Date().toISOString() }];
  }
}

export function getActiveLocalProfile() {
  const profiles = getLocalProfiles();
  try {
    const activeId = localStorage.getItem(STORAGE_ACTIVE_PROFILE_KEY) || 'default';
    return profiles.find((p) => p.id === activeId) || profiles[0];
  } catch {
    return profiles[0];
  }
}

function getAttemptsStorageKey(profileId = '') {
  const pid = profileId || getActiveLocalProfile().id;
  // Preserve legacy storage key for default profile so no existing attempts are lost
  if (!pid || pid === 'default') return STORAGE_ATTEMPTS_KEY;
  const safeId = String(pid).replace(/[^a-zA-Z0-9_-]/g, '');
  return `${STORAGE_ATTEMPTS_KEY}__${safeId}`;
}

export function createLocalProfile(rawName) {
  const name = String(rawName || '').trim().slice(0, 40);
  if (!name) throw new Error('Enter a student name (1–40 characters).');
  const profiles = getLocalProfiles();
  if (profiles.length >= 20) {
    throw new Error('Maximum 20 local profiles reached on this device.');
  }
  const profile = {
    id: `stu_${randomShortHex(8)}`,
    name,
    createdAt: new Date().toISOString(),
  };
  profiles.push(profile);
  localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(profiles));
  localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, profile.id);
  return { profile, profiles, savedAttempts: [] };
}

export function switchLocalProfile(profileId) {
  const profiles = getLocalProfiles();
  const target = profiles.find((p) => p.id === profileId);
  if (!target) throw new Error('Profile not found.');
  localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, target.id);
  return { profile: target, profiles, savedAttempts: getStaticSavedAttempts(target.id) };
}

export function renameLocalProfile(profileId, rawName) {
  const name = String(rawName || '').trim().slice(0, 40);
  if (!name) throw new Error('Enter a valid profile name.');
  const profiles = getLocalProfiles();
  const target = profiles.find((p) => p.id === profileId);
  if (!target) throw new Error('Profile not found.');
  target.name = name;
  localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(profiles));
  return { profile: target, profiles };
}

export function deleteLocalProfile(profileId) {
  if (!profileId || profileId === 'default') {
    throw new Error('The default profile cannot be removed.');
  }
  const profiles = getLocalProfiles().filter((p) => p.id !== profileId);
  localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(profiles));
  localStorage.removeItem(getAttemptsStorageKey(profileId));
  const currentActive = getActiveLocalProfile();
  const nextActive = currentActive.id === profileId ? profiles[0] : currentActive;
  localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, nextActive.id);
  return { profile: nextActive, profiles, savedAttempts: getStaticSavedAttempts(nextActive.id) };
}

async function fetchWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryCloudflareTrace() {
  const res = await fetchWithTimeout('https://cloudflare.com/cdn-cgi/trace');
  if (!res.ok) throw new Error(`Cloudflare trace HTTP ${res.status}`);
  const text = await res.text();
  const match = text.match(/^ts=(\d+(?:\.\d+)?)$/m);
  if (!match) throw new Error('Cloudflare trace missing ts');
  const epochMs = Math.round(Number(match[1]) * 1000);
  if (!Number.isFinite(epochMs) || epochMs < 1_700_000_000_000) {
    throw new Error('Cloudflare trace out of range');
  }
  return { epochMs, source: 'cloudflare-trace' };
}

async function queryTimeApiIo() {
  const res = await fetchWithTimeout('https://timeapi.io/api/time/current/zone?timeZone=Asia%2FKolkata');
  if (!res.ok) throw new Error(`timeapi.io HTTP ${res.status}`);
  const data = await res.json();
  // timeapi.io dateTime lacks offset; append +05:30 explicitly for Asia/Kolkata
  const iso = `${String(data.dateTime || '').slice(0, 23)}+05:30`;
  const epochMs = Date.parse(iso);
  if (!Number.isFinite(epochMs) || epochMs < 1_700_000_000_000) {
    throw new Error('timeapi.io invalid timestamp');
  }
  return { epochMs, source: 'timeapi.io' };
}

async function queryAiSenseTime() {
  const res = await fetchWithTimeout('https://aisenseapi.com/services/v1/datetime/+0530');
  if (!res.ok) throw new Error(`aisenseapi HTTP ${res.status}`);
  const data = await res.json();
  const epochMs = Date.parse(String(data.datetime || ''));
  if (!Number.isFinite(epochMs) || epochMs < 1_700_000_000_000) {
    throw new Error('aisenseapi invalid timestamp');
  }
  return { epochMs, source: 'aisenseapi' };
}

export async function syncStaticNetworkTime(force = false) {
  if (hasBuildOverride) {
    return;
  }
  const ageMs = performance.now() - staticTimeState.anchorPerfMs;
  if (!force && staticTimeState.syncedAtMs > 0 && ageMs < 45_000) {
    return;
  }
  if (staticSyncInFlight) return staticSyncInFlight;

  staticSyncInFlight = (async () => {
    const startPerf = performance.now();
    try {
      const result = await Promise.any([
        queryCloudflareTrace(),
        queryTimeApiIo(),
        queryAiSenseTime(),
      ]);
      const endPerf = performance.now();
      const halfRttMs = (endPerf - startPerf) / 2;
      staticTimeState = {
        anchorEpochMs: Math.round(result.epochMs + halfRttMs),
        anchorPerfMs: endPerf,
        syncedAtMs: Math.round(result.epochMs + halfRttMs),
        source: result.source,
      };
    } catch {
      if (!staticTimeState.syncedAtMs) {
        // Strict time lock: do NOT silently trust a spoofable device clock
        throw new Error(
          'Unable to verify current IST time from network time servers. Please check your internet connection and retry.'
        );
      }
    } finally {
      staticSyncInFlight = null;
    }
  })();

  return staticSyncInFlight;
}

export function getStaticCurrentEpochMs() {
  if (hasBuildOverride) {
    return Math.round(buildOverrideEpochMs + (performance.now() - overrideStartPerfMs));
  }
  return Math.round(staticTimeState.anchorEpochMs + (performance.now() - staticTimeState.anchorPerfMs));
}

export async function getStaticTimePayload(scheduledDate = '') {
  await syncStaticNetworkTime(false);
  const epochMs = getStaticCurrentEpochMs();
  const win = computeExamWindow(epochMs, scheduledDate);
  return {
    epochMs,
    isoUtc: new Date(epochMs).toISOString(),
    istFormatted: formatIstDateTime(epochMs),
    source: hasBuildOverride ? 'verification-override' : staticTimeState.source,
    syncedAtMs: hasBuildOverride ? epochMs : staticTimeState.syncedAtMs,
    overrideActive: hasBuildOverride,
    ...win,
  };
}

function hashPaperVersion(questions, tag) {
  const str = `${tag}:${questions.map((q) => q.id + q.question.slice(0, 24)).join('|')}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${tag}-${(h >>> 0).toString(16)}`;
}

export async function loadStaticPaper(forceReload = false) {
  if (!forceReload && loadedPaperCache) return loadedPaperCache;

  // Static GitHub Pages builds load only the repository-published ./questions.json (owner-only via GitHub repo permissions).

  const res = await fetch(`./questions.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Could not load ./questions.json (HTTP ${res.status}).`);
  }
  const raw = await res.json();
  const normalized = normalizeQuestionsPayload(raw);
  const titleLower = normalized.title.toLowerCase();
  loadedPaperCache = {
    ...normalized,
    examVersion: hashPaperVersion(normalized.questions, 'repo'),
    isSample: titleLower.includes('sample'),
    isLocalOverride: false,
    updatedAt: 'repo',
  };
  return loadedPaperCache;
}

export function getStaticSavedAttempts(profileId = '') {
  try {
    const raw = localStorage.getItem(getAttemptsStorageKey(profileId));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveStaticAttempt(attempt) {
  const key = getAttemptsStorageKey();
  const existing = getStaticSavedAttempts().filter((a) => {
    if (attempt.testType === 'quick') return a.id !== attempt.id;
    return !(a.examVersion === attempt.examVersion && a.windowKey === attempt.windowKey);
  });
  existing.unshift(attempt);
  localStorage.setItem(key, JSON.stringify(existing.slice(0, 40)));
  return existing;
}

let quickTestsCache = null;

async function fetchSingleQuickTest(entry) {
  const { id, file, subject = '', chapterId = '', chapter = '', difficulty = '' } = entry || {};
  const safeFile = String(file || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeFile) throw new Error('Invalid quick test file name.');
  const res = await fetch(`./${safeFile}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Could not load ./${safeFile} (HTTP ${res.status}).`);
  }
  const raw = await res.json();
  const normalized = normalizeQuestionsPayload(raw);
  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const enrichedQuestions = normalized.questions.map((q, idx) => {
    const src = rawQuestions[idx] || {};
    return {
      ...q,
      topic: String(src.topic || '').trim(),
      difficulty: String(src.difficulty || '').trim().toLowerCase(),
    };
  });
  const topics = Array.from(new Set(enrichedQuestions.map((q) => q.topic).filter(Boolean)));
  const inferredDiff =
    difficulty ||
    (enrichedQuestions.length > 0 && enrichedQuestions.every((q) => q.difficulty === 'hard')
      ? 'hard'
      : enrichedQuestions.some((q) => q.difficulty)
        ? 'mixed'
        : '');
  return {
    ...normalized,
    questions: enrichedQuestions,
    id: String(id || safeFile.replace(/\.json$/i, '')),
    subject: String(subject || '').trim(),
    chapterId: String(chapterId || '').trim(),
    chapter: String(chapter || '').trim(),
    difficulty: String(inferredDiff || '').trim().toLowerCase(),
    durationMinutes: Number(raw.durationMinutes) || normalized.questionCount || 10,
    testType: 'quick',
    topics,
    examVersion: hashPaperVersion(normalized.questions, `quick-${id || 'default'}`),
  };
}

export async function loadQuickTests(forceReload = false) {
  if (!forceReload && quickTestsCache) return quickTestsCache;
  let manifest = null;
  try {
    const res = await fetch(`./quick-tests.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed) && parsed.length > 0) manifest = parsed;
    }
  } catch {
    manifest = null;
  }
  if (!manifest) {
    manifest = [
      {
        id: 'human-reproduction',
        file: 'quick-test.json',
        subject: 'Zoology',
        chapterId: 'zoo-human-reproduction',
        chapter: 'Human Reproduction',
      },
    ];
  }
  const results = await Promise.allSettled(manifest.map((entry) => fetchSingleQuickTest(entry)));
  quickTestsCache = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);
  return quickTestsCache;
}

export async function loadQuickTestPaper(quickId = '', forceReload = false) {
  const list = await loadQuickTests(forceReload);
  if (!list.length) throw new Error('No quick tests available.');
  if (!quickId) return list[0];
  return list.find((qt) => qt.id === quickId) || list[0];
}

export async function getStaticExamResponse() {
  const paper = await loadStaticPaper(false);
  let quickTests = [];
  try {
    const loaded = await loadQuickTests(false);
    quickTests = loaded.map((qp) => ({
      id: qp.id,
      title: qp.title,
      description: qp.description,
      subject: qp.subject,
      chapterId: qp.chapterId,
      chapter: qp.chapter,
      difficulty: qp.difficulty,
      durationMinutes: qp.durationMinutes,
      questionCount: qp.questionCount,
      maxMarks: qp.maxMarks,
      subjects: qp.subjects,
      subjectCounts: qp.subjectCounts,
      topics: qp.topics,
      examVersion: qp.examVersion,
      questions: stripAnswersForLiveExam(qp.questions).map((sq, idx) => ({
        ...sq,
        topic: qp.questions[idx]?.topic || '',
        difficulty: qp.questions[idx]?.difficulty || '',
      })),
    }));
  } catch {
    quickTests = [];
  }

  const time = await getStaticTimePayload(paper.scheduledDate || '');
  const deviceId = getOrCreateDeviceId();
  const localProfiles = getLocalProfiles();
  const activeProfile = getActiveLocalProfile();
  const savedAttempts = getStaticSavedAttempts(activeProfile.id);
  const existingAttempt =
    savedAttempts.find(
      (a) => a.testType !== 'quick' && a.examVersion === paper.examVersion && a.windowKey === time.windowKey
    ) || null;

  const basePayload = {
    title: paper.title,
    description: paper.description || '',
    scheduledDate: paper.scheduledDate || '',
    examVersion: paper.examVersion,
    questionCount: paper.questionCount,
    maxMarks: paper.maxMarks,
    subjects: paper.subjects,
    subjectCounts: paper.subjectCounts,
    isSample: Boolean(paper.isSample),
    isLocalOverride: Boolean(paper.isLocalOverride),
    updatedAt: paper.updatedAt,
    time,
    existingAttempt,
    quickTests,
    quickTest: quickTests[0] || null,
    deviceId,
    localProfiles,
    activeProfile,
    isAdmin: false,
    persistenceAvailable: true,
    staticMode: true,
  };

  if (time.phase === 'locked') {
    return { ...basePayload, questions: [], savedAttempts };
  }

  return {
    ...basePayload,
    questions: stripAnswersForLiveExam(paper.questions),
    savedAttempts,
  };
}

export async function submitQuickTestAttempt(rawResponses = {}, options = {}) {
  let paper;
  if (options?.customQuickTest?.questionIds?.length) {
    const allTests = await loadQuickTests(false);
    const byId = new Map();
    for (const qt of allTests) {
      for (const q of qt.questions || []) {
        if (!byId.has(q.id)) byId.set(q.id, q);
      }
    }
    const questions = options.customQuickTest.questionIds
      .map((qid) => byId.get(qid))
      .filter(Boolean)
      .map((q, idx) => ({ ...q, number: idx + 1 }));
    if (!questions.length) {
      throw new Error('Could not find questions for this topic quick test.');
    }
    paper = {
      id: options.customQuickTest.id || 'topic-drill',
      title: options.customQuickTest.title || 'Quick Topic Drill',
      examVersion: hashPaperVersion(questions, `quick-${options.customQuickTest.id || 'topic'}`),
      questions,
    };
  } else {
    paper = await loadQuickTestPaper(options?.quickId || '', false);
  }
  const time = await getStaticTimePayload('');
  const graded = gradeAttempt(paper.questions, rawResponses);
  const datePart = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(time.epochMs));
  const autoSubmitted = Boolean(options?.autoSubmitted);
  const attempt = {
    id: `quick_${paper.id}_${Date.now()}`,
    quickId: paper.id,
    testType: 'quick',
    examVersion: paper.examVersion,
    examTitle: paper.title,
    windowKey: datePart,
    submittedAt: new Date(time.epochMs).toISOString(),
    autoSubmitted,
    submissionType: autoSubmitted ? 'time_up' : 'manual',
    violationReason: '',
    proctoringLog: [],
    cameraVerified: false,
    fullscreenUsed: false,
    deviceLabel: '',
    locked: true,
    ...graded,
  };
  const savedAttempts = saveStaticAttempt(attempt);
  return { attempt, alreadySubmitted: false, time, savedAttempts };
}

export async function submitStaticAttempt(rawResponses = {}, options = {}) {
  const autoSubmitted = typeof options === 'boolean' ? options : Boolean(options?.autoSubmitted);
  const meta = typeof options === 'object' && options ? options : {};
  const paper = await loadStaticPaper(false);
  const time = await getStaticTimePayload(paper.scheduledDate || '');

  if (time.phase === 'locked') {
    throw new Error(`This exam is locked until ${time.scheduleLabel}.`);
  }

  const existing = getStaticSavedAttempts().find(
    (a) => a.testType !== 'quick' && a.examVersion === paper.examVersion && a.windowKey === time.windowKey
  );
  if (existing) {
    return { attempt: existing, alreadySubmitted: true, time, savedAttempts: getStaticSavedAttempts() };
  }

  const graded = gradeAttempt(paper.questions, rawResponses);
  const submissionType = ['manual', 'time_up', 'violation'].includes(meta.submissionType)
    ? meta.submissionType
    : time.phase === 'ended'
      ? 'time_up'
      : autoSubmitted
        ? 'violation'
        : 'manual';
  const attempt = {
    id: `${paper.examVersion}_${time.windowKey}`,
    testType: 'sunday',
    examVersion: paper.examVersion,
    examTitle: paper.title,
    windowKey: time.windowKey,
    submittedAt: new Date(time.epochMs).toISOString(),
    autoSubmitted: submissionType !== 'manual' || time.phase === 'ended' || autoSubmitted,
    submissionType,
    violationReason: submissionType === 'violation' ? String(meta.violationReason || 'Proctoring rule violation detected.').slice(0, 200) : '',
    proctoringLog: Array.isArray(meta.proctoringLog) ? meta.proctoringLog.slice(-25) : [],
    cameraVerified: Boolean(meta.cameraVerified),
    fullscreenUsed: Boolean(meta.fullscreenUsed),
    deviceLabel: String(meta.deviceLabel || '').slice(0, 40),
    locked: true,
    ...graded,
  };

  const savedAttempts = saveStaticAttempt(attempt);
  return { attempt, alreadySubmitted: false, time, savedAttempts };
}

export function saveStaticCustomPaper(rawPayload, { title, description, scheduledDate }) {
  const normalized = normalizeQuestionsPayload(rawPayload, {
    title: title !== undefined && String(title).trim() ? String(title) : undefined,
    description: description !== undefined && String(description).trim() ? String(description) : undefined,
    scheduledDate: scheduledDate !== undefined ? String(scheduledDate) : undefined,
  });
  const record = {
    payload: rawPayload,
    title: normalized.title,
    description: normalized.description,
    scheduledDate: normalized.scheduledDate,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(STORAGE_CUSTOM_PAPER_KEY, JSON.stringify(record));
  loadedPaperCache = null;
  return normalized;
}

export function clearStaticCustomPaper() {
  localStorage.removeItem(STORAGE_CUSTOM_PAPER_KEY);
  loadedPaperCache = null;
}

export function buildTemplateQuestionsJson() {
  return JSON.stringify(
    {
      title: 'Sunday NEET Mock Test — Set 01',
      description: 'Replace public/questions.json in GitHub (or upload via Admin) for future Sunday tests.',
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
    },
    null,
    2
  );
}

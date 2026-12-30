export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const START_HOUR_IST = 13;
export const START_MINUTE_IST = 45;
export const END_HOUR_IST = 17;
export const END_MINUTE_IST = 0;

export const MARKS_CORRECT = 4;
export const MARKS_WRONG = -1;
export const MARKS_SKIPPED = 0;

/**
 * Converts a UTC epoch millisecond timestamp to IST wall-clock parts.
 * India Standard Time (Asia/Kolkata) is fixed UTC+05:30 with no DST.
 */
export function getIstParts(epochMs) {
  const shifted = new Date(epochMs + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-indexed
    dayOfMonth: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(), // 0 = Sunday
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    ms: shifted.getUTCMilliseconds(),
  };
}

export function istWallClockToUtcMs(year, month, dayOfMonth, hour, minute = 0, second = 0, ms = 0) {
  return Date.UTC(year, month, dayOfMonth, hour, minute, second, ms) - IST_OFFSET_MS;
}

export function formatWindowKey(year, month, dayOfMonth) {
  const m = String(month + 1).padStart(2, '0');
  const d = String(dayOfMonth).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function formatIstDateTime(epochMs) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(epochMs)) + ' IST';
}

export function formatScheduleLabel(windowStartMs, windowEndMs) {
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(windowStartMs));
  const startTime = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(windowStartMs))
    .toUpperCase();
  const endTime = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(windowEndMs))
    .toUpperCase();
  return `${datePart} · ${startTime} – ${endTime} IST`;
}

/**
 * Computes the strict Sunday 1:45 PM – 5:00 PM IST exam window.
 * If scheduledDate (YYYY-MM-DD) is provided by admin, pins the window to that IST date.
 * Otherwise uses the recurring weekly Sunday schedule:
 * - On Sunday before 1:45 PM IST -> locked (countdown to 1:45 PM IST)
 * - On Sunday 1:45 PM IST to 4:59:59.999 PM IST -> active (countdown to 5:00 PM IST)
 * - On Sunday at/after 5:00 PM IST -> ended (stays locked/review for rest of Sunday)
 * - Monday through Saturday -> locked (countdown to upcoming Sunday 1:45 PM IST)
 */
export function computeExamWindow(nowMs, scheduledDate = '') {
  const trimmedDate = typeof scheduledDate === 'string' ? scheduledDate.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    const [y, m, d] = trimmedDate.split('-').map(Number);
    const windowStartMs = istWallClockToUtcMs(y, m - 1, d, START_HOUR_IST, START_MINUTE_IST, 0, 0);
    const windowEndMs = istWallClockToUtcMs(y, m - 1, d, END_HOUR_IST, END_MINUTE_IST, 0, 0);
    const nextWindowStartMs = windowStartMs + 7 * DAY_MS;

    let phase = 'locked';
    let targetMs = windowStartMs;
    if (nowMs >= windowEndMs) {
      phase = 'ended';
      targetMs = nextWindowStartMs;
    } else if (nowMs >= windowStartMs) {
      phase = 'active';
      targetMs = windowEndMs;
    }

    return {
      phase,
      windowKey: trimmedDate,
      windowStartMs,
      windowEndMs,
      targetMs,
      nextWindowStartMs,
      scheduleLabel: formatScheduleLabel(windowStartMs, windowEndMs),
      isPinnedDate: true,
      durationMinutes: (END_HOUR_IST * 60 + END_MINUTE_IST) - (START_HOUR_IST * 60 + START_MINUTE_IST),
    };
  }

  const parts = getIstParts(nowMs);
  const daysUntilSunday = parts.dayOfWeek === 0 ? 0 : 7 - parts.dayOfWeek;
  const targetMidnightUtcMs =
    istWallClockToUtcMs(parts.year, parts.month, parts.dayOfMonth, 0, 0, 0, 0) +
    daysUntilSunday * DAY_MS;
  const sundayParts = getIstParts(targetMidnightUtcMs + 60_000);

  const windowStartMs = istWallClockToUtcMs(
    sundayParts.year,
    sundayParts.month,
    sundayParts.dayOfMonth,
    START_HOUR_IST,
    START_MINUTE_IST,
    0,
    0
  );
  const windowEndMs = istWallClockToUtcMs(
    sundayParts.year,
    sundayParts.month,
    sundayParts.dayOfMonth,
    END_HOUR_IST,
    END_MINUTE_IST,
    0,
    0
  );
  const nextWindowStartMs = windowStartMs + 7 * DAY_MS;
  const windowKey = formatWindowKey(sundayParts.year, sundayParts.month, sundayParts.dayOfMonth);

  let phase = 'locked';
  let targetMs = windowStartMs;
  if (parts.dayOfWeek === 0) {
    if (nowMs >= windowEndMs) {
      phase = 'ended';
      targetMs = nextWindowStartMs;
    } else if (nowMs >= windowStartMs) {
      phase = 'active';
      targetMs = windowEndMs;
    }
  }

  return {
    phase,
    windowKey,
    windowStartMs,
    windowEndMs,
    targetMs,
    nextWindowStartMs,
    scheduleLabel: formatScheduleLabel(windowStartMs, windowEndMs),
    isPinnedDate: false,
    durationMinutes: (END_HOUR_IST * 60 + END_MINUTE_IST) - (START_HOUR_IST * 60 + START_MINUTE_IST),
  };
}

export function sanitizeImageUrl(raw) {
  if (raw === undefined || raw === null) return '';
  const str = String(raw).trim();
  if (!str) return '';
  // Allow HTTPS image URLs
  if (/^https:\/\//i.test(str)) {
    return str.slice(0, 1000);
  }
  // Allow safe relative repo paths such as ./images/q1.png or images/q1.png (block path traversal)
  if (/^(?:\.\/)?images\/[a-zA-Z0-9._/-]+$/i.test(str) && !str.includes('..') && !str.includes('\\')) {
    return str.startsWith('./') ? str : `./${str}`;
  }
  // Allow bounded inline base64 data URIs for small diagrams/SVGs
  if (
    /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(str) &&
    str.length <= 250_000
  ) {
    return str;
  }
  return '';
}

function parseOptions(rawOptions, rawOptionImages, qNumber) {
  let options = [];
  let keyOrder = null;
  let optionImages = [];

  if (Array.isArray(rawOptions)) {
    const entries = rawOptions
      .map((opt) => {
        if (typeof opt === 'string') return { text: opt.trim(), image: '' };
        if (typeof opt === 'number') return { text: String(opt), image: '' };
        if (opt && typeof opt === 'object') {
          return {
            text: String(opt.text ?? opt.value ?? opt.label ?? '').trim(),
            image: sanitizeImageUrl(opt.image ?? opt.imageUrl ?? opt.image_url),
          };
        }
        return { text: '', image: '' };
      })
      .filter((e) => e.text.length > 0 || e.image.length > 0);
    if (entries.length < 2 || entries.length > 6) {
      throw new Error(`Question ${qNumber}: expected 2 to 6 options, got ${entries.length}.`);
    }
    options = entries.map((e, i) => e.text || `Option ${String.fromCharCode(65 + i)}`);
    optionImages = entries.map((e) => e.image);
  } else if (rawOptions && typeof rawOptions === 'object') {
    const keys = Object.keys(rawOptions).sort();
    const entries = keys
      .map((k) => {
        const val = rawOptions[k];
        if (val && typeof val === 'object') {
          return {
            key: k.trim().toUpperCase(),
            text: String(val.text ?? val.value ?? val.label ?? '').trim(),
            image: sanitizeImageUrl(val.image ?? val.imageUrl ?? val.image_url),
          };
        }
        return { key: k.trim().toUpperCase(), text: String(val ?? '').trim(), image: '' };
      })
      .filter((e) => e.text.length > 0 || e.image.length > 0);
    if (entries.length < 2 || entries.length > 6) {
      throw new Error(`Question ${qNumber}: expected 2 to 6 option entries in object.`);
    }
    keyOrder = entries.map((e) => e.key);
    options = entries.map((e, i) => e.text || `Option ${e.key || String.fromCharCode(65 + i)}`);
    optionImages = entries.map((e) => e.image);
  } else {
    throw new Error(`Question ${qNumber}: missing valid "options" array or object.`);
  }

  // Optional parallel optionImages field (array or { A: ..., B: ... } object)
  if (rawOptionImages && typeof rawOptionImages === 'object') {
    if (Array.isArray(rawOptionImages)) {
      optionImages = options.map((_, i) => sanitizeImageUrl(rawOptionImages[i]) || optionImages[i] || '');
    } else if (Array.isArray(keyOrder)) {
      optionImages = keyOrder.map((k, i) => sanitizeImageUrl(rawOptionImages[k] ?? rawOptionImages[k.toLowerCase()]) || optionImages[i] || '');
    } else {
      optionImages = options.map((_, i) => {
        const letter = String.fromCharCode(65 + i);
        return sanitizeImageUrl(rawOptionImages[letter] ?? rawOptionImages[letter.toLowerCase()]) || optionImages[i] || '';
      });
    }
  }

  const hasOptionImages = optionImages.some(Boolean);
  return { options, keyOrder, optionImages: hasOptionImages ? optionImages : null };
}

function resolveCorrectIndex(rawItem, options, keyOrder, qNumber) {
  const candidates = [
    rawItem.correctIndex,
    rawItem.answerIndex,
    rawItem.correct_index,
    rawItem.answer_index,
    rawItem.answer,
    rawItem.correctAnswer,
    rawItem.correct_answer,
    rawItem.correct,
    rawItem.key,
  ];

  const rawAnswer = candidates.find((v) => v !== undefined && v !== null && v !== '');
  if (rawAnswer === undefined) {
    throw new Error(`Question ${qNumber}: missing answer field (expected answer, correctAnswer, or correctIndex).`);
  }

  if (typeof rawAnswer === 'number' && Number.isInteger(rawAnswer)) {
    if (rawAnswer >= 0 && rawAnswer < options.length) {
      return rawAnswer;
    }
    // Common 1-based indexing fallback (1..4 when options length is 4)
    if (rawAnswer >= 1 && rawAnswer <= options.length && rawItem.correctIndex === undefined && rawItem.answerIndex === undefined) {
      return rawAnswer - 1;
    }
    throw new Error(`Question ${qNumber}: numeric answer index ${rawAnswer} is out of range for ${options.length} options.`);
  }

  const str = String(rawAnswer).trim();
  const normalizedUpper = str.toUpperCase();

  // Handle "0", "1", "2", "3" string indices
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    if (n >= 0 && n < options.length) return n;
    if (n >= 1 && n <= options.length) return n - 1;
  }

  // Handle object key order like { A: "...", B: "..." }
  if (Array.isArray(keyOrder)) {
    const keyMatch = keyOrder.indexOf(normalizedUpper);
    if (keyMatch >= 0) return keyMatch;
  }

  // Handle letter formats: "A", "B", "(C)", "Option D", "b)"
  const letterMatch = normalizedUpper.match(/^(?:OPTION\s*)?\(?([A-F])\)?[.:)]?$/);
  if (letterMatch) {
    const idx = letterMatch[1].charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return idx;
  }

  // Handle exact option text match
  const exactIdx = options.findIndex((o) => o.toLowerCase() === str.toLowerCase());
  if (exactIdx >= 0) return exactIdx;

  throw new Error(`Question ${qNumber}: could not match answer "${str}" to any option.`);
}

export function normalizeQuestionsPayload(raw, overrides = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Uploaded file must contain a JSON object or array of questions.');
  }

  let rawList = null;
  if (Array.isArray(raw)) {
    rawList = raw;
  } else if (Array.isArray(raw.questions)) {
    rawList = raw.questions;
  } else if (Array.isArray(raw.data)) {
    rawList = raw.data;
  } else if (Array.isArray(raw.items)) {
    rawList = raw.items;
  }

  if (!rawList || rawList.length === 0) {
    throw new Error('No questions found. Provide an array or an object with a non-empty "questions" array.');
  }
  if (rawList.length > 300) {
    throw new Error(`Too many questions (${rawList.length}). Maximum allowed is 300 per paper.`);
  }

  const seenIds = new Set();
  const subjects = [];
  const subjectCounts = {};

  const questions = rawList.map((item, idx) => {
    const qNumber = idx + 1;
    if (!item || typeof item !== 'object') {
      throw new Error(`Question ${qNumber}: must be an object.`);
    }

    const prompt = String(item.question ?? item.text ?? item.prompt ?? item.stem ?? '').trim();
    if (!prompt) {
      throw new Error(`Question ${qNumber}: missing question text.`);
    }

    const parsedOpts = parseOptions(
      item.options ?? item.choices,
      item.optionImages ?? item.option_images,
      qNumber
    );
    const { options, keyOrder, optionImages } = parsedOpts;
    const correctIndex = resolveCorrectIndex(item, options, keyOrder, qNumber);

    const subject = String(item.subject ?? item.category ?? item.section ?? 'General').trim() || 'General';
    if (!subjects.includes(subject)) {
      subjects.push(subject);
    }
    subjectCounts[subject] = (subjectCounts[subject] || 0) + 1;

    let id = String(item.id ?? item.questionId ?? `q-${qNumber}`).trim();
    id = id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60) || `q-${qNumber}`;
    if (seenIds.has(id)) {
      id = `${id}-${qNumber}`;
    }
    seenIds.add(id);

    const explanation = String(
      item.explanation ?? item.solution ?? item.rationale ?? item.hint ?? ''
    ).trim();

    const image = sanitizeImageUrl(
      item.image ?? item.imageUrl ?? item.image_url ?? item.questionImage ?? item.question_image ?? item.diagram ?? item.figure
    );
    const imageAlt = String(item.imageAlt ?? item.image_alt ?? item.alt ?? '').trim().slice(0, 240);
    const explanationImage = sanitizeImageUrl(
      item.explanationImage ?? item.explanationImageUrl ?? item.explanation_image ?? item.solutionImage ?? item.solution_image
    );
    const explanationImageAlt = String(item.explanationImageAlt ?? item.explanation_image_alt ?? '').trim().slice(0, 240);

    const normalizedQuestion = {
      id,
      number: qNumber,
      subject,
      question: prompt.slice(0, 4000),
      options: options.map((o) => o.slice(0, 1000)),
      correctIndex,
      explanation: explanation.slice(0, 4000),
    };
    if (image) {
      normalizedQuestion.image = image;
      if (imageAlt) normalizedQuestion.imageAlt = imageAlt;
    }
    if (optionImages) {
      normalizedQuestion.optionImages = optionImages;
    }
    if (explanationImage) {
      normalizedQuestion.explanationImage = explanationImage;
      if (explanationImageAlt) normalizedQuestion.explanationImageAlt = explanationImageAlt;
    }
    return normalizedQuestion;
  });

  const titleCandidate =
    overrides.title ??
    (!Array.isArray(raw) ? raw.title ?? raw.examTitle ?? raw.name : undefined) ??
    'Sunday NEET Full Mock Test';
  const descriptionCandidate =
    overrides.description ??
    (!Array.isArray(raw) ? raw.description ?? raw.instructions : undefined) ??
    'Single-choice objective mock test following NEET marking (+4 correct, -1 wrong, 0 skipped).';
  const rawDate =
    overrides.scheduledDate !== undefined
      ? overrides.scheduledDate
      : !Array.isArray(raw)
        ? raw.scheduledDate ?? ''
        : '';
  const scheduledDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate || '').trim())
    ? String(rawDate).trim()
    : '';

  return {
    title: String(titleCandidate).trim().slice(0, 160) || 'Sunday NEET Full Mock Test',
    description: String(descriptionCandidate).trim().slice(0, 600),
    scheduledDate,
    questionCount: questions.length,
    maxMarks: questions.length * MARKS_CORRECT,
    subjects,
    subjectCounts,
    questions,
  };
}

export function stripAnswersForLiveExam(questions) {
  return questions.map((q) => {
    const out = {
      id: q.id,
      number: q.number,
      subject: q.subject,
      question: q.question,
      options: q.options,
    };
    if (q.image) {
      out.image = q.image;
      if (q.imageAlt) out.imageAlt = q.imageAlt;
    }
    if (Array.isArray(q.optionImages) && q.optionImages.some(Boolean)) {
      out.optionImages = q.optionImages;
    }
    // Never include explanationImage during live exam
    return out;
  });
}

export function gradeAttempt(questions, rawResponses = {}) {
  const cleanResponses = {};
  const subjectStatsMap = new Map();
  let answeredCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let score = 0;

  const review = questions.map((q) => {
    if (!subjectStatsMap.has(q.subject)) {
      subjectStatsMap.set(q.subject, {
        subject: q.subject,
        total: 0,
        answered: 0,
        correct: 0,
        wrong: 0,
        skipped: 0,
        score: 0,
        maxScore: 0,
        accuracy: 0,
      });
    }
    const stat = subjectStatsMap.get(q.subject);
    stat.total += 1;
    stat.maxScore += MARKS_CORRECT;

    const rawPick = rawResponses && Object.prototype.hasOwnProperty.call(rawResponses, q.id)
      ? rawResponses[q.id]
      : null;
    const selectedIndex =
      typeof rawPick === 'number' && Number.isInteger(rawPick) && rawPick >= 0 && rawPick < q.options.length
        ? rawPick
        : null;

    if (selectedIndex !== null) {
      cleanResponses[q.id] = selectedIndex;
      answeredCount += 1;
      stat.answered += 1;
    }

    let status = 'skipped';
    let marks = MARKS_SKIPPED;
    if (selectedIndex === null) {
      skippedCount += 1;
      stat.skipped += 1;
    } else if (selectedIndex === q.correctIndex) {
      status = 'correct';
      marks = MARKS_CORRECT;
      correctCount += 1;
      stat.correct += 1;
    } else {
      status = 'wrong';
      marks = MARKS_WRONG;
      wrongCount += 1;
      stat.wrong += 1;
    }

    score += marks;
    stat.score += marks;

    const reviewItem = {
      id: q.id,
      number: q.number,
      subject: q.subject,
      question: q.question,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      status,
      marks,
      explanation: q.explanation || 'No explanation provided for this question.',
    };
    if (q.image) {
      reviewItem.image = q.image;
      if (q.imageAlt) reviewItem.imageAlt = q.imageAlt;
    }
    if (Array.isArray(q.optionImages) && q.optionImages.some(Boolean)) {
      reviewItem.optionImages = q.optionImages;
    }
    if (q.explanationImage) {
      reviewItem.explanationImage = q.explanationImage;
      if (q.explanationImageAlt) reviewItem.explanationImageAlt = q.explanationImageAlt;
    }
    return reviewItem;
  });

  const subjectBreakdown = Array.from(subjectStatsMap.values()).map((s) => ({
    ...s,
    accuracy: s.answered > 0 ? Math.round((s.correct / s.answered) * 1000) / 10 : 0,
  }));

  const maxScore = questions.length * MARKS_CORRECT;
  const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 1000) / 10 : 0;

  return {
    totalQuestions: questions.length,
    answeredCount,
    correctCount,
    wrongCount,
    skippedCount,
    score,
    maxScore,
    accuracy,
    subjectBreakdown,
    responses: cleanResponses,
    review,
  };
}

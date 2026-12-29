# Sunday NEET Exam Portal

Mobile-friendly single-page NEET exam portal with a strict **Sunday 1:45 PM – 5:00 PM IST** (`Asia/Kolkata`) time window, authoritative network time verification, question palette, NEET marking (`+4` correct, `−1` wrong, `0` skipped), automatic **5:00 PM IST** submission/locking, subject-wise score breakdown, explanations review, and simple `questions.json` swapping.

## Live Hosting Modes

This repository supports **two deployment modes** from the same codebase:

1. **GitHub Pages (Static Mode — `.github/workflows/deploy-pages.yml`)**
   - Builds with `VITE_STATIC_MODE=true npm run build` and deploys automatically on every push to `main`.
   - Fetches authoritative IST time directly from CORS-enabled HTTPS network time APIs (`cloudflare.com/cdn-cgi/trace`, `timeapi.io`, `aisenseapi.com`) anchored to the browser's monotonic `performance.now()` clock — changing the device clock cannot bypass the lock or extend the timer.
   - Loads `public/questions.json` (swap this file and push to update the test for everyone).
   - Saves locked attempts and optional local paper previews in `localStorage`.
   - *Security note:* Because GitHub Pages serves static files directly to the browser, `questions.json` is technically downloadable by someone inspecting network dev tools. For strict server-side answer hiding where answers never leave the backend during the live exam, use the included Node.js/Cloud Run server (`server.js`).

2. **Cloud Run / Node.js Server Mode (`server.js`)**
   - Live deployment: https://neet-sunday-mock.cloud.run
   - Enforces the IST time window and strips answers/explanations strictly on the server before 5:00 PM IST or submission.
   - Uses Firebase Auth (Google Sign-In) + Firestore Enterprise (`firestore.rules`) for persistent admin uploads and locked student attempts.

## Swapping `questions.json` for Future Sunday Tests

Replace [`public/questions.json`](./public/questions.json) (and commit/push to `main`) — GitHub Actions automatically rebuilds and redeploys GitHub Pages! You can also preview a new JSON locally via the in-app **Admin** button and download a ready-to-commit copy.

Supported JSON format (also accepts a bare top-level array `[...]`):

```json
{
  "title": "Sunday NEET Mock Test — Set 01",
  "description": "Physics, Chemistry & Biology full syllabus mock.",
  "scheduledDate": "",
  "questions": [
    {
      "id": "phy-1",
      "subject": "Physics",
      "question": "The SI unit of electric potential is:",
      "options": ["Joule", "Volt", "Coulomb", "Ampere"],
      "answer": "B",
      "explanation": "Electric potential is work done per unit charge: 1 V = 1 J/C."
    }
  ]
}
```

- Leave `"scheduledDate": ""` for **every Sunday 1:45 PM – 5:00 PM IST**, or set `"YYYY-MM-DD"` to pin to a specific Sunday.
- `answer` accepts `"A"`–`"F"`, `0`-based `correctIndex`, `1`-based numeric index, or exact option text.

## Local Development & Verification

```bash
npm install

# GitHub Pages static mode preview
VITE_STATIC_MODE=true npm run build
npx vite preview --port 4173

# Verify locked / active / 5:00 PM auto-submit timestamps
VITE_STATIC_MODE=true VITE_TEST_TIME_OVERRIDE_ISO="2027-01-03T13:44:00+05:30" npm run build
VITE_STATIC_MODE=true VITE_TEST_TIME_OVERRIDE_ISO="2027-01-03T14:30:00+05:30" npm run build
VITE_STATIC_MODE=true VITE_TEST_TIME_OVERRIDE_ISO="2027-01-03T16:59:15+05:30" npm run build

# Full server mode (with Express + Firestore)
npm run build
TEST_TIME_OVERRIDE_ISO="2027-01-03T14:30:00+05:30" LOCAL_SAMPLE_ONLY=1 npm start
```

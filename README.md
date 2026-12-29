# NEETFlow — Sunday NEET Proctored Exam Portal

Mobile-, tablet-, and laptop-friendly single-page NEET exam portal with:
- **Strict Sunday 1:45 PM – 5:00 PM IST** (`Asia/Kolkata`) network time lock (device clock changes are ignored)
- **Anti-Cheat Proctoring**: mandatory front camera check (on-device only, never uploaded), fullscreen lock, copy/paste & shortcut blocking, and **instant auto-submit & lock** on tab switch, app switch, window blur, fullscreen exit, camera disconnect/cover, or split-screen / small window resize (with safe 90° phone/tablet rotation immunity)
- **NEETFlow Dashboard & Sections**: Home countdown hero card, `AVERAGE SCORE` ring, `TESTS TAKEN` progress bar, **Previous Attempts & Results**, **Full Exam Report** (SVG score trend chart, subject mastery bars, integrity audit log, filterable answer explanations, Print / Save PDF), **Mistake Revision Bank**, and **Google Login / Account**
- **Owner-Only Admin**: Only the owner (`gouravchakraborty410@gmail.com` on Cloud Run, or the `gouravchakraborty410-lang` repository owner pushing `public/questions.json` on GitHub Pages) can swap question papers

## Live Deployments

- **GitHub Pages (Auto-deployed from `main`):** https://gouravchakraborty410-lang.github.io/sunday-neet-exam-portal/
- **Cloud Run (Server-Enforced Lock & Firestore):** https://neet-sunday-mock.cloud.run

## Swapping `questions.json` for Future Sunday Tests (Full 720 Marks = 180 Questions)

Replace [`public/questions.json`](./public/questions.json) with your **180-question** paper (45 Physics, 45 Chemistry, 90 Biology → automatically shows **720 max marks**, supports up to **300 questions / 1 MB**) and push to `main`. GitHub Actions automatically rebuilds and redeploys GitHub Pages.

```json
{
  "title": "Sunday NEET Full Mock Test #01",
  "description": "180-question Physics, Chemistry & Biology mock (+4 / -1 / 0).",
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

## Hosting Modes

1. **GitHub Pages (Static Mode — `.github/workflows/deploy-pages.yml`)**
   - Uses `cloudflare.com/cdn-cgi/trace`, `timeapi.io`, and `aisenseapi.com` (CORS-enabled HTTPS APIs) anchored to monotonic `performance.now()`.
   - Stores attempts and proctoring integrity logs in `localStorage`.
   - Zero public admin controls (`isAdmin: false`).
   - *Note:* Static files are served directly to the browser, so determined users can inspect `questions.json` via DevTools. Use Cloud Run mode (`server.js`) when strict server-side answer hiding and cross-device Firestore persistence are required.

2. **Cloud Run / Node.js Server Mode (`server.js`)**
   - Strips answers & explanations server-side while locked or active.
   - Verifies Google Sign-In ID tokens via Firebase Admin SDK and stores locked attempts in Firestore Enterprise (`firestore.rules`).

## Local Development

```bash
npm install

# GitHub Pages static build & preview
VITE_STATIC_MODE=true npm run build
npx vite preview --port 4173

# Server mode
npm run build
LOCAL_SAMPLE_ONLY=1 npm start
```

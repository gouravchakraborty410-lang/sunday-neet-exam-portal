# Question Diagrams Folder

Upload PNG, JPG, WebP, or SVG diagram files into this folder (`public/images/`), then reference them in `questions.json` or any `quick-test-*.json` file using a relative path:

```json
{
  "id": "phy-12",
  "subject": "Physics",
  "topic": "Current Electricity",
  "question": "Find the equivalent resistance between A and B:",
  "image": "./images/phy-q12-circuit.png",
  "imageAlt": "Wheatstone bridge circuit between A and B",
  "options": {
    "A": "2 Ω",
    "B": "4 Ω",
    "C": "6 Ω",
    "D": "8 Ω"
  },
  "answer": "B",
  "explanation": "Balanced bridge — middle resistor carries zero current.",
  "explanationImage": "./images/phy-q12-solution.png"
}
```

Option-level diagrams are also supported via `optionImages` (array or `{ A, B, C, D }` object) or `{ "text": "...", "image": "./images/..." }` option entries.

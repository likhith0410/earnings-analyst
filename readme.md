# Earnings Call Analyst — Setup Guide

## Problems this version fixes
- ✅ API key in .env (NOT hardcoded in code)
- ✅ Scanned/non-copyable PDFs → clear error message shown to user
- ✅ Large PDFs → auto-truncated to fit API limits
- ✅ Wrong file type → user-friendly error
- ✅ Token limit errors → handled gracefully
- ✅ Real PDF text extraction using pdf.js library

---

## Local Setup (follow exactly)

### Step 1 — Create folder structure
```
earnings-analyst/
├── .env                  ← YOU CREATE THIS (see Step 3)
├── .env.example
├── .gitignore
├── index.html
├── package.json
├── vite.config.js
└── src/
    ├── main.jsx
    └── App.jsx
```

### Step 2 — Get free Groq API key
1. Go to https://console.groq.com/keys
2. Sign up with Google (no credit card ever)
3. Click "Create API Key"
4. Copy the key (starts with `gsk_...`)

### Step 3 — Create .env file
In your project root folder, create a file named exactly `.env`
(not .env.txt — just .env) with this content:

```
VITE_GROQ_API_KEY=gsk_your_actual_key_here
```

Replace `gsk_your_actual_key_here` with your real key.

### Step 4 — Install and run
```bash
npm install
npm run dev
```
Open http://localhost:5173

---

## Known limitations
| Issue | What happens |
|-------|-------------|
| Scanned PDF (image-based) | Clear error message, ask user to use TXT |
| PDF > 3MB | Warning shown, first 12,000 chars analyzed |
| Non-transcript file | Works but AI output will say "not an earnings call" |
| No API key | Red banner shown immediately on load |

## Deploy to Vercel
```bash
npm run build
npx vercel --prod
```
In Vercel dashboard → Project Settings → Environment Variables → add `VITE_GROQ_API_KEY`

## Security
- API key is in .env which is in .gitignore — never committed to git
- NEVER paste your key directly into App.jsx
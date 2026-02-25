# Earnings Call Analyst

**Live Demo:** https://earnings-analyst.vercel.app

AI-powered earnings call transcript analyzer built for the L2 Developer Assignment (Option B).
Powered by Groq (Llama 3.3 70B) — free, no credit card required.

---

## What it does
Upload any earnings call transcript (PDF or TXT) and instantly get a structured analyst-grade report:
- Management tone & confidence level with rationale
- 5 key positives and 5 key concerns with evidence
- Forward guidance (revenue, margins, capex)
- Capacity utilization trends
- Growth initiatives
- Analyst synthesis note + watch list for next quarter
- Copy report to clipboard

## Tech Stack
- React 18 + Vite
- Groq API (Llama 3.3 70B) for AI analysis
- PDF.js for PDF text extraction
- Deployed on Vercel

## Local Setup

### 1. Clone and install
```bash
git clone <your-repo-url>
cd earnings-analyst
npm install
```

### 2. Get free Groq API key
Go to https://console.groq.com/keys → Sign up → Create API Key

### 3. Create .env file
```
VITE_GROQ_API_KEY=gsk_your_key_here
```

### 4. Run
```bash
npm run dev
```
Open http://localhost:5173

## Notes
- Text-based PDFs and TXT files are supported
- Scanned/image PDFs are not supported (clear error shown)
- Large transcripts are auto-truncated to fit API limits
- API key is stored in .env and never committed to git
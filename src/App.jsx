import { useState, useRef, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";

// Use the worker that ships with the installed pdfjs-dist package (always version-matched)
import pdfjsWorker from "pdfjs-dist/build/pdf.worker.mjs?url";
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

// ─── API KEY from .env ────────────────────────────────────────────────────────
// Create a .env file in project root with:  VITE_GROQ_API_KEY=your_key_here
// Get free key (no credit card) at: https://console.groq.com/keys
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || "";
// ─────────────────────────────────────────────────────────────────────────────

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

// Groq free tier: ~6000 tokens/min input. We truncate transcript to be safe.
const MAX_TRANSCRIPT_CHARS = 12000;

const SAMPLE_TRANSCRIPT = `Marico Limited Q3FY26 Earnings Conference Call - January 27, 2026

Saugata Gupta (MD & CEO): Our demand conditions during the quarter remained stable. We continued to see building blocks for a gradual recovery in consumption, supported by moderating inflation, improved affordability following the recent GST rate rationalization, higher MSPs, and a healthy crop sowing season.

The India business demonstrated a sequential improvement in volume growth despite an elevated pricing environment. Revenue momentum remained strong, aided by calibrated pricing actions across core portfolios. More than 95% of the business gained or sustained market share and about 80% gained or sustained penetration on a MAT basis.

Parachute continued to demonstrate brand strength. Underlying volume growth after adjusting for ml-age reduction remained positive. With copra prices down by around 25% to 30% from peak levels, the brand will pass on the benefit to consumers in coming months.

Value-added hair oils delivered another strong quarter with accelerated market share gains. Our value share on MAT basis stands at an all-time high of nearly 30%. We remain confident of sustaining a double-digit growth trajectory in near-to-medium term.

The Foods portfolio performed broadly in line with expectations. Saffola Oats continued to gain market share. The portfolio is rapidly scaling up to ARR of INR 1,000 crore. Our focus has been on stabilization and strengthening profitability.

We announced strategic investment in 4700BC, India's leading premium gourmet snacking brand, clocking INR 140 crores ARR. We see tremendous potential for the brand to scale its ARR to 3x in the next three years.

Premium Personal Care portfolio comprising Serums, Male Grooming, and Skincare grew in double digits and is expected to exit the year at an ARR of INR 350+ crores. The Digital-First portfolio is expected to exit FY26 with an ARR of INR 1,000+ crores.

The international business continued to deliver robust and broad-based growth. Bangladesh led from the front. Vietnam and South Africa bounced back to deliver double-digit constant currency growth.

Pawan Agrawal (Group CFO): We are confident of delivering at least mid-teen growth in operating profit. We will strive for improving operating margin by about 150-200 basis points. Copra prices have corrected by 25%-30%. We are not taking immediate price correction. We will take one shot price correction in one go by March-April once we get firm handle on copra trajectory. Copra prices shot up more than 100% but we took only 60% price increase.`;

// ─── SYSTEM PROMPT ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a senior equity research analyst. Analyze the earnings call transcript and return ONLY valid JSON with no extra text.

Required JSON structure:
{
  "company": "Full company name",
  "ticker": "Stock ticker if mentioned else empty string",
  "period": "Quarter period e.g. Q3FY26",
  "call_date": "Date of call if mentioned else empty string",
  "tone": {
    "label": "One of: Optimistic | Cautiously Optimistic | Neutral | Cautious | Pessimistic",
    "rationale": "2 sentences citing specific language from transcript"
  },
  "confidence": {
    "level": "One of: High | Medium | Low",
    "rationale": "2 sentences explaining basis"
  },
  "key_quote": "Single most revealing verbatim quote under 25 words",
  "key_positives": [
    {"point": "Short headline", "detail": "1-2 sentences with specifics and numbers"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics and numbers"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics and numbers"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics and numbers"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics and numbers"}
  ],
  "key_concerns": [
    {"point": "Short headline", "detail": "1-2 sentences with specifics"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics"},
    {"point": "Short headline", "detail": "1-2 sentences with specifics"}
  ],
  "forward_guidance": {
    "revenue": "Exact guidance or Not explicitly guided",
    "margins": "Exact margin guidance or Not explicitly guided",
    "capex": "Capex plans or Not explicitly guided",
    "other": "Other forward-looking statements"
  },
  "capacity_utilization": "Details mentioned or Not discussed in this call",
  "growth_initiatives": [
    {"initiative": "Name", "detail": "Description scale and expected impact"},
    {"initiative": "Name", "detail": "Description scale and expected impact"},
    {"initiative": "Name", "detail": "Description scale and expected impact"}
  ],
  "analyst_note": "3 sentences: key takeaway, key risk, what to watch next quarter",
  "watch_list": ["item 1", "item 2", "item 3"]
}

Rules: Only use information explicitly in the transcript. Never invent. Use Not discussed in this call when absent.`;

// ─── PDF TEXT EXTRACTION ──────────────────────────────────────────────────────
async function extractPdfText(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map((item) => item.str).join(" ");
    fullText += pageText + "\n";
  }
  return fullText.trim();
}

// ─── GROQ CALL ────────────────────────────────────────────────────────────────
async function callGroq(transcriptText) {
  // Truncate to avoid token limit errors
  const truncated = transcriptText.length > MAX_TRANSCRIPT_CHARS
    ? transcriptText.slice(0, MAX_TRANSCRIPT_CHARS) + "\n\n[Transcript truncated for length]"
    : transcriptText;

  const res = await fetch(GROQ_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.1,
      max_tokens: 2000,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Analyze this earnings call transcript:\n\n${truncated}` },
      ],
      response_format: { type: "json_object" },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = err.error?.message || `API error ${res.status}`;
    if (msg.includes("token") || msg.includes("length")) {
      throw new Error("Transcript too long for API. The tool will auto-truncate — please try again.");
    }
    throw new Error(msg);
  }

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || "";
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("AI returned invalid JSON. Please try again — this is rare.");
  }
}

// ─── DESIGN TOKENS ───────────────────────────────────────────────────────────
const TONE_CONFIG = {
  "Optimistic":            { color: "#16a34a", bg: "#f0fdf4", border: "#bbf7d0", dot: "#22c55e" },
  "Cautiously Optimistic": { color: "#ca8a04", bg: "#fefce8", border: "#fde68a", dot: "#eab308" },
  "Neutral":               { color: "#4b5563", bg: "#f9fafb", border: "#e5e7eb", dot: "#9ca3af" },
  "Cautious":              { color: "#ea580c", bg: "#fff7ed", border: "#fed7aa", dot: "#f97316" },
  "Pessimistic":           { color: "#dc2626", bg: "#fef2f2", border: "#fecaca", dot: "#ef4444" },
};
const CONF_CONFIG = {
  "High":   { color: "#16a34a", bg: "#f0fdf4", border: "#bbf7d0", dot: "#22c55e" },
  "Medium": { color: "#ca8a04", bg: "#fefce8", border: "#fde68a", dot: "#eab308" },
  "Low":    { color: "#dc2626", bg: "#fef2f2", border: "#fecaca", dot: "#ef4444" },
};

// ─── SMALL UI COMPONENTS ─────────────────────────────────────────────────────
function Badge({ label, config }) {
  if (!config) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      padding: "4px 12px", borderRadius: 999,
      background: config.bg, border: `1px solid ${config.border}`,
      color: config.color, fontSize: 13, fontWeight: 700,
      fontFamily: "'DM Mono','Courier New',monospace", letterSpacing: 0.3,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: config.dot, display: "inline-block" }} />
      {label}
    </span>
  );
}

function SectionLabel({ children }) {
  return (
    <div style={{
      fontFamily: "'DM Mono','Courier New',monospace",
      fontSize: 10, letterSpacing: 3, color: "#9ca3af",
      textTransform: "uppercase", marginBottom: 14,
      paddingBottom: 8, borderBottom: "1px solid #f3f4f6",
    }}>
      {children}
    </div>
  );
}

function Card({ children, style = {} }) {
  return (
    <div style={{
      background: "#fff", border: "1px solid #e5e7eb",
      borderRadius: 10, padding: "20px 22px",
      boxShadow: "0 1px 3px rgba(0,0,0,0.04)", ...style,
    }}>
      {children}
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [file, setFile]           = useState(null);
  const [loading, setLoading]     = useState(false);
  const [result, setResult]       = useState(null);
  const [error, setError]         = useState("");
  const [dragOver, setDragOver]   = useState(false);
  const [progress, setProgress]   = useState("");
  const [copied, setCopied]       = useState(false);
  const [warning, setWarning]     = useState("");
  const fileRef = useRef();

  // Validate file before accepting
  const handleFile = useCallback((f) => {
    if (!f) return;
    setError(""); setWarning("");
    const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
    const isTxt = f.type === "text/plain" || f.name.toLowerCase().endsWith(".txt");
    if (!isPdf && !isTxt) {
      setError("Unsupported file. Please upload a PDF or TXT file.");
      return;
    }
    // Warn if file is very large
    if (f.size > 3 * 1024 * 1024) {
      setWarning("Large file detected. Only the first ~12,000 characters of text will be analyzed.");
    }
    setFile(f); setResult(null);
  }, []);

  const runAnalysis = async (textOverride = null) => {
    // Guard: API key check
    if (!GROQ_API_KEY) {
      setError("No API key found. Create a .env file with VITE_GROQ_API_KEY=your_key. See README.");
      return;
    }

    setLoading(true); setError(""); setResult(null); setWarning("");

    try {
      let text = textOverride;

      if (!text) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

        if (isPdf) {
          setProgress("Extracting text from PDF...");
          text = await extractPdfText(file);

          // Check if PDF had extractable text
          if (!text || text.replace(/\s/g, "").length < 200) {
            throw new Error(
              "This PDF appears to be a scanned image — text cannot be extracted from it automatically. " +
              "Please convert it to a text-based PDF or copy-paste the transcript into a .txt file and upload that instead."
            );
          }
        } else {
          // Plain text file
          setProgress("Reading file...");
          text = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(r.result);
            r.onerror = rej;
            r.readAsText(file);
          });
        }

        if (!text || text.trim().length < 100) {
          throw new Error("File appears to be empty or too short to analyze.");
        }

        // Warn if truncation will happen
        if (text.length > MAX_TRANSCRIPT_CHARS) {
          setWarning(`Transcript is long (${Math.round(text.length/1000)}k chars). Analyzing first ~12,000 characters.`);
        }
      }

      setProgress("Analyzing with Groq AI... (10–20 seconds)");
      const data = await callGroq(text);
      setResult(data);

    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false); setProgress("");
    }
  };

  const useSample = () => {
    if (!GROQ_API_KEY) {
      setError("No API key found. Create a .env file with VITE_GROQ_API_KEY=your_key. See README.");
      return;
    }
    setFile(null); setResult(null); setError(""); setWarning("");
    runAnalysis(SAMPLE_TRANSCRIPT);
  };

  const copyReport = () => {
    if (!result) return;
    const lines = [
      `EARNINGS CALL SUMMARY — ${result.company} ${result.period}`,
      `Date: ${result.call_date || "N/A"}`,
      "",
      `TONE: ${result.tone?.label}`,
      result.tone?.rationale,
      "",
      `CONFIDENCE: ${result.confidence?.level}`,
      result.confidence?.rationale,
      "",
      `KEY QUOTE: "${result.key_quote}"`,
      "",
      "KEY POSITIVES",
      ...(result.key_positives || []).map((p, i) => `${i + 1}. ${p.point}: ${p.detail}`),
      "",
      "KEY CONCERNS",
      ...(result.key_concerns || []).map((p, i) => `${i + 1}. ${p.point}: ${p.detail}`),
      "",
      "FORWARD GUIDANCE",
      `Revenue: ${result.forward_guidance?.revenue}`,
      `Margins: ${result.forward_guidance?.margins}`,
      `Capex: ${result.forward_guidance?.capex}`,
      `Other: ${result.forward_guidance?.other}`,
      "",
      "CAPACITY UTILIZATION",
      result.capacity_utilization,
      "",
      "GROWTH INITIATIVES",
      ...(result.growth_initiatives || []).map((g, i) => `${i + 1}. ${g.initiative}: ${g.detail}`),
      "",
      "ANALYST NOTE",
      result.analyst_note,
      "",
      "WATCH LIST",
      ...(result.watch_list || []).map((w, i) => `${i + 1}. ${w}`),
      "",
      "— Generated by Earnings Call Analyst",
    ];
    navigator.clipboard.writeText(lines.join("\n")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const toneConf  = TONE_CONFIG[result?.tone?.label];
  const confConf  = CONF_CONFIG[result?.confidence?.level];

  return (
    <div style={{ minHeight: "100vh", background: "#f8f7f4", fontFamily: "'Georgia','Times New Roman',serif" }}>

      {/* ── TOP BAR ── */}
      <div style={{ background: "#111827", borderBottom: "3px solid #1d4ed8" }}>
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 24px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 52 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 28, height: 28, background: "#1d4ed8", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span style={{ color: "#fff", fontSize: 13, fontWeight: "bold" }}>R</span>
            </div>
            <span style={{ color: "#f9fafb", fontFamily: "'DM Mono','Courier New',monospace", fontSize: 13, letterSpacing: 1 }}>
              Research<span style={{ color: "#3b82f6" }}>Portal</span>
            </span>
          </div>
          <span style={{ color: "#6b7280", fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, letterSpacing: 2 }}>
            EARNINGS CALL ANALYST
          </span>
        </div>
      </div>

      {/* ── HERO (upload screen only) ── */}
      {!result && (
        <div style={{ background: "#111827", paddingBottom: 48 }}>
          <div style={{ maxWidth: 980, margin: "0 auto", padding: "48px 24px 0" }}>
            <div style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, letterSpacing: 4, color: "#3b82f6", textTransform: "uppercase", marginBottom: 14 }}>
              Option B · Management Commentary Intelligence
            </div>
            <h1 style={{ margin: 0, fontSize: 36, fontWeight: "normal", color: "#f9fafb", lineHeight: 1.2 }}>
              Earnings Call<br />
              <span style={{ color: "#3b82f6" }}>Analyst</span>
            </h1>
            <p style={{ margin: "14px 0 0", color: "#9ca3af", fontSize: 15, maxWidth: 520, lineHeight: 1.6 }}>
              Upload an earnings call transcript. Get a structured analyst-grade summary — tone, guidance, risks, and growth initiatives — in seconds.
            </p>
          </div>
        </div>
      )}

      {/* ── UPLOAD PANEL ── */}
      {!result && (
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 24px" }}>
          <div style={{ marginTop: -24, background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 28, boxShadow: "0 4px 24px rgba(0,0,0,0.08)" }}>

            {/* Drop zone */}
            <div
              onClick={() => fileRef.current.click()}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]); }}
              style={{
                border: `2px dashed ${dragOver ? "#1d4ed8" : file ? "#16a34a" : "#d1d5db"}`,
                borderRadius: 8, padding: "36px 24px", textAlign: "center",
                cursor: "pointer", background: dragOver ? "#eff6ff" : file ? "#f0fdf4" : "#fafafa",
                transition: "all 0.15s", marginBottom: 16,
              }}
            >
              <input ref={fileRef} type="file" accept=".pdf,.txt"
                style={{ display: "none" }}
                onChange={(e) => handleFile(e.target.files[0])} />
              <div style={{ fontSize: 28, marginBottom: 10 }}>{file ? "✅" : "📂"}</div>
              {file ? (
                <>
                  <div style={{ color: "#16a34a", fontWeight: "bold", fontSize: 15 }}>{file.name}</div>
                  <div style={{ color: "#9ca3af", fontSize: 12, marginTop: 4 }}>
                    {(file.size / 1024).toFixed(0)} KB · Click to change
                  </div>
                </>
              ) : (
                <>
                  <div style={{ color: "#374151", fontSize: 15, marginBottom: 4 }}>Drop transcript here or click to browse</div>
                  <div style={{ color: "#9ca3af", fontSize: 13 }}>PDF (text-based) or TXT · Max recommended: 3 MB</div>
                </>
              )}
            </div>

            {/* Warning (non-blocking) */}
            {warning && !error && (
              <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "10px 14px", color: "#92400e", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
                ⚠ {warning}
              </div>
            )}

            {/* Error (blocking) */}
            {error && (
              <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, padding: "10px 14px", color: "#dc2626", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
                ⚠ {error}
              </div>
            )}

            {/* Buttons */}
            <div style={{ display: "flex", gap: 12 }}>
              <button
                onClick={() => runAnalysis()}
                disabled={!file || loading}
                style={{
                  flex: 1, padding: "13px",
                  background: file && !loading ? "#1d4ed8" : "#e5e7eb",
                  color: file && !loading ? "#fff" : "#9ca3af",
                  border: "none", borderRadius: 7, fontSize: 14,
                  fontFamily: "'DM Mono','Courier New',monospace", letterSpacing: 1,
                  cursor: file && !loading ? "pointer" : "not-allowed",
                }}
              >
                {loading ? `⟳  ${progress}` : "ANALYZE TRANSCRIPT →"}
              </button>
              <button
                onClick={useSample}
                disabled={loading}
                style={{
                  padding: "13px 20px", background: "#fff", color: "#374151",
                  border: "1px solid #d1d5db", borderRadius: 7, fontSize: 13,
                  fontFamily: "'DM Mono','Courier New',monospace", letterSpacing: 1,
                  cursor: loading ? "not-allowed" : "pointer",
                }}
              >
                {loading ? "..." : "TRY SAMPLE"}
              </button>
            </div>

            {/* API info */}
            <div style={{ marginTop: 14, padding: "10px 14px", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 6, fontSize: 12, color: "#4b5563", lineHeight: 1.5 }}>
              <strong style={{ color: "#16a34a" }}>Powered by Groq (Llama 3.3 70B)</strong> · Free · No credit card ·
              Key at <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" style={{ color: "#16a34a" }}>console.groq.com/keys</a>
              {!GROQ_API_KEY && (
                <span style={{ color: "#dc2626", marginLeft: 8 }}>
                  ⚠ No key found — add VITE_GROQ_API_KEY to .env file
                </span>
              )}
            </div>
          </div>

          {/* Feature cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginTop: 24, marginBottom: 48 }}>
            {[
              { icon: "📊", label: "Tone & Confidence", desc: "Sentiment with rationale" },
              { icon: "✅", label: "5 Positives / 5 Risks", desc: "Key points with evidence" },
              { icon: "🎯", label: "Forward Guidance", desc: "Revenue, margins, capex" },
              { icon: "🚀", label: "Growth Initiatives", desc: "New strategic bets" },
            ].map(({ icon, label, desc }) => (
              <div key={label} style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8, padding: "16px 14px" }}>
                <div style={{ fontSize: 22, marginBottom: 8 }}>{icon}</div>
                <div style={{ fontSize: 13, fontWeight: "bold", color: "#111827", marginBottom: 4 }}>{label}</div>
                <div style={{ fontSize: 12, color: "#9ca3af", lineHeight: 1.4 }}>{desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── RESULTS ── */}
      {result && (
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "32px 24px 60px" }}>

          {/* Action bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <button
              onClick={() => { setResult(null); setFile(null); setError(""); setWarning(""); }}
              style={{ background: "#fff", border: "1px solid #d1d5db", color: "#374151", padding: "7px 16px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}
            >
              ← New Analysis
            </button>
            <button
              onClick={copyReport}
              style={{ background: copied ? "#16a34a" : "#111827", border: "none", color: "#fff", padding: "7px 18px", borderRadius: 6, cursor: "pointer", fontSize: 13, fontFamily: "'DM Mono','Courier New',monospace", letterSpacing: 1, transition: "background 0.2s" }}
            >
              {copied ? "✓ COPIED!" : "COPY REPORT"}
            </button>
          </div>

          {/* Warning if truncated */}
          {warning && (
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "10px 14px", color: "#92400e", fontSize: 13, marginBottom: 16 }}>
              ⚠ {warning}
            </div>
          )}

          {/* Report header */}
          <div style={{ background: "#111827", borderRadius: 10, padding: "24px 28px", marginBottom: 20, position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: 0, right: 0, width: 200, height: "100%", background: "linear-gradient(to left, #1d4ed815, transparent)" }} />
            <div style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, letterSpacing: 3, color: "#3b82f6", textTransform: "uppercase", marginBottom: 10 }}>
              Earnings Call Intelligence Report
            </div>
            <h2 style={{ margin: 0, fontSize: 26, color: "#f9fafb", fontWeight: "normal" }}>{result.company}</h2>
            <div style={{ color: "#9ca3af", fontSize: 14, marginTop: 6, display: "flex", gap: 16, flexWrap: "wrap" }}>
              {result.period && <span>{result.period}</span>}
              {result.call_date && <span>· {result.call_date}</span>}
              {result.ticker && <span>· {result.ticker}</span>}
            </div>
            <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
              {toneConf && <Badge label={result.tone?.label} config={toneConf} />}
              {confConf && <Badge label={`${result.confidence?.level} Confidence`} config={confConf} />}
            </div>
          </div>

          {/* Key quote */}
          {result.key_quote && (
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderLeft: "4px solid #f59e0b", borderRadius: 8, padding: "16px 20px", marginBottom: 20 }}>
              <div style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, letterSpacing: 3, color: "#b45309", textTransform: "uppercase", marginBottom: 8 }}>
                Key Quote · Management
              </div>
              <blockquote style={{ margin: 0, fontSize: 15, color: "#92400e", fontStyle: "italic", lineHeight: 1.6 }}>
                "{result.key_quote}"
              </blockquote>
            </div>
          )}

          {/* Tone + Confidence */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
            <Card>
              <SectionLabel>Management Tone</SectionLabel>
              <div style={{ fontSize: 18, fontWeight: "bold", color: toneConf?.color || "#374151", marginBottom: 8 }}>{result.tone?.label}</div>
              <div style={{ fontSize: 13, color: "#6b7280", lineHeight: 1.6 }}>{result.tone?.rationale}</div>
            </Card>
            <Card>
              <SectionLabel>Analyst Confidence</SectionLabel>
              <div style={{ fontSize: 18, fontWeight: "bold", color: confConf?.color || "#374151", marginBottom: 8 }}>{result.confidence?.level}</div>
              <div style={{ fontSize: 13, color: "#6b7280", lineHeight: 1.6 }}>{result.confidence?.rationale}</div>
            </Card>
          </div>

          {/* Positives + Concerns */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
            <Card>
              <SectionLabel>Key Positives</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {(result.key_positives || []).map((item, i) => (
                  <div key={i} style={{ display: "flex", gap: 12 }}>
                    <div style={{ minWidth: 20, height: 20, background: "#dcfce7", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>
                      <span style={{ fontSize: 10, color: "#16a34a", fontWeight: "bold" }}>✓</span>
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: "bold", color: "#15803d", marginBottom: 2 }}>{item.point}</div>
                      <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>{item.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <SectionLabel>Key Concerns</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {(result.key_concerns || []).map((item, i) => (
                  <div key={i} style={{ display: "flex", gap: 12 }}>
                    <div style={{ minWidth: 20, height: 20, background: "#fee2e2", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>
                      <span style={{ fontSize: 10, color: "#dc2626", fontWeight: "bold" }}>!</span>
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: "bold", color: "#b91c1c", marginBottom: 2 }}>{item.point}</div>
                      <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>{item.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Forward Guidance */}
          <Card style={{ marginBottom: 20 }}>
            <SectionLabel>Forward Guidance</SectionLabel>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              {[
                { label: "Revenue",  val: result.forward_guidance?.revenue,  color: "#1d4ed8" },
                { label: "Margins",  val: result.forward_guidance?.margins,  color: "#7c3aed" },
                { label: "Capex",    val: result.forward_guidance?.capex,    color: "#0891b2" },
                { label: "Other",    val: result.forward_guidance?.other,    color: "#059669" },
              ].map(({ label, val, color }) => {
                const hasData = val && val !== "Not explicitly guided";
                return (
                  <div key={label} style={{ background: hasData ? "#f8fafc" : "#fafafa", border: `1px solid ${hasData ? "#e5e7eb" : "#f0f0f0"}`, borderRadius: 7, padding: "12px 14px" }}>
                    <div style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 9, letterSpacing: 2, color: hasData ? color : "#d1d5db", textTransform: "uppercase", marginBottom: 6 }}>{label}</div>
                    <div style={{ fontSize: 13, color: hasData ? "#374151" : "#d1d5db", lineHeight: 1.5, fontStyle: hasData ? "normal" : "italic" }}>{val || "Not explicitly guided"}</div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Capacity Utilization */}
          {result.capacity_utilization && result.capacity_utilization !== "Not discussed in this call" && (
            <Card style={{ marginBottom: 20 }}>
              <SectionLabel>Capacity Utilization</SectionLabel>
              <div style={{ fontSize: 14, color: "#374151", lineHeight: 1.7 }}>{result.capacity_utilization}</div>
            </Card>
          )}

          {/* Growth Initiatives */}
          {(result.growth_initiatives || []).length > 0 && (
            <Card style={{ marginBottom: 20 }}>
              <SectionLabel>Growth Initiatives</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {result.growth_initiatives.map((item, i) => (
                  <div key={i} style={{ display: "flex", gap: 14, padding: "12px 14px", background: "#f8f9ff", border: "1px solid #dbeafe", borderRadius: 8 }}>
                    <div style={{ minWidth: 28, height: 28, background: "#1d4ed8", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <span style={{ fontSize: 12, fontWeight: "bold", color: "#fff" }}>{i + 1}</span>
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: "bold", color: "#1d4ed8", marginBottom: 3 }}>{item.initiative}</div>
                      <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>{item.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Analyst Note + Watchlist */}
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16 }}>
            <div style={{ background: "#1e3a5f", border: "1px solid #1d4ed8", borderRadius: 10, padding: "20px 22px" }}>
              <div style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, letterSpacing: 3, color: "#60a5fa", textTransform: "uppercase", marginBottom: 10 }}>◆ Analyst Synthesis</div>
              <div style={{ fontSize: 14, color: "#bfdbfe", lineHeight: 1.8, fontStyle: "italic" }}>{result.analyst_note}</div>
            </div>
            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, padding: "20px 22px", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
              <SectionLabel>Watch List</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {(result.watch_list || []).map((w, i) => (
                  <div key={i} style={{ display: "flex", gap: 8, fontSize: 12, color: "#374151", lineHeight: 1.5 }}>
                    <span style={{ color: "#f59e0b", flexShrink: 0, fontWeight: "bold" }}>→</span>
                    {w}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div style={{ marginTop: 24, textAlign: "center" }}>
            <span style={{ fontFamily: "'DM Mono','Courier New',monospace", fontSize: 10, color: "#9ca3af", letterSpacing: 2 }}>
              AI-GENERATED SUMMARY · NOT INVESTMENT ADVICE · FOR RESEARCH USE ONLY
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
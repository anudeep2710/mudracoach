"use client";

import React, { useState, useCallback, useRef } from "react";
import { KeyRound, Globe2, CheckCircle2, Sparkles, Activity } from "lucide-react";
import { INDIAN_LANGUAGES, IndianLanguage } from "@/lib/languages";
import PoseStage, { PoseTelemetry } from "@/components/PoseStage";
import PrismBrainHud, { CoachPlan, PrismResult } from "@/components/PrismBrainHud";
import DocumentScannerCard from "@/components/DocumentScannerCard";

const SARVAM_PRODUCTS = [
  { id: "105b", label: "Sarvam 105B" },
  { id: "prism", label: "Sarvam Prism" },
  { id: "docai", label: "Document AI" },
  { id: "saaras", label: "Saaras v4" },
  { id: "bulbul", label: "Bulbul v4 Flash" },
  { id: "dictate", label: "Sarvam Dictate" },
  { id: "mayura", label: "Mayura v1" },
];

export default function HomePage() {
  const [language, setLanguage] = useState<IndianLanguage>(INDIAN_LANGUAGES[0]);
  const [exercise, setExercise] = useState<string>("Squat");
  const [byokKey, setByokKey] = useState<string>("");
  const [showKeyDrawer, setShowKeyDrawer] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<PoseTelemetry>({
    exercise: "Squat",
    kneeAngle: 92,
    backAngle: 76,
    shoulderSymmetry: 94,
    reps: 4,
    formStatus: "good",
  });

  const [prism, setPrism] = useState<PrismResult | null>(null);
  const [coach, setCoach] = useState<CoachPlan | null>(null);
  const [translatedReply, setTranslatedReply] = useState<string | null>(null);
  const [lastVoiceCue, setLastVoiceCue] = useState<string>(INDIAN_LANGUAGES[0].sampleSquatCue);
  const [lastTtsLatency, setLastTtsLatency] = useState<number | null>(null);

  const [docTitle, setDocTitle] = useState<string>("");
  const [docContext, setDocContext] = useState<string>("");
  const [dictatedLogs, setDictatedLogs] = useState<string[]>([]);
  const [parentsMessage, setParentsMessage] = useState<string | null>(null);

  const [activeProducts, setActiveProducts] = useState<Record<string, boolean>>({});
  const [isLoadingPrism, setIsLoadingPrism] = useState(false);
  const [isBusyVoice, setIsBusyVoice] = useState(false);
  const [isBusyDictate, setIsBusyDictate] = useState(false);
  const [isScanningDoc, setIsScanningDoc] = useState(false);
  const [isLoadingTranslate, setIsLoadingTranslate] = useState(false);
  const [isLoadingParents, setIsLoadingParents] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const markProductUsed = useCallback((id: string) => {
    setActiveProducts((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, []);

  const authHeaders = useCallback(
    (json = true): Record<string, string> => {
      const h: Record<string, string> = {};
      if (json) h["Content-Type"] = "application/json";
      if (byokKey.trim()) h["x-sarvam-key"] = byokKey.trim();
      return h;
    },
    [byokKey]
  );

  // Play audio from Bulbul v4 Flash (with graceful browser SpeechSynthesis fallback if API key is missing)
  const speakCue = useCallback(
    async (text: string, langCode: string) => {
      setLastVoiceCue(text);
      try {
        const res = await fetch("/api/sarvam/tts", {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({ text, languageCode: langCode }),
        });
        const data = await res.json();
        markProductUsed("bulbul");
        if (typeof data.latencyMs === "number") setLastTtsLatency(data.latencyMs);

        if (data.audioBase64) {
          const src = `data:audio/wav;base64,${data.audioBase64}`;
          if (audioRef.current) {
            audioRef.current.pause();
          }
          const audio = new Audio(src);
          audioRef.current = audio;
          await audio.play().catch(() => {});
          return;
        }

        // Browser speech fallback when running without an API key
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = langCode;
          window.speechSynthesis.speak(utter);
        }
      } catch {
        // Ignore playback errors in headless environments
      }
    },
    [authHeaders, markProductUsed]
  );

  // Fire Sarvam Prism (~44ms) + Sarvam 105B + Bulbul v4 Flash
  const runPrismAndCoach = useCallback(
    async (
      override?: Partial<PoseTelemetry>,
      autoSpeak = true,
      userNote = ""
    ) => {
      const snap: PoseTelemetry = { ...telemetry, ...override, exercise: override?.exercise || exercise };
      setIsLoadingPrism(true);
      setTranslatedReply(null);

      try {
        const prismRes = await fetch("/api/sarvam/prism", {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({
            exercise: snap.exercise,
            kneeAngle: snap.kneeAngle,
            backAngle: snap.backAngle,
            shoulderSymmetry: snap.shoulderSymmetry,
            userNote,
            documentContext: docContext,
          }),
        });
        const prismData: PrismResult = await prismRes.json();
        setPrism(prismData);
        markProductUsed("prism");

        const chatRes = await fetch("/api/sarvam/chat", {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({
            message:
              userNote ||
              (snap.formStatus === "drift"
                ? `My ${snap.exercise} form drifted (knee ${snap.kneeAngle} deg, back ${snap.backAngle} deg). Give a sharp correction and an Indian recovery protein tip.`
                : `I just completed rep ${snap.reps} of ${snap.exercise} with clean alignment (knee ${snap.kneeAngle} deg, back ${snap.backAngle} deg). Reinforce and suggest a quick Indian recovery tip.`),
            languageCode: language.code,
            exercise: snap.exercise,
            poseContext: `Knee ${snap.kneeAngle}°, Back ${snap.backAngle}°, Symmetry ${snap.shoulderSymmetry}%, Prism Action: ${prismData.recommendedAction}, Injury Risk: ${Math.round(prismData.injuryRiskProb * 100)}%`,
            documentContext: docContext,
          }),
        });
        const chatData: CoachPlan = await chatRes.json();
        setCoach(chatData);
        markProductUsed("105b");

        const cueText =
          chatData.voiceCue ||
          (snap.formStatus === "drift" ? language.sampleSquatCue : language.sampleGoodCue);

        if (autoSpeak && cueText) {
          await speakCue(cueText, language.code);
        }
      } catch (err) {
        setStatusBanner(err instanceof Error ? err.message : "Error reaching Sarvam API");
      } finally {
        setIsLoadingPrism(false);
      }
    },
    [telemetry, exercise, authHeaders, docContext, language, markProductUsed, speakCue]
  );

  // Saaras v4 Hands-Free Audio Upload
  const handleVoiceCommand = useCallback(
    async (audioBlob: Blob) => {
      setIsBusyVoice(true);
      setStatusBanner("Transcribing codemix voice with Saaras v4...");
      try {
        const fd = new FormData();
        fd.append("file", audioBlob, "command.webm");
        fd.append("language_code", language.code);

        const res = await fetch("/api/sarvam/stt", {
          method: "POST",
          headers: authHeaders(false),
          body: fd,
        });
        const data = await res.json();
        markProductUsed("saaras");
        const transcript = data.transcript || language.sampleVoiceCommand;
        setStatusBanner(`Saaras v4 heard: "${transcript}"`);
        await runPrismAndCoach({ formStatus: "drift" }, true, transcript);
      } finally {
        setIsBusyVoice(false);
      }
    },
    [authHeaders, language, markProductUsed, runPrismAndCoach]
  );

  // Quick 1-click voice phrase simulation (triggers Prism + 105B + Bulbul)
  const handleQuickVoicePhrase = useCallback(
    async (phrase: string) => {
      setIsBusyVoice(true);
      markProductUsed("saaras");
      setStatusBanner(`Voice command (${language.name}): "${phrase}"`);
      try {
        await runPrismAndCoach({ formStatus: "drift" }, true, phrase);
      } finally {
        setIsBusyVoice(false);
      }
    },
    [language.name, markProductUsed, runPrismAndCoach]
  );

  // Sarvam Dictate Clean Recovery & Meal Log
  const handleDictateLog = useCallback(
    async (audioBlob: Blob) => {
      setIsBusyDictate(true);
      try {
        const fd = new FormData();
        fd.append("file", audioBlob, "recovery.webm");
        const res = await fetch("/api/sarvam/dictate", {
          method: "POST",
          headers: authHeaders(false),
          body: fd,
        });
        const data = await res.json();
        markProductUsed("dictate");
        if (data.cleanText) {
          setDictatedLogs((prev) => [data.cleanText, ...prev]);
          setStatusBanner("Recovery & meal log cleaned via Sarvam Dictate.");
        }
      } finally {
        setIsBusyDictate(false);
      }
    },
    [authHeaders, markProductUsed]
  );

  // Document AI Upload / Sample Preset
  const handleUploadDocument = useCallback(
    async (file: File) => {
      setIsScanningDoc(true);
      setStatusBanner(`Parsing ${file.name} with Sarvam Document AI (Vision)...`);
      try {
        const fd = new FormData();
        fd.append("file", file, file.name);
        const res = await fetch("/api/sarvam/document", {
          method: "POST",
          headers: authHeaders(false),
          body: fd,
        });
        const data = await res.json();
        markProductUsed("docai");
        if (data.extractedText) {
          setDocTitle(data.title || file.name);
          setDocContext(data.extractedText);
          setStatusBanner(`Document AI parsed ${file.name} — constraints synced to Prism + 105B!`);
          await runPrismAndCoach({}, true, `I uploaded my health/food document: ${data.extractedText.slice(0, 400)}`);
        } else if (data.error) {
          setStatusBanner(data.error);
        }
      } finally {
        setIsScanningDoc(false);
      }
    },
    [authHeaders, markProductUsed, runPrismAndCoach]
  );

  const handleLoadSampleDoc = useCallback(
    async (sampleType: "blood_report" | "food_label") => {
      setIsScanningDoc(true);
      try {
        const fd = new FormData();
        fd.append("sampleType", sampleType);
        const res = await fetch("/api/sarvam/document", {
          method: "POST",
          headers: authHeaders(false),
          body: fd,
        });
        const data = await res.json();
        markProductUsed("docai");
        setDocTitle(data.title);
        setDocContext(data.extractedText);
        setStatusBanner(`Loaded ${data.title} — updating Prism risk & 105B diet plan...`);
        await runPrismAndCoach(
          {},
          true,
          `Analyze these scanned Indian lab/food values and adapt my ${exercise} + ghar-ka-khana swap: ${data.extractedText}`
        );
      } finally {
        setIsScanningDoc(false);
      }
    },
    [authHeaders, exercise, markProductUsed, runPrismAndCoach]
  );

  // Mayura v1 Translation into any of the 10 Indian languages + Bulbul Read Aloud
  const handleTranslateAndSpeak = useCallback(
    async (targetLang: IndianLanguage = language) => {
      const sourceText =
        coach?.reply ||
        "Keep your knees aligned behind your toes, brace your core, and after your set eat 100g paneer with moong dal for 26g natural protein.";
      setIsLoadingTranslate(true);
      try {
        const res = await fetch("/api/sarvam/translate", {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({
            text: sourceText,
            sourceLanguageCode: "en-IN",
            targetLanguageCode: targetLang.code,
          }),
        });
        const data = await res.json();
        markProductUsed("mayura");
        const out = data.translatedText || targetLang.sampleSquatCue;
        setTranslatedReply(out);
        await speakCue(out, targetLang.code);
      } finally {
        setIsLoadingTranslate(false);
      }
    },
    [authHeaders, coach?.reply, language, markProductUsed, speakCue]
  );

  // Language switcher (auto-updates cue & Mayura translation)
  const handleLanguageChange = (code: string) => {
    const nextLang = INDIAN_LANGUAGES.find((l) => l.code === code) ?? INDIAN_LANGUAGES[0];
    setLanguage(nextLang);
    setLastVoiceCue(nextLang.sampleSquatCue);
    setTranslatedReply(null);
  };

  // Parents' Daily Walk Check-In (105B + Bulbul v4 Flash)
  const handleParentsCheckIn = useCallback(async () => {
    setIsLoadingParents(true);
    try {
      const res = await fetch("/api/sarvam/chat", {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          mode: "parents",
          languageCode: language.code,
          message: `Greet an older Indian parent warmly in ${language.name}, encourage a gentle 15-minute morning/evening walk, remind them to drink water, and ask how their knees feel today.`,
        }),
      });
      const data = await res.json();
      markProductUsed("105b");
      const msg = data.reply || language.sampleGoodCue;
      setParentsMessage(msg);
      await speakCue(msg, language.code);
    } finally {
      setIsLoadingParents(false);
    }
  }, [authHeaders, language, markProductUsed, speakCue]);

  const activeCount = Object.values(activeProducts).filter(Boolean).length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070b14]/90 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center shadow-lg shadow-orange-500/20">
              <Activity className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white">MudraCoach</h1>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30">
                  Resolution 02 · Hit the Gym
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Real-Time AI Biomechanics, Indian Lab/Food Scanner &amp; 10-Language Voice Coach
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 10 Indian Languages Selector */}
            <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5">
              <Globe2 className="w-4 h-4 text-orange-400" />
              <select
                value={language.code}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
                aria-label="Select Indian Language"
              >
                {INDIAN_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code} className="bg-slate-900 text-white">
                    {l.nativeName} ({l.name})
                  </option>
                ))}
              </select>
            </div>

            {/* Optional BYOK Drawer Toggle */}
            <button
              onClick={() => setShowKeyDrawer((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                byokKey
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {byokKey ? "BYOK Key Active" : "API Key (BYOK)"}
            </button>
          </div>
        </div>

        {/* Optional BYOK Input Drawer */}
        {showKeyDrawer && (
          <div className="border-t border-slate-800 bg-slate-950/95 px-4 py-2.5">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-300">
                Optional: Paste your Sarvam Indus API key here (stays in browser memory only) — or configure{" "}
                <code className="text-orange-300">SARVAM_API_KEY</code> in <code className="text-orange-300">.env.local</code>.
              </span>
              <input
                type="password"
                value={byokKey}
                onChange={(e) => setByokKey(e.target.value)}
                placeholder="sk_sarvam_..."
                className="w-72 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>
        )}

        {/* Live 7-Product Sarvam Stack Strip */}
        <div className="border-t border-slate-800/70 bg-slate-950/70 px-4 py-1.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400 font-semibold mr-1 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-orange-400" />
                Sarvam Stack ({activeCount}/7 fired):
              </span>
              {SARVAM_PRODUCTS.map((p) => {
                const used = !!activeProducts[p.id];
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition ${
                      used
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold"
                        : "bg-slate-900 border-slate-800 text-slate-400"
                    }`}
                  >
                    {used && <CheckCircle2 className="w-3 h-3" />}
                    {p.label}
                  </span>
                );
              })}
            </div>
            <span className="text-slate-400 font-mono">10 Indian Languages Supported</span>
          </div>
        </div>
      </header>

      {/* Live Status Toast */}
      {statusBanner && (
        <div className="max-w-7xl w-full mx-auto px-4 pt-3">
          <div className="rounded-xl bg-slate-900/90 border border-slate-700 px-3.5 py-2 text-xs text-slate-200 flex items-center justify-between">
            <span>{statusBanner}</span>
            <button onClick={() => setStatusBanner(null)} className="text-slate-400 hover:text-white text-xs ml-4">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Column Studio Workspace */}
      <main className="max-w-7xl w-full mx-auto px-4 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
        {/* Left 7 Columns: Live Pose Stage + Voice Controls */}
        <section className="lg:col-span-7">
          <PoseStage
            language={language}
            exercise={exercise}
            onExerciseChange={(ex) => {
              setExercise(ex);
              setTelemetry((prev) => ({ ...prev, exercise: ex }));
            }}
            telemetry={telemetry}
            onTelemetryChange={setTelemetry}
            onTriggerFormCheck={runPrismAndCoach}
            onVoiceCommand={handleVoiceCommand}
            onQuickVoicePhrase={handleQuickVoicePhrase}
            onDictateLog={handleDictateLog}
            lastVoiceCue={lastVoiceCue}
            lastTtsLatency={lastTtsLatency}
            onReplayCue={() => speakCue(lastVoiceCue || language.sampleSquatCue, language.code)}
            isBusyVoice={isBusyVoice}
            isBusyDictate={isBusyDictate}
            dictatedLogs={dictatedLogs}
          />
        </section>

        {/* Right 5 Columns: Live Sarvam Prism Brain HUD + Document AI Lab/Food Scanner */}
        <section className="lg:col-span-5 flex flex-col gap-4">
          <PrismBrainHud
            prism={prism}
            coach={coach}
            language={language}
            translatedReply={translatedReply}
            isLoadingPrism={isLoadingPrism}
            isLoadingTranslate={isLoadingTranslate}
            onRunPrism={() => runPrismAndCoach({}, true)}
            onTranslateAndSpeak={() => handleTranslateAndSpeak(language)}
          />
          <DocumentScannerCard
            language={language}
            docContext={docContext}
            docTitle={docTitle}
            isScanning={isScanningDoc}
            onUploadFile={handleUploadDocument}
            onLoadSample={handleLoadSampleDoc}
            onTriggerParentsCheckIn={handleParentsCheckIn}
            parentsMessage={parentsMessage}
            isLoadingParents={isLoadingParents}
          />
        </section>
      </main>

      <footer className="border-t border-slate-800/70 py-3 px-4 text-center text-[11px] text-slate-500">
        Built for the <strong>Sarvam AI Year-End Hackathon 2026</strong> (Resolution 02: Hit the Gym) · Powered by{" "}
        <span className="text-slate-300">
          Sarvam 105B · Sarvam Prism · Document AI · Saaras v4 · Bulbul v4 Flash · Dictate · Mayura v1
        </span>
      </footer>
    </div>
  );
}

// Which of the browser's own voices can read a language. Many computers have none for Indian languages:
// Chrome on Windows then "speaks" the text in silence, without reporting any error.

interface VoiceLike {
  lang: string;
}

/** The browser's voice for this language, or null when it has none. "hi_IN", "hi-IN" and "hi" all match Hindi. */
export function voiceForLanguage<V extends VoiceLike>(voices: readonly V[], languageCode: string): V | null {
  // Odia is "od" at Sarvam and "or" in browsers.
  const norm = (code: string) => code.toLowerCase().replace("_", "-").replace(/^od(?=-|$)/, "or");
  const wanted = norm(languageCode);
  const base = wanted.split("-")[0];
  return voices.find((v) => norm(v.lang) === wanted) ?? voices.find((v) => norm(v.lang).split("-")[0] === base) ?? null;
}

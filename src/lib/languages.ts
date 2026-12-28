export interface IndianLanguage {
  code: string;
  name: string;
  nativeName: string;
  speakerV4: string;
  speakerV3: string;
  sampleVoiceCommand: string;
  sampleSquatCue: string;
  sampleGoodCue: string;
  samplePostureCue: string;
}

// The 10 Indian languages, and English (India) last, that MudraCoach supports across Saaras (STT), Bulbul (TTS), Mayura (translate),
// Dictate and Sarvam 105B. `nativeName` and the three cue phrases are in native script;
// `sampleVoiceCommand` is deliberately romanized code-mix, the way people actually speak to the app.
// `speakerV3` must be a valid bulbul:v3 speaker: it is the fallback voice when bulbul:v4-flash is rejected.
export const INDIAN_LANGUAGES: IndianLanguage[] = [
  {
    code: "hi-IN",
    name: "Hindi",
    nativeName: "हिन्दी",
    speakerV4: "kavya_hi_conversational",
    speakerV3: "shubh",
    sampleVoiceCommand: "Right knee mein thoda dard ho raha hai, easy option batao",
    sampleSquatCue: "घुटने थोड़े पीछे रखो, कमर सीधी रखो.",
    sampleGoodCue: "बहुत बढ़िया. एकदम सही फॉर्म, ऐसे ही जारी रखो.",
    samplePostureCue: "कंधे सीधे करो, गर्दन को थोड़ा ऊपर रखो।",
  },
  {
    code: "ta-IN",
    name: "Tamil",
    nativeName: "தமிழ்",
    speakerV4: "simran_en_customer",
    speakerV3: "ritu",
    sampleVoiceCommand: "Enakku mutti valikkudhu, easy workout sollunga",
    sampleSquatCue: "முழங்கால்களை பின்னால் வைத்து முதுகை நேராக வையுங்கள்.",
    sampleGoodCue: "மிக அருமை. சரியான நிலை, தொடருங்கள்.",
    samplePostureCue: "தோள்களை நேராக வைத்து கழுத்தை உயர்த்துங்கள்.",
  },
  {
    code: "te-IN",
    name: "Telugu",
    nativeName: "తెలుగు",
    speakerV4: "simran_en_customer",
    speakerV3: "ritu",
    sampleVoiceCommand: "Naaku knee pain ga undi, sulabhamaina exercise cheppandi",
    sampleSquatCue: "మోకాళ్లను కొంచెం వెనక్కి ఉంచి, వీపును నిటారుగా ఉంచండి.",
    sampleGoodCue: "చాలా బాగుంది. పర్ఫెక్ట్ ఫామ్, ఇలాగే కొనసాగించండి.",
    samplePostureCue: "భుజాలను నిటారుగా ఉంచి మెడను పైకి ఎత్తండి.",
  },
  {
    code: "bn-IN",
    name: "Bengali",
    nativeName: "বাংলা",
    speakerV4: "simran_en_customer",
    speakerV3: "shubh",
    sampleVoiceCommand: "Amar hatute byatha korche, sohoj exercise bolo",
    sampleSquatCue: "হাঁটু একটু পেছনে রাখুন, পিঠ সোজা রাখুন.",
    sampleGoodCue: "দারুণ. একদম সঠিক ফর্ম, চালিয়ে যান.",
    samplePostureCue: "কাঁধ সোজা করুন এবং ঘাড় একটু উপরে রাখুন।",
  },
  {
    code: "kn-IN",
    name: "Kannada",
    nativeName: "ಕನ್ನಡ",
    speakerV4: "simran_en_customer",
    speakerV3: "ritu",
    sampleVoiceCommand: "Nanna mandi novu ide, sulabhada vyayama heli",
    sampleSquatCue: "ಮೊಣಕಾಲುಗಳನ್ನು ಸ್ವಲ್ಪ ಹಿಂದಕ್ಕೆ ಇಡಿ, ಬೆನ್ನು ನೇರವಾಗಿರಲಿ.",
    sampleGoodCue: "ಅದ್ಭುತ. ಸರಿಯಾದ ಭಂಗಿ, ಹೀಗೆ ಮುಂದುವರಿಸಿ.",
    samplePostureCue: "ಭುಜಗಳನ್ನು ನೇರವಾಗಿಟ್ಟು ಕುತ್ತಿಗೆಯನ್ನು ಎತ್ತಿ.",
  },
  {
    code: "ml-IN",
    name: "Malayalam",
    nativeName: "മലയാളം",
    speakerV4: "simran_en_customer",
    speakerV3: "ritu",
    sampleVoiceCommand: "Ente muttinu vedana undu, eluppamulla exercise parayu",
    sampleSquatCue: "കാൽമുട്ടുകൾ അല്പം പിന്നിൽ വയ്ക്കൂ, നട്ടെല്ല് നിവർത്തി പിടിക്കൂ.",
    sampleGoodCue: "വളരെ നന്ന്. കൃത്യമായ ഫോം, തുടരൂ.",
    samplePostureCue: "തോളുകൾ നിവർത്തി കഴുത്ത് നേരെയാക്കൂ.",
  },
  {
    code: "mr-IN",
    name: "Marathi",
    nativeName: "मराठी",
    speakerV4: "kavya_hi_conversational",
    speakerV3: "shubh",
    sampleVoiceCommand: "Mazha gudgha dukhat aahe, sopa vyayam sang",
    sampleSquatCue: "गुडघे थोडे मागे ठेवा, पाठ सरळ ठेवा.",
    sampleGoodCue: "खूप छान. अगदी बरोबर फॉर्म, सुरू ठेवा.",
    samplePostureCue: "खांदे सरळ करा आणि मान थोडी वर ठेवा.",
  },
  {
    code: "gu-IN",
    name: "Gujarati",
    nativeName: "ગુજરાતી",
    speakerV4: "kavya_hi_conversational",
    speakerV3: "shubh",
    sampleVoiceCommand: "Mare ghutan ma dukhavo che, saral kasrat kaho",
    sampleSquatCue: "ઘૂંટણ થોડા પાછળ રાખો, કમર સીધી રાખો.",
    sampleGoodCue: "ખૂબ સરસ. એકદમ સાચું ફોર્મ, ચાલુ રાખો.",
    samplePostureCue: "ખભા સીધા કરો અને ગરદન થોડી ઉપર રાખો.",
  },
  {
    code: "pa-IN",
    name: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    speakerV4: "kavya_hi_conversational",
    speakerV3: "shubh",
    sampleVoiceCommand: "Mere gode vich dard hai, asaan exercise dasso",
    sampleSquatCue: "ਗੋਡੇ ਥੋੜ੍ਹੇ ਪਿੱਛੇ ਰੱਖੋ, ਕਮਰ ਸਿੱਧੀ ਰੱਖੋ.",
    sampleGoodCue: "ਬਹੁਤ ਵਧੀਆ. ਬਿਲਕੁਲ ਸਹੀ ਫਾਰਮ, ਜਾਰੀ ਰੱਖੋ.",
    samplePostureCue: "ਮੋਢੇ ਸਿੱਧੇ ਕਰੋ ਅਤੇ ਗਰਦਨ ਥੋੜ੍ਹੀ ਉੱਪਰ ਰੱਖੋ।",
  },
  {
    code: "od-IN",
    name: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    speakerV4: "simran_en_customer",
    speakerV3: "shubh",
    sampleVoiceCommand: "Mora aanthu daraja heuchi, sahaja byayama kuha",
    sampleSquatCue: "ଆଣ୍ଠୁକୁ ଟିକେ ପଛରେ ରଖନ୍ତୁ, ପିଠି ସିଧା ରଖନ୍ତୁ.",
    sampleGoodCue: "ବହୁତ ବଢ଼ିଆ. ଠିକ୍ ଫର୍ମ, ଜାରି ରଖନ୍ତୁ.",
    samplePostureCue: "କାନ୍ଧ ସିଧା କରନ୍ତୁ ଏବଂ ବେକ ଟିକେ ଉପରକୁ ରଖନ୍ତୁ।",
  },
  {
    code: "en-IN",
    name: "English",
    nativeName: "English",
    speakerV4: "simran_en_customer",
    speakerV3: "ritu",
    sampleVoiceCommand: "My right knee hurts a little, give me an easier option",
    sampleSquatCue: "Keep your knees a little further back and your back straight.",
    sampleGoodCue: "Very good. Your form is right, keep going like this.",
    samplePostureCue: "Straighten your shoulders and lift your neck a little.",
  },
];

export const DEFAULT_LANGUAGE_CODE = "hi-IN";

export const SUPPORTED_LANGUAGE_CODES: readonly string[] = INDIAN_LANGUAGES.map((l) => l.code);

export function isSupportedLanguage(code: string): boolean {
  return SUPPORTED_LANGUAGE_CODES.includes(code);
}

/** English needs no translation: the coach's words are written in it. */
export const isEnglish = (code: string): boolean => code === "en-IN";

/** Unknown or missing codes fall back to Hindi. */
export function getLanguageByCode(code: string): IndianLanguage {
  return INDIAN_LANGUAGES.find((l) => l.code === code) ?? INDIAN_LANGUAGES[0];
}

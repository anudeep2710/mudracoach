import { isEnglish } from "@/lib/languages";
import { BAND_WORDS, KEPT_ENGLISH, UI_ENGLISH, type UiKey } from "@/lib/uiText";

// Used by scripts/make-ui-text.mjs and the tests only, not by the app.

/** What Sarvam is asked to translate where the short English label alone would be read wrongly. "te-IN/key" wins over "key". */
const ASK: Record<string, string> = {
  good_form: "Correct posture",
  body_not_visible: "You are not visible",
  get_in_position: "Get ready",
  turn_side_on: "Turn sideways",
  squat_too_deep: "Do not go too deep",
  squat_knee_protect: "Do not bend so much",
  squat_back_rounding: "Lift your chest",
  pushup_hips_sagging: "Lift your waist",
  pushup_hips_piking: "Lower your waist",
  pushup_hands_position: "Hands below shoulders",
  pushup_shoulder_depth: "Do not go too deep",
  surya_plank_sagging: "Tighten stomach",
  surya_fold_bend_knees: "Bend knees slightly",
  surya_knee_too_deep: "Do not bend so much",
  surya_arms_bent: "Keep arms straight",
  head_out_of_line: "Keep head straight",
  desk_neck_forward: "Keep your head back",
  desk_slouching: "Sit up straight",
  desk_shoulders_uneven: "Keep shoulders level",
  desk_head_turned: "Look straight ahead",
  desk_head_tilted: "Keep head straight",
  band_starting: "Camera starting",
  band_rest: "Take rest",
  reps: "Count",
  seconds_held: "Seconds",
  saving_set: "Please wait",
  skip_rest: "End the break",
  form: "Posture",
  wait: "Please wait",
  send: "Send it",
  ask_save_one: "You did this exercise one time. Save it before you stop?",
  ask_save_reps: "You did this exercise {n} times. Save it before you stop?",
  ask_save_hold: "Your time is {n} seconds. Save it before you stop?",
  stop_without_saving: "Stop without saving",
  target_reps: "Target count",
  target_hold: "Target time",
  off: "Turned off",
  setup_step_side: "Turn so that the camera sees you from the side. Keep your whole body in the picture, from head to feet.",
  speak_title: "Speak to your coach",
  speak_listening: "I am listening. Tap to send.",
  speak_about: "Say where it hurts, or ask for an easier exercise.",
  more: "More options",
  injury_title: "Injured or painful joints",
  injury_none: "None of these",
  injury_ask: "Tell us which joints hurt. If no joint hurts, choose the first answer.",
  joint_lower_back: "Lower part of the back",
  home_no_equipment: "At home, without equipment",
  home_basic_equipment: "At home, with basic equipment",
  outdoor_park: "In an open place outside",
  improve_mobility: "Improve posture and movement",
  rehab_recovery: "Recover from an injury",
  tough_love: "Clear and direct",
  energetic: "Full of energy",
  eggetarian: "Vegetarian food and eggs",
  vegan: "No meat, eggs or milk",
  open_spotter: "Open your coach",
  reset: "Start again",
  speak: "Speak",
  setting_title: "Where you exercise",
  more_about: "Training plan, posture check, rest timer, your week and last report",
  report_ai_read: "The AI read this report. Compare the numbers and units with your original report, and discuss the results with your doctor.",
  report_some_misread: "Some values may have been read wrongly. Take a clearer photo, or compare them with the printed report.",
  report_misread: "This may have been read wrongly. Check the printed report.",
  report_unread_one: "One result could not be read. Check the printed report.",
  report_unread: "{n} results could not be read. Check the printed report.",
  report_hidden: "Suggestions are not shown for this scan, because several values may have been read wrongly.",
  "te-IN/surya_plank_sagging": "Keep stomach tight",
  "te-IN/surya_fold_bend_knees": "Bend your knees",
  "hi-IN/squat_knee_protect": "Bend a little less",
  "hi-IN/surya_knee_too_deep": "Bend a little less",
  "te-IN/squat_knee_protect": "Bend a little less",
  "te-IN/surya_knee_too_deep": "Bend a little less",
  "ta-IN/joint_left_knee": "Left side knee",
  "ta-IN/joint_lower_back": "Lower part of the back",
  "ta-IN/reps": "Total count",
  "ta-IN/form": "Body posture",
  "ta-IN/turn_side_on": "Please turn sideways",
  "bn-IN/turn_side_on": "Please turn sideways",
  "bn-IN/setup_phone": "How to set up the phone",
  "bn-IN/camera_missing": "No camera was found on this device.",
  "bn-IN/setup_step_place": "Place your phone or laptop at the height of your knee, two to three metres away from you.",
  "kn-IN/good_form": "Good posture",
  "kn-IN/squat_back_rounding": "Raise the chest",
  "kn-IN/pushup_hips_sagging": "Move your waist up",
  "kn-IN/head_out_of_line": "Hold your head straight",
  "kn-IN/desk_head_tilted": "Hold your head straight",
  "kn-IN/joint_right_knee": "Knee of the right leg",
  "kn-IN/joint_left_knee": "Knee of the left leg",
  "kn-IN/setup_step_place": "Place your phone or laptop at the height of your knee, two to three metres away from you.",
  "ml-IN/pushup_hips_sagging": "Lift your hips",
  "ml-IN/pushup_hips_piking": "Lower your hips",
  "ml-IN/surya_arms_bent": "Keep your hands straight",
  "ml-IN/surya_plank_sagging": "Pull your stomach in",
  "ml-IN/surya_fold_bend_knees": "Bend your knees",
  "ml-IN/squat_knee_protect": "Reduce the bend",
  "ml-IN/surya_knee_too_deep": "Reduce the bend",
  "ml-IN/setup_step_side": "Turn so that the camera sees you from the side. Keep your whole body in the picture, from head to feet.",
  "ml-IN/setup_phone": "How to set up the phone",
  "ml-IN/setup_camera": "How to set up the camera",
  "ml-IN/joint_lower_back": "Lower part of the spine",
  "ml-IN/send": "Send",
  "mr-IN/pushup_hips_sagging": "Raise your waist up",
  "mr-IN/pushup_hands_position": "Keep your hands below your shoulders",
  "mr-IN/desk_hand_raised": "Put your hand down",
  "mr-IN/squat_knee_protect": "Reduce the bend",
  "mr-IN/surya_knee_too_deep": "Reduce the bend",
  "mr-IN/reps": "Total count",
  "mr-IN/speak": "Speak",
  "mr-IN/save_and_stop": "Save it and stop",
  "mr-IN/injury_none": "Nothing from these",
  "mr-IN/report_ai_read": "This report was read by AI. Compare the numbers and units with your original report, and discuss the results with your doctor.",
  "gu-IN/setting_title": "Where do you exercise?",
  "gu-IN/save_and_stop": "Save it, then stop",
  "gu-IN/surya_plank_sagging": "Pull your stomach in",
  "pa-IN/turn_side_on": "Please turn sideways",
  "pa-IN/squat_knee_protect": "Bend a little less",
  "pa-IN/surya_knee_too_deep": "Bend a little less",
  "pa-IN/pushup_hips_piking": "Lower your waist a little",
  "pa-IN/pushup_hands_position": "Both hands below the shoulders",
  "pa-IN/desk_looking_up": "Lower your face a little",
  "pa-IN/band_starting": "The camera is starting",
  "pa-IN/ask_save_one": "This exercise was done one time. Save it before you stop?",
  "pa-IN/ask_save_reps": "Count: {n}. Save it before you stop?",
  "pa-IN/ask_save_hold": "You held for {n} seconds. Save it before you stop?",
  "pa-IN/target_reps": "Target number",
  "pa-IN/open_spotter": "Open the coach",
  "od-IN/pushup_hips_sagging": "Move your waist up",
  "od-IN/pushup_hips_piking": "Move your waist down",
  "od-IN/desk_looking_up": "Lower your face a little",
  "od-IN/joint_right_knee": "Knee of the right leg",
  "od-IN/joint_left_knee": "Knee of the left leg",
  "od-IN/surya_fold_bend_knees": "Bend your knees a little",
  "od-IN/surya_plank_sagging": "Pull your stomach in",
  "ta-IN/desk_shoulders_uneven": "Shoulders level",
  "hi-IN/speak": "Please speak",
  "ml-IN/speak": "Say",
  "ml-IN/reset": "Reset",
  "te-IN/report_unread": "We could not read {n} results. Check the printed report.",
  "bn-IN/report_unread": "We could not read {n} results. Check the printed report.",
  "ml-IN/camera_in_use": "Another app is using the camera.",
  "ta-IN/good_form": "You are doing it correctly",
  "ml-IN/good_form": "You are doing it correctly",
  "ml-IN/form": "Body position",
  "ta-IN/squat_knee_protect": "Reduce the bend",
  "ta-IN/surya_knee_too_deep": "Reduce the bend",
  "od-IN/squat_knee_protect": "Reduce the bend",
  "od-IN/surya_knee_too_deep": "Reduce the bend",
  "bn-IN/squat_knee_protect": "Reduce the bend",
  "bn-IN/surya_knee_too_deep": "Reduce the bend",
  "mr-IN/surya_plank_sagging": "Pull your stomach in",
  "ml-IN/joint_wrists": "Wrist joint",
  "te-IN/pushup_hips_piking": "Lower your hips",
  "od-IN/speak": "Please speak",
};
export const askFor = (key: UiKey, code: string): string => ASK[`${code}/${key}`] ?? ASK[key] ?? UI_ENGLISH[key];

const SCRIPT: Record<string, string> = {
  "hi-IN": "Devanagari", "mr-IN": "Devanagari", "ta-IN": "Tamil", "te-IN": "Telugu", "bn-IN": "Bengali",
  "kn-IN": "Kannada", "ml-IN": "Malayalam", "gu-IN": "Gujarati", "pa-IN": "Gurmukhi", "od-IN": "Oriya",
};
const BAND_MAX = 22;
/** Characters as a reader counts them: in these scripts one of them is often two or three code points. */
const visible = (text: string) => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].length;

/** What is wrong with a translation, or null when it can be shown. */
export function textProblem(key: UiKey, code: string, text: string | undefined): string | null {
  if (!text?.trim()) return "missing";
  const own = new RegExp(`\\p{Script=${SCRIPT[code]}}`, "u");
  const holes = (s: string) => s.split("{n}").length - 1;
  if (holes(text) !== holes(UI_ENGLISH[key])) return "number lost";
  const words = text.replace("{n}", "").replace(/\b(Sarvam|Groq|AI)\b/g, "");
  if (!own.test(words)) return "not in its own script";
  const stray = [...words].find((c) => /[\p{L}\p{M}]/u.test(c) && !own.test(c) && !/[\p{Script=Common}\p{Script=Inherited}]/u.test(c));
  if (stray) return `letter of another script: ${stray}`;
  if ((key in BAND_WORDS || key.startsWith("band_")) && visible(text) > BAND_MAX) return `${visible(text)} characters, the band holds ${BAND_MAX}`;
  return null;
}

/** Every line that is missing, out of date or unfit, except those kept in English on purpose. English itself needs none. */
export function uiTextProblems(
  codes: readonly string[],
  list: Record<string, Record<string, string>>,
  from: Record<string, Record<string, string>>
): { code: string; key: UiKey; problem: string }[] {
  return codes.filter((code) => !isEnglish(code)).flatMap((code) =>
    (Object.keys(UI_ENGLISH) as UiKey[]).flatMap((key) => {
      if (KEPT_ENGLISH[`${code}/${key}`]) return [];
      const problem = from[code]?.[key] !== askFor(key, code) ? "missing or changed" : textProblem(key, code, list[code]?.[key]);
      return problem ? [{ code, key, problem }] : [];
    })
  );
}

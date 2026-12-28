import type { CueKey } from "@/lib/pose/rules";
import { UI_TEXT } from "@/lib/uiTextList";

/** Each cue in at most three words, for the colour band. The full sentence stays below it in the user's language. */
export const BAND_WORDS: Record<CueKey, string> = {
  good_form: "Good form",
  body_not_visible: "Cannot see you",
  get_in_position: "Get in position",
  turn_side_on: "Turn side-on",
  squat_too_deep: "Not so deep",
  squat_knee_protect: "Shallower squat",
  squat_back_rounding: "Chest up",
  pushup_hips_sagging: "Lift your hips",
  pushup_hips_piking: "Lower your hips",
  pushup_hands_position: "Hands under shoulders",
  pushup_shoulder_depth: "Not so low",
  surya_plank_sagging: "Hold your core",
  surya_fold_bend_knees: "Bend knees slightly",
  surya_knee_too_deep: "Bend knee less",
  surya_arms_bent: "Arms straight up",
  head_out_of_line: "Head in line",
  desk_neck_forward: "Head back",
  desk_slouching: "Sit tall",
  desk_shoulders_uneven: "Level your shoulders",
  desk_hand_raised: "Lower your hand",
  desk_looking_up: "Lower your chin",
  desk_looking_down: "Lift your head",
  desk_head_turned: "Face forward",
  desk_head_tilted: "Head straight",
  desk_leaning_side: "Sit straight",
};

/**
 * The words on the screen, in English. `scripts/make-ui-text.mjs` has Sarvam translate them into
 * `uiTextList.ts`; run it again after a change here. `{n}` stands for a number.
 */
export const UI_ENGLISH = {
  ...BAND_WORDS,
  band_starting: "Starting camera",
  band_rest: "Rest",

  // Camera screen
  reps: "Reps",
  seconds_held: "Seconds held",
  save_set: "Save set",
  saving_set: "Saving set",
  skip_rest: "Skip rest",
  form: "Form",
  wait: "Wait",
  reset: "Reset",
  speak: "Speak",
  send: "Send",
  stop_camera: "Stop camera",
  ask_save_one: "Save 1 rep before you stop?",
  ask_save_reps: "Save {n} reps before you stop?",
  ask_save_hold: "Save your {n}s hold before you stop?",
  save_and_stop: "Save and stop",
  keep_going: "Keep going",
  stop_without_saving: "Stop without saving",

  // Home screen
  start_camera: "Start camera",
  target_reps: "Target reps",
  target_hold: "Target hold",
  off: "Off",
  setup_phone: "Set up my phone",
  setup_camera: "Set up my camera",
  setup_step_place: "Prop your phone or laptop at about knee height, two to three metres away.",
  setup_step_side: "Turn side-on, with your whole body from head to feet in the frame.",
  setup_step_light: "Use a well-lit spot and keep other people out of the frame.",
  todays_target: "Today's target",
  speak_title: "Speak to your spotter",
  speak_listening: "Listening, tap to send",
  speak_about: "Say where it hurts or ask for an easier swap",
  more: "More",
  more_about: "Coaching plan, form check, rest timer, your week and last report",

  // Camera errors
  camera_denied: "Camera permission was denied. Allow camera access and try again.",
  camera_missing: "No matching camera was found on this device.",
  camera_in_use: "The camera is in use by another app.",
  camera_failed: "The camera or pose model could not be started.",
  try_again: "Try again",

  // Set-up, step 2
  injury_title: "Injured or sore joints",
  injury_none: "None",
  injury_ask: "Choose the joints that hurt, or None.",
  joint_right_knee: "Right knee",
  joint_left_knee: "Left knee",
  joint_lower_back: "Lower back",
  joint_shoulders: "Shoulders",
  joint_wrists: "Wrists",
  joint_neck: "Neck",
  use_defaults: "Use defaults for the rest",
  setting_title: "Where you train",
  local_gym: "Gym",
  home_no_equipment: "Home, no equipment",
  home_basic_equipment: "Home, basic equipment",
  outdoor_park: "Outdoors",
  goal_title: "Primary goal",
  build_strength: "Build strength",
  lose_fat: "Fat loss",
  improve_mobility: "Fix posture and mobility",
  rehab_recovery: "Injury rehab",
  tone_title: "Coaching style",
  supportive: "Encouraging",
  tough_love: "Direct",
  calm: "Calm",
  energetic: "Upbeat",
  diet_title: "Food preferences",
  veg: "Vegetarian",
  eggetarian: "Vegetarian with eggs",
  non_veg: "Non-vegetarian",
  vegan: "Vegan",
  jain: "Jain",
  open_spotter: "Open Spotter",

  // Report safety lines
  report_ai_read: "AI read this report. Check values and units against your original report and discuss results with your doctor.",
  report_some_misread: "Some values look misread. Take a clearer photo, or check these against the paper.",
  report_misread: "Looks misread: check the paper",
  report_unread_one: "We could not read 1 result. Check the paper.",
  report_unread: "We could not read {n} results. Check the paper.",
  report_hidden: "Suggestions are hidden for this scan, because several values look misread.",
} as const satisfies Record<string, string>;

export type UiKey = keyof typeof UI_ENGLISH;

/** Lines kept in English because the translation changed the meaning: "te-IN/key" and the reason. */
export const KEPT_ENGLISH: Record<string, string> = {
  "ml-IN/pushup_hips_piking": "came back as a place name or as half an hour",
  "pa-IN/pushup_hips_piking": "came back as reduce the waist, and as bend your knees",
  "od-IN/squat_knee_protect": "came back as make the bent part small",
  "od-IN/surya_knee_too_deep": "came back as make the bent part small",
  "ta-IN/joint_lower_back": "came back as the spine",
  "ta-IN/form": "came back as body language",
};

const translated = (key: UiKey, languageCode: string): string | undefined =>
  KEPT_ENGLISH[`${languageCode}/${key}`] ? undefined : UI_TEXT[languageCode]?.[key] || undefined;

/** True when `t` returns the chosen language and not the English fallback. */
export const hasText = (key: UiKey, languageCode: string): boolean => translated(key, languageCode) !== undefined;

/** The words for `key` in the user's language, or in English when there is no translation. */
export function t(key: UiKey, languageCode: string, n?: number): string {
  const text = translated(key, languageCode) ?? UI_ENGLISH[key];
  return n === undefined ? text : text.replace("{n}", String(n));
}

const CAMERA_ERRORS: UiKey[] = ["camera_denied", "camera_missing", "camera_in_use", "camera_failed"];

/** The key of one of the camera messages of usePoseEngine, or null for any other text. */
export const cameraErrorKey = (message: string): UiKey | null => CAMERA_ERRORS.find((key) => UI_ENGLISH[key] === message) ?? null;

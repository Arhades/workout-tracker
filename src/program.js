// DEFAULT program (Gym PPL × Arnold hybrid + Calisthenics + Climbing).
// This file holds the *defaults* only — the user's custom day list and per-day
// exercise lists are persisted in IndexedDB (see db.js getProgram / saveDay).
//
// `key` is a STABLE slug — it is the join key for the export schema and all
// history/progression lookups. Never rename a key; existing data joins on it.
//
// Exercise fields:
//   key, name, muscle, tracking ('weighted' | 'bodyweight' | 'isometric'),
//   sets, rir, rest (seconds), unilateral, toFailure, optional, note

const U = true // unilateral — imbalance protocol (log L & R separately)

export const SUPPORTED_KINDS = ['lifting', 'calisthenics', 'climbing']

export const KIND_LABEL = {
  lifting: 'Gym',
  calisthenics: 'Calisthenics',
  climbing: 'Climbing',
}

export const DAY_TYPES = [
  'Push',
  'Pull',
  'Legs',
  'Chest & Back',
  'Arms & Shoulders',
  'Calisthenics',
  'Bouldering',
]

export const DEFAULT_PROGRAM = {
  Push: {
    kind: 'lifting',
    weekday: 'Mon',
    exercises: [
      { key: 'overhead_press_db', name: 'Seated Dumbbell Shoulder Press', muscle: 'Shoulders', tracking: 'weighted', sets: 3, rir: '1–2', rest: 300, note: 'Top compound — done fresh (shoulder priority)' },
      { key: 'incline_db_press', name: 'Incline Dumbbell Bench Press', muscle: 'Upper Chest', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'lateral_raise', name: 'Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U, note: 'Imbalance protocol — side delts (left to failure first)' },
      { key: 'rope_pushdown', name: 'Tricep Rope Pushdowns', muscle: 'Triceps', tracking: 'weighted', sets: 3, rir: '1', rest: 180 },
    ],
  },
  Pull: {
    kind: 'lifting',
    weekday: 'Tue',
    exercises: [
      { key: 'single_arm_db_row', name: 'Single-Arm Dumbbell Row', muscle: 'Back', tracking: 'weighted', sets: 3, rir: '1–2', rest: 300, unilateral: U, note: 'Left side first (imbalance)' },
      { key: 'rear_delt_pull_sa', name: 'Rear Delt Cable Flys', muscle: 'Rear Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U, note: 'Imbalance protocol — rear delts (left to failure first)' },
      { key: 'seated_incline_db_curl', name: 'Seated Incline Dumbbell Curls', muscle: 'Biceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
    ],
  },
  Legs: {
    kind: 'lifting',
    weekday: 'Wed',
    exercises: [
      { key: 'squat', name: 'Squat', muscle: 'Quads', tracking: 'weighted', sets: 3, rir: '1–2', rest: 300, note: 'Heavy — primary lift (wakes up the CNS)' },
      { key: 'rdl', name: 'Romanian Deadlift', muscle: 'Posterior Chain', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240, note: 'Hinge — performed second, while core is still fresh' },
      { key: 'bulgarian_split_squat', name: 'Bulgarian Split Squat', muscle: 'Quads/Glutes', tracking: 'weighted', sets: 2, rir: '2', rest: 300, unilateral: U, note: 'Unilateral — helps the leg-side imbalance' },
      { key: 'leg_extension', name: 'Leg Extension', muscle: 'Quads', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'leg_curl', name: 'Leg Curl', muscle: 'Hamstrings', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'lateral_raise', name: 'Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U, note: 'Imbalance protocol — side delts' },
    ],
  },
  'Chest & Back': {
    kind: 'lifting',
    weekday: 'Thu',
    exercises: [
      { key: 'pull_ups', name: 'Weighted Pull-Ups', muscle: 'Lats', tracking: 'bodyweight', sets: 3, rir: '1', rest: 240, note: 'V-taper — add load (+kg) or log plain BW' },
      { key: 'lat_pulldown', name: 'Lat Pulldown', muscle: 'Lats', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'straight_arm_pulldown', name: 'Straight-Arm Lat Pullover', muscle: 'Lats', tracking: 'weighted', sets: 3, rir: '0', rest: 240 },
      { key: 'chest_fly', name: 'Pec Deck / Chest Flys', muscle: 'Chest', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240, note: 'Spares front delts for Day 5' },
    ],
  },
  'Arms & Shoulders': {
    kind: 'lifting',
    weekday: 'Fri',
    exercises: [
      { key: 'db_shoulder_press', name: 'Standing Overhead Press (DB)', muscle: 'Shoulders', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240, note: 'Front delts recovered since Day 1' },
      { key: 'lateral_raise', name: 'Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U, note: 'Imbalance protocol — side delts' },
      { key: 'seated_incline_db_curl', name: 'Seated Incline Dumbbell Curls', muscle: 'Biceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'reverse_db_curl', name: 'Reverse DB Curls', muscle: 'Forearms/Biceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
      { key: 'overhead_tricep_ext', name: 'Overhead Tricep Extension', muscle: 'Triceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
    ],
  },
  Calisthenics: {
    kind: 'calisthenics',
    exercises: [
      { key: 'handstand', name: 'Handstand Hold', muscle: 'Shoulders', tracking: 'isometric', sets: 3, rir: '—', rest: 120, note: 'Wall or freestanding — log seconds held' },
      { key: 'l_sit', name: 'L-Sit Hold', muscle: 'Core', tracking: 'isometric', sets: 3, rir: '—', rest: 120 },
      { key: 'tuck_planche', name: 'Tuck Planche Hold', muscle: 'Shoulders', tracking: 'isometric', sets: 3, rir: '—', rest: 120 },
      { key: 'pull_up', name: 'Pull-ups', muscle: 'Lats', tracking: 'bodyweight', sets: 3, rir: '1', rest: 180 },
      { key: 'dips', name: 'Dips', muscle: 'Triceps', tracking: 'bodyweight', sets: 3, rir: '1', rest: 180 },
    ],
  },
  // Kept named 'Bouldering' so existing logged 'Bouldering' sessions stay linked.
  Bouldering: {
    kind: 'climbing',
    weekday: 'Sat',
    exercises: [],
  },
}

export const PROGRAM = DEFAULT_PROGRAM

// Warm-up checklist shown as a collapsible bar on Gym & Calisthenics sessions.
export const WARMUP_ITEMS = [
  'Rotator cuff: internal + external rotation (2–3 sets each)',
  '5 min handstand practice',
]
export const WARMUP = WARMUP_ITEMS.join(' · ')

// Climbing constants & helpers.
export const CLIMBING_STYLES = ['bouldering', 'lead', 'board']
export const CLIMBING_STYLE_LABEL = {
  bouldering: 'Bouldering',
  lead: 'Lead / TR',
  board: 'Board',
}
export const V_GRADES = ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10']

// Extract highest numeric V-grade from a climbing session object (`sends` or
// legacy `grades` / `gradesText`). Returns number (e.g. 5 for V5) or null.
export function parseMaxVGrade(climbing) {
  if (!climbing) return null
  let best = null
  const consider = (n) => {
    if (Number.isFinite(n) && (best === null || n > best)) best = n
  }
  if (Array.isArray(climbing.sends)) {
    for (const s of climbing.sends) {
      const m = String(s?.grade || '').match(/V\s*(\d+)/i)
      if (m) consider(Number(m[1]))
    }
  }
  const text = String(climbing.gradesText || climbing.grades || '')
  const re = /V\s*(\d+)/gi
  let match
  while ((match = re.exec(text)) !== null) consider(Number(match[1]))
  return best
}

// Known tracking-mode classification for migrating/reading legacy records.
const ISO_KEYS = new Set([
  'handstand', 'l_sit', 'tuck_planche', 'front_lever_tuck', 'dead_hang', 'hollow_body_hold',
])
const BW_KEYS = new Set([
  'pull_up', 'pull_ups', 'dips', 'muscle_up', 'hanging_leg_raise', 'archer_push_up', 'pistol_squat',
])

export function inferTracking(ex) {
  if (ex?.tracking === 'weighted' || ex?.tracking === 'bodyweight' || ex?.tracking === 'isometric') {
    return ex.tracking
  }
  const key = String(ex?.key || '').toLowerCase()
  const name = String(ex?.name || '').toLowerCase()
  if (ISO_KEYS.has(key) || /\b(hold|hang|plank|lever|planche)\b/.test(name)) return 'isometric'
  if (BW_KEYS.has(key)) return 'bodyweight'
  return 'weighted'
}

export function exercisesFor(dayType) {
  return PROGRAM[dayType]?.exercises ?? []
}

// ---- Exercise library -------------------------------------------------------
const LIBRARY_EXTRA = [
  { key: 'db_lateral_raise', name: 'Dumbbell Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U },
  { key: 'cable_lateral_raise', name: 'Cable Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 240, unilateral: U },
  { key: 'machine_lateral_raise', name: 'Machine Lateral Raise', muscle: 'Side Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 180 },
  { key: 'face_pull', name: 'Face Pull', muscle: 'Rear Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 180 },
  { key: 'reverse_pec_deck', name: 'Reverse Pec Deck', muscle: 'Rear Delts', tracking: 'weighted', sets: 3, rir: '0', rest: 180 },
  { key: 'chest_supported_row', name: 'Chest-Supported Row', muscle: 'Back', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'cable_row', name: 'Seated Cable Row', muscle: 'Back', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'db_bench_press', name: 'Dumbbell Bench Press', muscle: 'Chest', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'incline_machine_press', name: 'Incline Machine Press', muscle: 'Upper Chest', tracking: 'weighted', sets: 3, rir: '1', rest: 240 },
  { key: 'hack_squat', name: 'Hack Squat', muscle: 'Quads', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'leg_press', name: 'Leg Press', muscle: 'Quads', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'seated_leg_curl', name: 'Seated Leg Curl', muscle: 'Hamstrings', tracking: 'weighted', sets: 3, rir: '1–2', rest: 180 },
  { key: 'hip_thrust', name: 'Hip Thrust', muscle: 'Posterior Chain', tracking: 'weighted', sets: 3, rir: '1–2', rest: 240 },
  { key: 'cable_curl', name: 'Cable Curl', muscle: 'Biceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 180 },
  { key: 'hammer_curl', name: 'Hammer Curl', muscle: 'Forearms/Biceps', tracking: 'weighted', sets: 3, rir: '1–2', rest: 180 },
  { key: 'cable_crunch', name: 'Cable Crunch', muscle: 'Core', tracking: 'weighted', sets: 3, rir: '—', rest: 120 },
  { key: 'ab_wheel', name: 'Ab Wheel Rollout', muscle: 'Core', tracking: 'bodyweight', sets: 3, rir: '—', rest: 120 },
  // Calisthenics & climbing-friendly movements
  { key: 'muscle_up', name: 'Muscle-Up', muscle: 'Lats', tracking: 'bodyweight', sets: 3, rir: '1–2', rest: 240 },
  { key: 'front_lever_tuck', name: 'Front Lever Tuck', muscle: 'Lats', tracking: 'isometric', sets: 3, rir: '—', rest: 150 },
  { key: 'dead_hang', name: 'Dead Hang', muscle: 'Forearms/Grip', tracking: 'isometric', sets: 3, rir: '—', rest: 120 },
  { key: 'hanging_leg_raise', name: 'Hanging Leg Raise', muscle: 'Core', tracking: 'bodyweight', sets: 3, rir: '1–2', rest: 120 },
  { key: 'archer_push_up', name: 'Archer Push-Up', muscle: 'Chest', tracking: 'bodyweight', sets: 3, rir: '1–2', rest: 180, unilateral: U },
  { key: 'pistol_squat', name: 'Pistol Squat', muscle: 'Quads/Glutes', tracking: 'bodyweight', sets: 3, rir: '1–2', rest: 180, unilateral: U },
  { key: 'hollow_body_hold', name: 'Hollow Body Hold', muscle: 'Core', tracking: 'isometric', sets: 3, rir: '—', rest: 90 },
]

export const EXERCISE_LIBRARY = (() => {
  const seen = {}
  const out = []
  for (const day of Object.values(DEFAULT_PROGRAM)) {
    for (const ex of day.exercises) {
      if (!seen[ex.key]) { seen[ex.key] = 1; out.push({ ...ex, tracking: inferTracking(ex) }) }
    }
  }
  for (const ex of LIBRARY_EXTRA) {
    if (!seen[ex.key]) { seen[ex.key] = 1; out.push({ ...ex, tracking: inferTracking(ex) }) }
  }
  return out.sort((a, b) => a.muscle.localeCompare(b.muscle) || a.name.localeCompare(b.name))
})()

export const EXERCISE_INDEX = (() => {
  const idx = {}
  for (const ex of EXERCISE_LIBRARY) idx[ex.key] = ex
  return idx
})()

// Offline, rule-based exercise suggester for lifting days. NOT AI — honest
// simple heuristics that work with zero signal.

import { EXERCISE_INDEX, EXERCISE_LIBRARY, DEFAULT_PROGRAM } from './program.js'

const PRIORITY_MUSCLES = ['Side Delts', 'Lats', 'Rear Delts']
const STALE_DAYS = 6

function daysSince(iso, today) {
  const a = new Date(iso + 'T12:00:00'), b = new Date(today + 'T12:00:00')
  return Math.round((b - a) / 86400000)
}

function altsFor(muscle, n) {
  return EXERCISE_LIBRARY.filter((e) => e.muscle === muscle).slice(0, n).map((e) => e.name)
}

export function buildSuggestions({ dayType, exercises, sessions, sets, today }) {
  const def = DEFAULT_PROGRAM[dayType]
  if (!def || def.kind !== 'lifting') return []

  const out = []
  const dateById = Object.fromEntries(sessions.map((s) => [s.id, s.date]))

  const muscleByKey = {}
  for (const k in EXERCISE_INDEX) muscleByKey[k] = EXERCISE_INDEX[k].muscle
  for (const ex of exercises) muscleByKey[ex.key] = ex.muscle

  const lastByMuscle = {}
  for (const s of sets) {
    if (s.reps == null) continue
    const m = muscleByKey[s.exerciseKey]; if (!m) continue
    const d = dateById[s.sessionId]; if (!d) continue
    if (!lastByMuscle[m] || d > lastByMuscle[m]) lastByMuscle[m] = d
  }

  for (const m of PRIORITY_MUSCLES) {
    const last = lastByMuscle[m]
    const dd = last ? daysSince(last, today) : Infinity
    if (dd >= STALE_DAYS) {
      const alts = altsFor(m, 3)
      out.push({
        text: last ? `${m} not trained in ${dd} days (priority muscle).`
                   : `${m} has no logged sets yet (priority muscle).`,
        sub: alts.length ? `Options: ${alts.join(', ')}` : '',
      })
    }
  }

  const have = new Set(exercises.map((e) => e.muscle))
  for (const m of [...new Set(def.exercises.map((e) => e.muscle))]) {
    if (!have.has(m)) {
      const alts = altsFor(m, 2)
      out.push({
        text: `${m} is in your default ${dayType} day but missing today.`,
        sub: alts.length ? `Add e.g. ${alts.join(' or ')}` : '',
      })
    }
  }

  return out
}

// Builds a clean Markdown summary of a Gym, Calisthenics, or Climbing session
// to paste into any AI chatbot for critique. No API key or network required.

import { PROGRAM, CLIMBING_STYLE_LABEL, inferTracking } from './program.js'

const PREAMBLE =
  'You are an expert strength, hypertrophy, calisthenics, and climbing coach. ' +
  'Critique the session below: exercise selection, volume & intensity balance, ' +
  'grip/fatigue management, and left/right imbalance progress. Give 2–3 concrete ' +
  'adjustments for next session. Athlete context: hypertrophy focus prioritising ' +
  'side delts & lats; correcting a left/right imbalance (weaker LEFT side trained ' +
  "first to failure, RIGHT capped to the left's rep count so the gap closes)."

function fmtSet(x, tracking) {
  let s
  if (tracking === 'isometric') {
    s = `${x.reps}s`
  } else if (tracking === 'bodyweight') {
    const add = x.weight != null && x.weight !== 0 ? `BW+${x.weight}` : 'BW'
    s = `${add}×${x.reps}`
  } else {
    const w = x.weight == null ? 'BW' : `${x.weight}`
    s = `${w}×${x.reps}`
  }
  if (x.rir != null && x.rir !== '') s += ` @RIR${x.rir}`
  if (x.isDropSet) s += ' (drop)'
  return s
}

function liftsMarkdown(sets, meta) {
  const trackingByKey = {}
  for (const ex of meta?.exercises || []) trackingByKey[ex.key] = inferTracking(ex)

  const order = [], map = {}
  for (const s of sets) {
    if (s.reps == null) continue
    if (!map[s.exerciseKey]) {
      const tracking = trackingByKey[s.exerciseKey] || inferTracking({ key: s.exerciseKey, name: s.exerciseName })
      map[s.exerciseKey] = { name: s.exerciseName, tracking, L: [], R: [], B: [] }
      order.push(s.exerciseKey)
    }
    map[s.exerciseKey][s.side || 'B'].push(s)
  }
  if (!order.length) return ''
  const lines = ['## Exercises']
  for (const k of order) {
    const g = map[k]
    const byIdx = (a, b) => a.setIndex - b.setIndex
    if (g.L.length || g.R.length) {
      lines.push(`### ${g.name} (unilateral L/R)`)
      lines.push(`- L: ${g.L.sort(byIdx).map((x) => fmtSet(x, g.tracking)).join(', ') || '—'}`)
      lines.push(`- R: ${g.R.sort(byIdx).map((x) => fmtSet(x, g.tracking)).join(', ') || '—'}`)
    } else {
      lines.push(`### ${g.name}${g.tracking === 'isometric' ? ' (hold)' : g.tracking === 'bodyweight' ? ' (BW)' : ''}`)
      lines.push(`- ${g.B.sort(byIdx).map((x) => fmtSet(x, g.tracking)).join(', ')}`)
    }
  }
  return lines.join('\n')
}

function climbingMarkdown(c) {
  if (!c) return ''
  const lines = ['## Climbing session']
  const styleLabel = CLIMBING_STYLE_LABEL[c.style] || c.style || 'Bouldering'
  lines.push(`Style: ${styleLabel}`)
  if (c.minutes) lines.push(`Time: ${c.minutes} min`)
  if (Array.isArray(c.sends) && c.sends.length) {
    const formatted = c.sends.map((s) => `${s.grade}${s.count > 1 ? ` ×${s.count}` : ''}${s.flash ? ' (flash)' : ''}`).join(', ')
    lines.push(`Sends: ${formatted}`)
  }
  const gt = c.gradesText || c.grades
  if (gt) lines.push(`Other grades: ${gt}`)
  if (c.gripFatigue != null) lines.push(`Grip / finger fatigue: ${c.gripFatigue}/5`)
  if (c.notes) lines.push(`Notes: ${c.notes}`)
  return lines.join('\n')
}

export function sessionMarkdown({ session, sets = [], readiness = null, meta = null }) {
  const dm = meta || PROGRAM[session.dayType] || {}
  const wd = dm.weekday ? ` (${dm.weekday})` : ''
  const parts = [`# Coaching request — ${session.dayType}${wd} · ${session.date}`, '', PREAMBLE]

  if (readiness) {
    parts.push(`## Readiness (this date)\nReadiness ${readiness.readiness}/10 · Soreness ${readiness.soreness}/10 · Sleep ${readiness.sleep_hours ?? '—'}h`)
  }

  const climbing = session.climbing || session.bouldering || null
  if (dm.kind === 'climbing' || dm.climbing || climbing) parts.push(climbingMarkdown(climbing))
  else parts.push(liftsMarkdown(sets, dm))

  if (session.notes) parts.push(`## Notes\n${session.notes}`)
  return parts.filter(Boolean).join('\n\n').trim() + '\n'
}

import { el, clear, mount, copyToClipboard, fmtDate } from '../dom.js'
import * as db from '../db.js'
import {
  WARMUP_ITEMS, KIND_LABEL, CLIMBING_STYLES, CLIMBING_STYLE_LABEL,
  V_GRADES, inferTracking,
} from '../program.js'
import { createRestTimer } from '../components/timer.js'
import { icon } from '../components/icons.js'
import { buildSuggestions } from '../recommend.js'
import { sessionMarkdown } from '../aiReport.js'
import { weeklyLoad, kindByDayMap } from '../load.js'
import { deloadStatus } from '../deload.js'

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const defaultDayFor = (dateStr, days) => {
  const wd = WEEKDAY_NAMES[new Date(dateStr + 'T12:00:00').getDay()]
  return (days.find((d) => d.weekday === wd) || days[0])?.name || ''
}

const SYNONYM = { one: 'single', 1: 'single', db: 'dumbbell', bb: 'barbell', ohp: 'overhead' }
const normTokens = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').filter(Boolean).map((t) => SYNONYM[t] || t)
function libMatches(query, lib, max = 6) {
  const q = normTokens(query)
  if (!q.length) return []
  const out = []
  for (const e of lib) {
    const hay = normTokens(e.name + ' ' + (e.muscle || ''))
    if (q.every((t) => hay.some((h) => h.startsWith(t) || t.startsWith(h)))) out.push(e)
    if (out.length >= max) break
  }
  return out
}

function fmtPrevSet(s, tracking) {
  if (!s || s.reps == null) return ''
  if (tracking === 'isometric') return `${s.reps}s`
  if (tracking === 'bodyweight') return `${s.weight ? `BW+${s.weight}` : 'BW'}×${s.reps}`
  return `${s.weight ?? 0}×${s.reps}`
}

export async function TrainView(ctx) {
  const pending = ctx.consumePendingSession?.()
  let date = pending?.date || db.todayISO()
  let dayType = pending?.dayType || null
  const extraRows = {}
  let editing = false
  let warmupOpen = false
  const warmupChecked = new Set()
  let alertOpen = false
  let alertDismissed = false
  let flashMode = false
  let library = []
  let templateExercises = []
  let tempExercises = []
  let latestMeta = null
  let latestSession = null
  let latestHasDefault = false
  let latestCustomised = false
  const timer = createRestTimer(ctx.timerHost)
  const root = el('div')

  let creating = null
  async function ensureSession(isClimbing = false) {
    const existing = (await db.all('sessions')).find((s) => s.date === date && s.dayType === dayType)
    if (existing) return existing.id
    if (creating) return creating
    creating = (async () => {
      const again = (await db.all('sessions')).find((s) => s.date === date && s.dayType === dayType)
      if (again) return again.id
      return db.add('sessions', {
        date,
        dayType,
        notes: '',
        climbing: isClimbing ? { style: 'bouldering', minutes: '', sends: [], gradesText: '', gripFatigue: null, notes: '' } : null,
      })
    })()
    const id = await creating
    creating = null
    return id
  }

  function scheduleRefresh() {
    setTimeout(() => {
      const a = document.activeElement
      if (root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return
      refresh()
    }, 0)
  }

  const stripTemp = (list) => list.map(({ temp, ...e }) => e)
  async function savePermanent() { await db.saveDay(dayType, templateExercises) }
  async function saveTemporary() { await db.saveSessionExercises(date, dayType, stripTemp(tempExercises)) }
  async function saveListFor(ex) { ex.temp ? await saveTemporary() : await savePermanent() }

  // ---- Previous-session lookup for inline placeholders ----------------------
  function buildPrevMap(allSessions, allSets) {
    const dateById = Object.fromEntries(allSessions.map((s) => [s.id, s.date]))
    // For each exerciseKey, pick the single most recent date strictly before `date`.
    const bestDate = {}
    const setsByExDate = {}
    for (const s of allSets) {
      if (s.reps == null) continue
      const d = dateById[s.sessionId]
      if (!d || d >= date) continue
      const k = s.exerciseKey
      if (!bestDate[k] || d > bestDate[k]) bestDate[k] = d
      const bucket = (setsByExDate[`${k}|${d}`] ??= [])
      bucket.push(s)
    }
    const out = {}
    for (const k in bestDate) {
      const d = bestDate[k]
      out[k] = {
        date: d,
        sets: (setsByExDate[`${k}|${d}`] || []).sort((a, b) => (a.setIndex - b.setIndex) || (a.order || 0) - (b.order || 0)),
      }
    }
    return out
  }

  // ---- Overflow action sheet ------------------------------------------------
  function openMenu() {
    const close = () => backdrop.remove()
    const item = (ico, label, fn, cls = '') =>
      el('button.menu-item' + (cls ? '.' + cls : ''), { onclick: () => { close(); fn() } },
        el('span.ico', { html: icon(ico, 18) }), label)

    const isSetDay = latestMeta && latestMeta.kind !== 'climbing'
    const backdrop = el('div.menu-backdrop', { onclick: (e) => { if (e.target === backdrop) close() } },
      el('div.menu-sheet',
        el('div.menu-grab'),
        isSetDay && item(editing ? 'check' : 'edit', editing ? 'Done editing exercises' : 'Edit exercises', () => { editing = !editing; refresh() }),
        item('settings', 'Manage days', () => ctx.openSettings('days')),
        item('plus', 'Exercise library', () => ctx.openSettings('library')),
        item('copy', 'Copy for AI', () => copyForAI(latestSession)),
        isSetDay && latestCustomised && latestHasDefault && item('reset', `Reset ${dayType} to defaults`, async () => {
          if (confirm(`Reset ${dayType} to the default exercises? Your logged sets are kept.`)) {
            await db.resetDay(dayType); editing = false; refresh()
          }
        }),
        latestSession && item('trash', 'Delete this session', async () => {
          if (confirm('Delete this session and everything logged in it?')) {
            await db.deleteSession(latestSession.id); ctx.toast('Session deleted'); editing = false; refresh()
          }
        }, 'danger'),
      ))
    document.body.append(backdrop)
  }

  async function copyForAI(session) {
    if (!session) { ctx.toast('Nothing logged yet'); return }
    const sets = await db.byIndex('sets', 'sessionId', session.id)
    const readiness = (await db.all('readiness')).find((r) => r.date === date) || null
    const meta = (await db.getProgram())[session.dayType] || null
    const md = sessionMarkdown({ session, sets, readiness, meta })
    ctx.toast((await copyToClipboard(md)) ? 'Copied — paste into any AI' : 'Copy failed')
  }

  // ---- Set logging ----------------------------------------------------------
  function setRow({ ex, existing, prevSet, setIndex, side, isDropSet }) {
    const tracking = ex.tracking || inferTracking(ex)
    const isIso = tracking === 'isometric'
    const isBW = tracking === 'bodyweight'
    const num = (v) => (v === '' || v == null ? null : Number(v))

    let weight = existing?.weight ?? ''
    let reps = existing?.reps ?? ''
    let recId = existing?.id ?? null
    let saving = Promise.resolve()

    const isDone = () => num(reps) != null
    const checkBtn = el('button.set-check' + (isDone() ? '.done' : ''), {
      title: isDone() ? 'Completed (tap to start rest timer)' : 'Complete set & start rest timer',
      html: icon('check', 17),
    })

    const rowEl = el('div.setrow.' + (isIso ? 'cols-1' : 'cols-2') + (isDone() ? '.logged' : ''))

    const syncVisual = () => {
      const done = isDone()
      checkBtn.classList.toggle('done', done)
      rowEl.classList.toggle('logged', done)
    }

    const persist = (triggerRefresh = false) => (saving = saving.then(async () => {
      const empty = (isIso ? reps === '' : (weight === '' && reps === ''))
      if (recId != null) {
        if (empty) {
          const id = recId; recId = null
          await db.del('sets', id)
          if (triggerRefresh) refresh(); else scheduleRefresh()
          return
        }
        await db.update('sets', recId, { weight: isIso ? null : num(weight), reps: num(reps) })
      } else {
        if (empty) return
        const sessionId = await ensureSession(false)
        recId = await db.add('sets', {
          sessionId,
          exerciseKey: ex.key,
          exerciseName: ex.name,
          setIndex,
          side: side ?? null,
          isDropSet: !!isDropSet,
          weight: isIso ? null : num(weight),
          reps: num(reps),
          rir: null,
          order: Date.now(),
        })
        if (triggerRefresh) refresh(); else scheduleRefresh()
      }
    }))

    const shortName = ex.name.split(' ').slice(0, 2).join(' ')
    const startRest = () => { if (ex.rest > 0) timer.start(ex.rest, shortName) }

    const weightPh = isBW
      ? (prevSet?.weight != null && prevSet.weight !== 0 ? `+${prevSet.weight}` : 'BW')
      : (prevSet?.weight != null ? String(prevSet.weight) : 'kg')
    const repsPh = isIso
      ? (prevSet?.reps != null ? `${prevSet.reps}s` : 'sec')
      : (prevSet?.reps != null ? String(prevSet.reps) : 'reps')

    let wInput = null
    if (!isIso) {
      wInput = el('input', {
        inputmode: 'decimal', placeholder: weightPh, value: weight,
        oninput: (e) => { weight = e.target.value; syncVisual() },
        onblur: () => persist(false),
      })
    }
    const rInput = el('input', {
      inputmode: 'numeric', placeholder: repsPh, value: reps,
      oninput: (e) => { reps = e.target.value; syncVisual() },
      onblur: () => persist(false),
    })

    checkBtn.addEventListener('click', async () => {
      if (!isDone() && prevSet && prevSet.reps != null) {
        if (!isIso && weight === '' && prevSet.weight != null) {
          weight = String(prevSet.weight); wInput.value = weight
        }
        if (reps === '') {
          reps = String(prevSet.reps); rInput.value = reps
        }
      }
      if (isDone()) {
        syncVisual()
        await persist(false)
        startRest()
        if (ex.unilateral) scheduleRefresh()
      } else {
        rInput.focus()
      }
    })

    mount(rowEl,
      el('span.idx', isDropSet ? '↓' : String(setIndex + 1)),
      wInput,
      rInput,
      checkBtn)
    return rowEl
  }

  function colHeader(tracking) {
    if (tracking === 'isometric') {
      return el('div.set-col-head.cols-1', el('span'), el('span', 'Seconds'), el('span'))
    }
    return el('div.set-col-head.cols-2',
      el('span'),
      el('span', tracking === 'bodyweight' ? '+kg (BW)' : 'kg'),
      el('span', 'Reps'),
      el('span'))
  }

  function rirControl(ex) {
    const wrap = el('span')
    const show = () => {
      clear(wrap)
      wrap.append(el('button.rir', { title: 'Tap to edit target RIR', onclick: edit }, `RIR ${ex.rir || '—'}`))
    }
    const edit = () => {
      clear(wrap)
      const input = el('input', {
        value: ex.rir === '—' ? '' : (ex.rir ?? ''), placeholder: '1–2',
        style: { width: '64px', padding: '2px 7px', fontSize: '13px', display: 'inline-block' },
      })
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur() })
      input.addEventListener('blur', async () => {
        ex.rir = input.value.trim() || '—'
        await saveListFor(ex)
        show()
      })
      wrap.append(input)
      input.focus()
    }
    show()
    return wrap
  }

  function exerciseCard(ex, setsForEx, prev) {
    const tracking = ex.tracking || inferTracking(ex)
    const bySide = { L: [], R: [], B: [] }
    for (const s of setsForEx) bySide[s.side || 'B'].push(s)
    const prevBySide = { L: [], R: [], B: [] }
    if (prev?.sets) {
      for (const s of prev.sets) prevBySide[s.side || 'B'].push(s)
    }

    const lastLine = (() => {
      if (!prev?.sets?.length) return null
      const dShort = new Date(prev.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      if (ex.unilateral) {
        const ls = prevBySide.L.map((x) => fmtPrevSet(x, tracking)).filter(Boolean).join(', ')
        const rs = prevBySide.R.map((x) => fmtPrevSet(x, tracking)).filter(Boolean).join(', ')
        if (!ls && !rs) return null
        return `Last (${dShort}) — L: ${ls || '—'} · R: ${rs || '—'}`
      }
      const bs = prevBySide.B.map((x) => fmtPrevSet(x, tracking)).filter(Boolean).join(', ')
      return bs ? `Last (${dShort}): ${bs}` : null
    })()

    let body
    if (ex.unilateral) {
      const renderSide = (side, isLeft) => {
        const k = `${ex.key}|${side}`
        const saved = bySide[side]
        const prevList = prevBySide[side]
        const maxIdx = saved.reduce((m, s) => Math.max(m, s.setIndex + 1), 0)
        const count = Math.max(ex.sets + (extraRows[k] || 0), maxIdx)
        const leftReps = bySide.L.reduce((m, x) => m + (x.reps || 0), 0)

        const rows = Array.from({ length: count }, (_, i) =>
          setRow({
            ex,
            existing: saved.find((s) => s.setIndex === i) || null,
            prevSet: prevList.find((s) => s.setIndex === i) || null,
            setIndex: i,
            side,
            isDropSet: isLeft && i >= ex.sets,
          }))

        return el('div.side-block.' + (isLeft ? 'left' : 'right'),
          el('div.side-header',
            el('span.side-title.' + side, isLeft ? 'Left · drop set first' : 'Right · match left'),
            !isLeft && leftReps > 0 && el('span.cap-badge', `Cap: ${leftReps} reps`)),
          colHeader(tracking),
          rows,
          el('button.btn.ghost.sm', {
            style: { marginTop: '6px' },
            onclick: () => { extraRows[k] = (extraRows[k] || 0) + 1; refresh() },
          }, isLeft ? '+ Drop set' : '+ Set'))
      }
      body = el('div', renderSide('L', true), renderSide('R', false))
    } else {
      const k = `${ex.key}|`
      const maxIdx = bySide.B.reduce((m, s) => Math.max(m, s.setIndex + 1), 0)
      const count = Math.max(ex.sets + (extraRows[k] || 0), maxIdx)
      const rows = Array.from({ length: count }, (_, i) =>
        setRow({
          ex,
          existing: bySide.B.find((s) => s.setIndex === i) || null,
          prevSet: prevBySide.B.find((s) => s.setIndex === i) || null,
          setIndex: i,
          side: null,
          isDropSet: false,
        }))
      body = el('div',
        colHeader(tracking),
        rows,
        el('button.btn.ghost.sm', {
          style: { marginTop: '6px' },
          onclick: () => { extraRows[k] = (extraRows[k] || 0) + 1; refresh() },
        }, '+ Set'))
    }

    const restMin = `${Math.floor((ex.rest || 0) / 60)}:${String((ex.rest || 0) % 60).padStart(2, '0')}`
    return el('div.card',
      el('div.exhead',
        el('div',
          el('div.exname', ex.name),
          el('div.exmeta',
            `${ex.muscle || 'General'} · ${ex.sets} sets`,
            tracking !== 'isometric' && [' · ', rirControl(ex)])),
        el('div.spread', { style: { justifyContent: 'flex-end' } },
          ex.temp && el('span.pill.today', 'Today'),
          tracking === 'bodyweight' && el('span.pill.bw', 'BW'),
          tracking === 'isometric' && el('span.pill.iso', 'HOLD'),
          ex.unilateral && el('span.pill.uni', 'L/R'),
          ex.toFailure && el('span.pill.fail', 'FAIL'),
          ex.optional && el('span.pill.opt', 'OPT'))),
      lastLine && el('div.ex-last', lastLine),
      body,
      ex.note && el('div.exnote', ex.note),
      ex.rest > 0 && el('div.row', { style: { marginTop: '10px' } },
        el('button.btn.sm', {
          onclick: () => timer.start(ex.rest, ex.name.split(' ').slice(0, 2).join(' ')),
        }, el('span.ico', { html: icon('timer', 15) }), `Rest ${restMin}`)))
  }

  // ---- Climbing logger card -------------------------------------------------
  function climbingCard(session) {
    const data = db.normalizeClimbing(session) || {
      style: 'bouldering', minutes: '', sends: [], gradesText: '', gripFatigue: null, notes: '',
    }

    const persist = async (patch) => {
      const id = await ensureSession(true)
      const cur = db.normalizeClimbing(await db.get('sessions', id)) || {
        style: 'bouldering', minutes: '', sends: [], gradesText: '', gripFatigue: null, notes: '',
      }
      await db.update('sessions', id, { climbing: { ...cur, ...patch } })
    }

    const styleSeg = el('div.seg', { style: { marginTop: '4px', marginBottom: '12px' } },
      CLIMBING_STYLES.map((st) => el('button', {
        class: data.style === st ? 'active' : '',
        onclick: async () => { await persist({ style: st }); refresh() },
      }, CLIMBING_STYLE_LABEL[st])))

    let minutes = data.minutes ?? ''
    const minInput = el('input', {
      inputmode: 'numeric', placeholder: 'e.g. 75', value: minutes,
      oninput: (e) => { minutes = e.target.value },
      onblur: () => persist({ minutes }),
    })

    const fatigueRow = el('div.fatigue-row',
      [1, 2, 3, 4, 5].map((n) => el('button.fatigue-btn' + (data.gripFatigue === n ? `.active${n >= 4 ? '.high' : ''}` : ''), {
        onclick: async () => {
          const next = data.gripFatigue === n ? null : n
          await persist({ gripFatigue: next }); refresh()
        },
      }, String(n))))

    const countByGrade = {}
    for (const s of data.sends) countByGrade[s.grade] = (countByGrade[s.grade] || 0) + s.count

    const tapGrade = async (grade) => {
      const sends = data.sends.map((s) => ({ ...s }))
      const existing = sends.find((s) => s.grade === grade && !!s.flash === flashMode)
      if (existing) existing.count += 1
      else sends.push({ grade, count: 1, flash: flashMode })
      sends.sort((a, b) => (parseInt(a.grade.slice(1), 10) - parseInt(b.grade.slice(1), 10)) || (a.flash ? 1 : -1))
      await persist({ sends })
      refresh()
    }

    const decSend = async (idx) => {
      const sends = data.sends.map((s) => ({ ...s }))
      if (sends[idx].count > 1) sends[idx].count -= 1
      else sends.splice(idx, 1)
      await persist({ sends })
      refresh()
    }

    const gradeGrid = el('div.grade-grid',
      V_GRADES.map((g) => {
        const c = countByGrade[g] || 0
        return el('button.grade-chip' + (c ? '.has-send' : '') + (flashMode ? '.flash-mode' : ''), {
          onclick: () => tapGrade(g),
        }, c ? `${g} (${c})` : g)
      }))

    const sendChips = data.sends.length
      ? el('div.spread', { style: { marginTop: '10px' } },
          data.sends.map((s, i) => el('button.send-chip' + (s.flash ? '.flash' : ''), {
            title: 'Tap to remove one',
            onclick: () => decSend(i),
          },
          s.flash && el('span.ico', { html: icon('bolt', 13) }),
          `${s.grade}${s.count > 1 ? ` ×${s.count}` : ''}`,
          el('span.muted', { style: { marginLeft: '2px', fontSize: '11px' } }, '✕'))))
      : el('div.muted', { style: { fontSize: '12px', marginTop: '8px' } }, 'Tap grades above to log sends.')

    let gradesText = data.gradesText ?? ''
    const otherGrades = el('input', {
      placeholder: 'Other grades (e.g. 6b, 6c+, MoonBoard V4)', value: gradesText,
      oninput: (e) => { gradesText = e.target.value },
      onblur: () => persist({ gradesText }),
    })

    let cNotes = data.notes ?? ''
    const notesInput = el('textarea', {
      placeholder: 'Projects, beta, skin, finger/elbow feel…',
      oninput: (e) => { cNotes = e.target.value },
      onblur: () => persist({ notes: cNotes }),
    })
    notesInput.value = cNotes

    return el('div',
      el('div.card',
        el('label', 'Climbing style'),
        styleSeg,
        el('div.grid2',
          el('div', el('label', 'Duration (min)'), minInput),
          el('div', el('label', 'Grip fatigue (1–5)'), fatigueRow))),
      el('div.card',
        el('div.row.between',
          el('label', { style: { margin: 0 } }, 'Log sends'),
          el('button.btn.sm' + (flashMode ? '.primary' : ''), {
            onclick: () => { flashMode = !flashMode; refresh() },
          }, el('span.ico', { html: icon('bolt', 14) }), flashMode ? 'Flash mode ON' : 'Flash mode')),
        gradeGrid,
        sendChips,
        el('div', { style: { marginTop: '12px' } },
          el('label', 'Other grades / custom'),
          otherGrades)),
      el('div.card',
        el('label', 'Session notes'),
        notesInput))
  }

  // ---- Program editor -------------------------------------------------------
  function uniqueKey(base, exercises) {
    let k = base, n = 2
    const taken = new Set(exercises.map((e) => e.key))
    while (taken.has(k)) k = `${base}_${n++}`
    return k
  }

  function editorCard(ex, idx, list) {
    const commit = async () => { await saveListFor(ex) }
    const move = async (delta) => {
      const j = idx + delta
      if (j < 0 || j >= list.length) return
      ;[list[idx], list[j]] = [list[j], list[idx]]
      await saveListFor(ex); refresh()
    }
    const remove = async () => {
      list.splice(idx, 1)
      await (ex.temp ? saveTemporary() : savePermanent())
      refresh()
    }

    const text = (ph, get, set) => el('input', { placeholder: ph, value: get(), oninput: (e) => set(e.target.value), onblur: commit })
    const numField = (ph, mode, get, set) => el('input', { inputmode: mode, placeholder: ph, value: get(), oninput: (e) => set(e.target.value), onblur: commit })
    const check = (labelText, get, set) => {
      const cb = el('input', { type: 'checkbox' }); cb.checked = !!get()
      cb.addEventListener('change', async (e) => { set(e.target.checked); await commit() })
      return el('label.chk', cb, el('span', labelText))
    }

    const nameSug = el('div.ac-list')
    const nameInput = el('input', {
      placeholder: 'Exercise name', value: ex.name,
      oninput: (e) => {
        ex.name = e.target.value
        clear(nameSug)
        for (const m of libMatches(ex.name, library, 3)) {
          if (m.name === ex.name) continue
          nameSug.append(el('button', {
            onclick: async () => { ex.name = m.name; nameInput.value = m.name; clear(nameSug); await commit() },
          }, m.name))
        }
      },
      onblur: commit,
    })

    const trackSel = el('select', [
      el('option', { value: 'weighted', selected: ex.tracking === 'weighted' }, 'Weighted (kg × reps)'),
      el('option', { value: 'bodyweight', selected: ex.tracking === 'bodyweight' }, 'Bodyweight (+kg × reps)'),
      el('option', { value: 'isometric', selected: ex.tracking === 'isometric' }, 'Isometric (sec hold)'),
    ])
    trackSel.addEventListener('change', async () => { ex.tracking = trackSel.value; await commit() })

    const permCb = el('input', { type: 'checkbox' }); permCb.checked = !ex.temp
    permCb.addEventListener('change', async () => {
      const from = ex.temp ? tempExercises : templateExercises
      const i = from.indexOf(ex)
      if (i >= 0) from.splice(i, 1)
      if (permCb.checked) { delete ex.temp; templateExercises.push(ex) }
      else { ex.temp = true; tempExercises.push(ex) }
      await savePermanent(); await saveTemporary()
      refresh()
    })

    return el('div.card.tight',
      el('div.row.between',
        el('div', { style: { flex: '1 1 auto' } }, nameInput, nameSug),
        el('div.spread', { style: { flex: '0 0 auto' } },
          el('button.btn.ghost.sm', { onclick: () => move(-1) }, '↑'),
          el('button.btn.ghost.sm', { onclick: () => move(1) }, '↓'),
          el('button.btn.danger.sm', { onclick: remove }, '✕'))),
      el('div.grid2', { style: { marginTop: '8px' } },
        el('div', el('label', 'Muscle'), text('Muscle', () => ex.muscle || '', (v) => (ex.muscle = v))),
        el('div', el('label', 'Tracking'), trackSel)),
      el('div.grid3', { style: { marginTop: '8px' } },
        el('div', el('label', 'Sets'), numField('3', 'numeric', () => ex.sets ?? '', (v) => (ex.sets = v === '' ? '' : Number(v)))),
        el('div', el('label', 'RIR'), text('1–2', () => ex.rir ?? '', (v) => (ex.rir = v))),
        el('div', el('label', 'Rest (s)'), numField('240', 'numeric', () => ex.rest ?? '', (v) => (ex.rest = v === '' ? '' : Number(v))))),
      el('div.spread', { style: { marginTop: '10px' } },
        el('label.chk', permCb, el('span', 'Permanent')),
        check('Unilateral L/R', () => ex.unilateral, (v) => (ex.unilateral = v || undefined)),
        check('To failure', () => ex.toFailure, (v) => (ex.toFailure = v || undefined)),
        check('Optional', () => ex.optional, (v) => (ex.optional = v || undefined))),
      ex.temp && el('div.muted', { style: { fontSize: '12px', marginTop: '6px' } }, `Today only (${date}).`))
  }

  function addControls() {
    let q = ''
    const permCb = el('input', { type: 'checkbox', checked: true })
    const listBox = el('div.ac-list')
    const input = el('input', { placeholder: 'Search library — e.g. pull up, dead hang, lateral' })

    const addEntry = async (entry) => {
      const item = {
        ...entry,
        tracking: entry.tracking || inferTracking(entry),
        key: uniqueKey(entry.key, [...templateExercises, ...tempExercises]),
      }
      if (permCb.checked) { templateExercises.push(item); await savePermanent() }
      else { tempExercises.push({ ...item, temp: true }); await saveTemporary() }
      ctx.toast(permCb.checked ? 'Added to template' : 'Added for today')
      refresh()
    }

    const render = () => {
      clear(listBox)
      const matches = libMatches(q, library)
      for (const e of matches) {
        const mode = e.tracking === 'isometric' ? 'Hold' : e.tracking === 'bodyweight' ? 'BW' : 'Weighted'
        listBox.append(el('button', { onclick: () => addEntry(e) },
          el('div', e.name),
          el('div.muted', `${e.muscle || '—'} · ${mode} · ${e.sets} sets`)))
      }
      const qt = q.trim()
      if (qt && !matches.some((m) => m.name.toLowerCase() === qt.toLowerCase())) {
        listBox.append(el('button', {
          onclick: async () => {
            const tracking = inferTracking({ name: qt })
            const entry = await db.addLibraryEntry({ name: qt, tracking })
            if (entry) await addEntry(entry)
          },
        }, el('div', `+ New “${qt}”`), el('div.muted', 'Adds to your library for reuse')))
      }
    }
    input.addEventListener('input', (e) => { q = e.target.value; render() })

    return el('div.card',
      el('label', 'Add exercise'),
      input,
      listBox,
      el('div.row.between', { style: { marginTop: '10px' } },
        el('label.chk', permCb, el('span', 'Permanent (day template)')),
        el('button.btn.ghost.sm', { onclick: () => ctx.openSettings('library') }, 'Library')))
  }

  function notesCard(session) {
    let val = session?.notes || ''
    const ta = el('textarea', { placeholder: 'How it felt, tweaks, swaps…' })
    ta.value = val
    ta.addEventListener('input', (e) => (val = e.target.value))
    ta.addEventListener('blur', async () => { const id = await ensureSession(false); await db.update('sessions', id, { notes: val }) })
    return el('div.card', el('label', 'Session notes'), ta)
  }

  function alertStrip(deload, suggestions) {
    if (alertDismissed || editing) return null
    const items = []
    if (deload.warn) for (const r of deload.reasons) items.push({ text: r, warn: true })
    for (const s of suggestions) items.push({ text: s.text, sub: s.sub })
    if (!items.length) return null

    const label = deload.warn
      ? `Deload caution · ${items.length} note${items.length > 1 ? 's' : ''}`
      : `${items.length} suggestion${items.length > 1 ? 's' : ''}`

    return el('div.disclosure' + (deload.warn ? '.warn' : '') + (alertOpen ? '.open' : ''),
      el('button.disclosure-head', { onclick: () => { alertOpen = !alertOpen; refresh() } },
        el('span.left',
          el('span.ico', { style: { color: deload.warn ? 'var(--warn)' : 'var(--accent)' }, html: icon('alert', 16) }),
          el('span', label)),
        el('span.chev', { html: icon('chevronDown', 16) })),
      alertOpen && el('div.disclosure-body',
        items.map((it) => el('div',
          el('div', { style: { fontSize: '13px', color: it.warn ? 'var(--warn)' : 'var(--text)' } }, it.text),
          it.sub && el('div.muted', { style: { fontSize: '12px' } }, it.sub))),
        el('div.row.between', { style: { marginTop: '4px' } },
          el('span.muted', { style: { fontSize: '11px' } }, 'Rule-based offline hint'),
          el('button.btn.ghost.sm', { onclick: () => { alertDismissed = true; refresh() } }, 'Dismiss'))))
  }

  function warmupBar() {
    const done = warmupChecked.size
    return el('div.disclosure' + (warmupOpen ? '.open' : ''),
      el('button.disclosure-head', { onclick: () => { warmupOpen = !warmupOpen; refresh() } },
        el('span.left',
          el('span', 'Warm-up'),
          el('span.pill' + (done === WARMUP_ITEMS.length ? '.kind-climbing' : ''), `${done}/${WARMUP_ITEMS.length}`)),
        el('span.chev', { html: icon('chevronDown', 16) })),
      warmupOpen && el('div.disclosure-body',
        WARMUP_ITEMS.map((text, idx) => {
          const cb = el('input', { type: 'checkbox' })
          cb.checked = warmupChecked.has(idx)
          cb.addEventListener('change', () => {
            cb.checked ? warmupChecked.add(idx) : warmupChecked.delete(idx)
            refresh()
          })
          return el('label.chk', cb, el('span', text))
        })))
  }

  // ---- Render ---------------------------------------------------------------
  async function refresh() {
    const [program, dayTypes, allSessions, allSets, allReadiness, injuries] = await Promise.all([
      db.getProgram(), db.getDayTypes(), db.all('sessions'), db.all('sets'), db.all('readiness'), db.all('injuries'),
    ])
    library = await db.getExerciseLibrary()

    const dayNames = Object.keys(program)
    const days = dayNames.map((n) => ({ name: n, weekday: program[n].weekday }))
    if (!dayType || !dayNames.includes(dayType)) dayType = defaultDayFor(date, days)

    const dayMeta = program[dayType] || { kind: 'lifting', exercises: [] }
    const isClimbing = dayMeta.kind === 'climbing'
    templateExercises = isClimbing ? [] : (dayMeta.exercises || [])
    tempExercises = isClimbing ? [] : (await db.getSessionExercises(date, dayType)).map((e) => ({ ...e, temp: true }))
    const exercises = [...templateExercises, ...tempExercises]

    const session = allSessions.find((s) => s.date === date && s.dayType === dayType) || null
    const sets = session ? allSets.filter((s) => s.sessionId === session.id) : []
    const loggedCount = sets.filter((s) => s.reps != null).length

    latestMeta = dayMeta
    latestSession = session
    latestHasDefault = !!dayMeta.hasDefault
    latestCustomised = !!dayMeta.customised

    ctx.setTopbar({
      title: editing ? `Edit · ${dayType}` : 'Train',
      actions: [
        editing
          ? el('button.btn.sm.primary', { onclick: () => { editing = false; refresh() } }, 'Done')
          : el('button.icon-btn', { title: 'Session menu', onclick: openMenu, html: icon('more', 20) }),
      ],
    })

    const today = db.todayISO()
    const weekly = weeklyLoad({ sessions: allSessions, sets: allSets, kindByDay: kindByDayMap(dayTypes), weeks: 4, today })
    const deload = deloadStatus({ readiness: allReadiness, sessions: allSessions, weekly, injuries, today })
    const suggestions = (!isClimbing && !editing)
      ? buildSuggestions({ dayType, exercises, sessions: allSessions, sets: allSets, today: date })
      : []

    const prevMap = isClimbing ? {} : buildPrevMap(allSessions, allSets)

    const dateInput = el('input', { type: 'date', value: date })
    dateInput.addEventListener('change', (e) => {
      date = e.target.value; dayType = null; editing = false; alertDismissed = false
      for (const k in extraRows) delete extraRows[k]
      refresh()
    })
    const daySelect = el('select', dayNames.map((d) =>
      el('option', { value: d, selected: d === dayType }, d)))
    daySelect.addEventListener('change', (e) => {
      dayType = e.target.value; editing = false; alertDismissed = false
      for (const k in extraRows) delete extraRows[k]
      refresh()
    })

    const statusText = (() => {
      if (isClimbing) {
        const c = db.normalizeClimbing(session)
        if (!c) return 'Tap grades or enter duration'
        const sendTotal = c.sends.reduce((m, s) => m + s.count, 0)
        return [c.minutes && `${c.minutes} min`, sendTotal && `${sendTotal} send${sendTotal === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || 'Logged'
      }
      return loggedCount > 0 ? `${loggedCount} set${loggedCount === 1 ? '' : 's'} logged` : fmtDate(date)
    })()

    clear(root)
    mount(root,
      el('div.card.tight',
        el('div.grid2',
          el('div', el('label', 'Date'), dateInput),
          el('div', el('label', 'Session'), daySelect)),
        el('div.row.between', { style: { marginTop: '8px' } },
          el('div.spread',
            el('span.pill.kind-' + dayMeta.kind, KIND_LABEL[dayMeta.kind] || dayMeta.kind),
            dayMeta.weekday && el('span.pill', dayMeta.weekday)),
          el('span.muted.num', { style: { fontSize: '12px' } }, statusText))),

      alertStrip(deload, suggestions),

      isClimbing
        ? climbingCard(session)
        : editing
          ? [
              el('p.sub', { style: { marginTop: '2px' } }, 'Permanent stays in the day template; unticked applies to this date only.'),
              templateExercises.map((ex, i) => editorCard(ex, i, templateExercises)),
              tempExercises.map((ex, i) => editorCard(ex, i, tempExercises)),
              addControls(),
            ]
          : [
              warmupBar(),
              exercises.length
                ? exercises.map((ex) => exerciseCard(ex, sets.filter((s) => s.exerciseKey === ex.key), prevMap[ex.key] || null))
                : el('div.empty', 'No exercises yet. Tap + below or open the ⋯ menu to edit.'),
              addControls(),
              notesCard(session),
            ])
  }

  await refresh()
  return root
}

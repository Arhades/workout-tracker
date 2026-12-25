import { el, clear, mount, fmtDate } from '../dom.js'
import * as db from '../db.js'
import {
  EXERCISE_INDEX, KIND_LABEL, CLIMBING_STYLE_LABEL, inferTracking, parseMaxVGrade,
} from '../program.js'
import { chart, legend } from '../components/chart.js'
import { weeklyLoad, kindByDayMap } from '../load.js'
import { deloadStatus } from '../deload.js'
import { icon } from '../components/icons.js'

export async function ProgressView(ctx) {
  const root = el('div')
  let section = 'strength' // 'strength' | 'climbing' | 'recovery'
  let exKey = ''
  let readinessDate = db.todayISO()

  async function renderStrength(sessions, sets, dayTypes, library) {
    const dateById = Object.fromEntries(sessions.map((s) => [s.id, s.date]))
    const libByKey = Object.fromEntries(library.map((e) => [e.key, e]))

    const logged = sets.filter((s) => s.reps != null)
    const nameByKey = {}, uniByKey = {}, trackByKey = {}
    for (const s of logged) {
      const meta = libByKey[s.exerciseKey] || EXERCISE_INDEX[s.exerciseKey]
      nameByKey[s.exerciseKey] = s.exerciseName || meta?.name || s.exerciseKey
      if (s.side === 'L' || s.side === 'R') uniByKey[s.exerciseKey] = true
      trackByKey[s.exerciseKey] = meta ? inferTracking(meta) : inferTracking({ key: s.exerciseKey, name: s.exerciseName })
    }
    const options = [...new Set(logged.map((s) => s.exerciseKey))]
      .map((k) => ({ key: k, name: nameByKey[k], uni: !!uniByKey[k], tracking: trackByKey[k] }))
      .sort((a, b) => a.name.localeCompare(b.name))

    const nodes = []
    if (!options.length) {
      nodes.push(el('div.empty', 'No gym or calisthenics sets logged yet.'))
    } else {
      const active = exKey && options.some((o) => o.key === exKey) ? exKey : options[0].key
      const isUni = !!uniByKey[active]
      const tracking = trackByKey[active] || 'weighted'

      const bySession = {}
      for (const s of sets) {
        if (s.exerciseKey !== active || s.reps == null) continue
        const d = dateById[s.sessionId]; if (!d) continue
        const o = (bySession[s.sessionId] ??= { date: d, L: [], R: [], B: [] })
        o[s.side || 'B'].push(s)
      }
      const topW = (arr) => arr.reduce((m, x) => Math.max(m, x.weight ?? 0), 0)
      const topR = (arr) => arr.reduce((m, x) => Math.max(m, x.reps ?? 0), 0)
      const sumR = (arr) => arr.reduce((m, x) => m + (x.reps || 0), 0)
      const perSession = Object.values(bySession).map((o) => ({
        date: o.date,
        leftW: topW(o.L), rightW: topW(o.R), topW: topW(o.B),
        bestHold: Math.max(topR(o.B), topR(o.L), topR(o.R)),
        totalReps: sumR(o.B) + sumR(o.L) + sumR(o.R),
        gapReps: sumR(o.L) - sumR(o.R),
      })).sort((a, b) => (a.date < b.date ? -1 : 1))

      const suffix = (o) => {
        const parts = []
        if (o.uni) parts.push('L/R')
        if (o.tracking === 'isometric') parts.push('Hold')
        else if (o.tracking === 'bodyweight') parts.push('BW')
        return parts.length ? ` (${parts.join(', ')})` : ''
      }

      const select = el('select', options.map((o) =>
        el('option', { value: o.key, selected: o.key === active }, o.name + suffix(o))))
      select.addEventListener('change', (e) => { exKey = e.target.value; refresh() })
      nodes.push(el('div.card.tight', el('label', 'Exercise'), select))

      if (isUni) {
        const last = perSession[perSession.length - 1]
        const first = perSession[0]
        nodes.push(
          el('div.card',
            el('h2', { style: { marginTop: 0 } }, tracking === 'isometric' ? 'Hold duration — L vs R' : 'Top-set weight — L vs R'),
            chart([
              { label: 'Left', color: '#f59e0b', points: perSession.filter((p) => p.leftW > 0).map((p) => ({ x: p.date, y: p.leftW })) },
              { label: 'Right', color: '#38bdf8', points: perSession.filter((p) => p.rightW > 0).map((p) => ({ x: p.date, y: p.rightW })) },
            ], { yLabel: 'kg (heaviest set per side)', yStep: 5 }),
            legend([{ label: 'Left (weaker)', color: '#f59e0b' }, { label: 'Right', color: '#38bdf8' }])),
          el('div.card',
            el('h2', { style: { marginTop: 0 } }, 'Left − Right gap (reps)'),
            chart([{ label: 'Gap', color: '#6e9bff', points: perSession.map((p) => ({ x: p.date, y: p.gapReps })) }],
              { yLabel: 'L total reps − R total reps (→ 0 is parity)' }),
            last && el('div.muted', { style: { fontSize: '13px', marginTop: '8px' } },
              'Latest gap: ', el('strong', { style: { color: 'var(--text)' } }, `${last.gapReps > 0 ? '+' : ''}${last.gapReps} reps`),
              first && perSession.length > 1 ? ` (started at ${first.gapReps > 0 ? '+' : ''}${first.gapReps}).` : '.')))
      } else if (tracking === 'isometric') {
        nodes.push(
          el('div.card',
            el('h2', { style: { marginTop: 0 } }, 'Best hold per session'),
            chart([{ label: 'Best hold', color: '#a78bfa', points: perSession.map((p) => ({ x: p.date, y: p.bestHold })) }],
              { yLabel: 'seconds' }),
            el('h2', 'Total hold time per session'),
            chart([{ label: 'Total sec', color: '#34d399', points: perSession.map((p) => ({ x: p.date, y: p.totalReps })) }],
              { yLabel: 'sum of seconds held' })))
      } else if (tracking === 'bodyweight') {
        const hasWeight = perSession.some((p) => p.topW > 0)
        nodes.push(
          el('div.card',
            el('h2', { style: { marginTop: 0 } }, 'Total reps per session'),
            chart([{ label: 'Reps', color: '#34d399', points: perSession.map((p) => ({ x: p.date, y: p.totalReps })) }],
              { yLabel: 'sum of reps' }),
            hasWeight && [
              el('h2', 'Top added weight (+kg)'),
              chart([{ label: 'Added kg', color: '#6e9bff', points: perSession.filter((p) => p.topW > 0).map((p) => ({ x: p.date, y: p.topW })) }],
                { yLabel: '+kg added', yStep: 5 }),
            ]))
      } else {
        nodes.push(
          el('div.card',
            el('h2', { style: { marginTop: 0 } }, 'Top-set weight over time'),
            chart([{ label: 'Top set', color: '#6e9bff', points: perSession.filter((p) => p.topW > 0).map((p) => ({ x: p.date, y: p.topW })) }],
              { yLabel: 'kg (heaviest set per session)', yStep: 5 }),
            el('h2', 'Total reps per session'),
            chart([{ label: 'Reps', color: '#34d399', points: perSession.map((p) => ({ x: p.date, y: p.totalReps })) }],
              { yLabel: 'sum of reps (volume proxy)' })))
      }
    }

    const weekly = weeklyLoad({ sessions, sets, kindByDay: kindByDayMap(dayTypes), weeks: 10, today: db.todayISO() })
    if (weekly.some((w) => w.sessions > 0)) {
      const kindLine = (w) => Object.entries(w.byKind).map(([k, n]) => `${KIND_LABEL[k] || k} ${n}`).join(' · ') || '—'
      nodes.push(
        el('div.card',
          el('h2', { style: { marginTop: 0 } }, 'Weekly load (Mon–Sun)'),
          chart([{ label: 'Sets', color: '#6e9bff', points: weekly.map((w) => ({ x: w.week, y: w.sets })) }],
            { yLabel: 'working sets per week' }),
          el('h2', 'Sessions per week'),
          chart([
            { label: 'All', color: '#34d399', points: weekly.map((w) => ({ x: w.week, y: w.sessions })) },
            { label: 'Hard', color: '#f87171', points: weekly.map((w) => ({ x: w.week, y: w.hard })) },
          ], { yLabel: 'all vs hard sessions' }),
          legend([{ label: 'All sessions', color: '#34d399' }, { label: 'Hard sessions', color: '#f87171' }]),
          el('div', { style: { marginTop: '10px' } },
            weekly.slice(-4).map((w) => el('div.kv',
              el('span.num', `wk ${w.week.slice(5)}`),
              el('span.muted', kindLine(w)))))))
    }
    return nodes
  }

  function renderClimbing(sessions, dayTypes) {
    const kindMap = kindByDayMap(dayTypes)
    const climbs = sessions
      .filter((s) => kindMap[s.dayType] === 'climbing' || !!db.normalizeClimbing(s))
      .map((s) => ({ session: s, c: db.normalizeClimbing(s) || { style: 'bouldering', minutes: '', sends: [], gradesText: '', gripFatigue: null, notes: '' } }))
      .sort((a, b) => (a.session.date < b.session.date ? -1 : 1))

    if (!climbs.length) {
      return el('div.empty', 'No climbing sessions logged yet. Pick Bouldering in Train to log one.')
    }

    const totalMin = climbs.reduce((m, x) => m + (Number(x.c.minutes) || 0), 0)
    const gradePoints = climbs.map((x) => ({ x: x.session.date, y: parseMaxVGrade(x.c) })).filter((p) => p.y != null)
    const maxV = gradePoints.length ? Math.max(...gradePoints.map((p) => p.y)) : null
    const durPoints = climbs.map((x) => ({ x: x.session.date, y: Number(x.c.minutes) || 0 })).filter((p) => p.y > 0)

    return [
      el('div.stat-grid',
        el('div.stat-box', el('div.stat-val', String(climbs.length)), el('div.stat-lbl', 'Sessions')),
        el('div.stat-box', el('div.stat-val', totalMin ? `${(totalMin / 60).toFixed(1)}h` : '—'), el('div.stat-lbl', 'Total time')),
        el('div.stat-box', el('div.stat-val', maxV != null ? `V${maxV}` : '—'), el('div.stat-lbl', 'Max grade'))),
      gradePoints.length > 0 && el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Hardest grade per session'),
        chart([{ label: 'Max V-grade', color: '#34d399', points: gradePoints }],
          { yLabel: 'V-scale', yStep: 1 })),
      durPoints.length > 0 && el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Session duration'),
        chart([{ label: 'Minutes', color: '#38bdf8', points: durPoints }],
          { yLabel: 'minutes' })),
      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Recent climbs'),
        [...climbs].reverse().slice(0, 10).map(({ session, c }) => {
          const sendTxt = c.sends.map((s) => `${s.grade}${s.count > 1 ? `×${s.count}` : ''}${s.flash ? '⚡' : ''}`).join(' ')
          const meta = [
            CLIMBING_STYLE_LABEL[c.style] || c.style,
            c.minutes && `${c.minutes} min`,
            sendTxt || c.gradesText,
          ].filter(Boolean).join(' · ')
          return el('div.kv', { style: { cursor: 'pointer' }, onclick: () => ctx.openSession(session.date, session.dayType) },
            el('span', fmtDate(session.date)),
            el('span.muted.num', meta || '—'))
        })),
    ]
  }

  function renderRecovery(allReadiness, sessions, sets, dayTypes, injuries) {
    const sorted = [...allReadiness].sort((a, b) => (a.date < b.date ? 1 : -1))
    const existing = sorted.find((r) => r.date === readinessDate)
    let readiness = existing?.readiness ?? 7
    let soreness = existing?.soreness ?? 3
    let sleep = existing?.sleep_hours ?? ''
    let note = existing?.note ?? ''

    const today = db.todayISO()
    const weekly = weeklyLoad({ sessions, sets, kindByDay: kindByDayMap(dayTypes), weeks: 4, today })
    const deload = deloadStatus({ readiness: sorted, sessions, weekly, injuries, today })

    const dateInput = el('input', { type: 'date', value: readinessDate })
    dateInput.addEventListener('change', (e) => { readinessDate = e.target.value; refresh() })

    const rOut = el('strong.num', { style: { color: 'var(--text)' } }, `${readiness}/10`)
    const rRange = el('input', { type: 'range', min: '1', max: '10', value: String(readiness) })
    rRange.addEventListener('input', (e) => { readiness = +e.target.value; rOut.textContent = `${readiness}/10` })

    const sOut = el('strong.num', { style: { color: 'var(--text)' } }, `${soreness}/10`)
    const sRange = el('input', { type: 'range', min: '1', max: '10', value: String(soreness) })
    sRange.addEventListener('input', (e) => { soreness = +e.target.value; sOut.textContent = `${soreness}/10` })

    const sleepInput = el('input', { inputmode: 'decimal', placeholder: 'e.g. 7.5', value: sleep })
    sleepInput.addEventListener('input', (e) => (sleep = e.target.value))
    const noteInput = el('textarea', { placeholder: 'Stress, sleep quality, travel…' })
    noteInput.value = note
    noteInput.addEventListener('input', (e) => (note = e.target.value))

    const saveCheckin = async () => {
      const row = { date: readinessDate, readiness: +readiness, soreness: +soreness, sleep_hours: sleep === '' ? null : +sleep, note }
      if (existing) await db.update('readiness', existing.id, row)
      else await db.add('readiness', row)
      ctx.toast('Check-in saved'); refresh()
    }

    const activeInj = injuries.filter((i) => i.status === 'active').sort((a, b) => (a.date < b.date ? 1 : -1))
    const resolvedInj = injuries.filter((i) => i.status !== 'active').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8)
    const area = el('input', { placeholder: 'Area — e.g. left elbow, right pulley' })
    const side = el('select', [
      el('option', { value: '' }, 'Side'),
      el('option', { value: 'L' }, 'Left'),
      el('option', { value: 'R' }, 'Right'),
    ])
    const sevOut = el('strong.num', { style: { color: 'var(--text)' } }, '3/5')
    const sev = el('input', { type: 'range', min: '1', max: '5', value: '3' })
    sev.addEventListener('input', (e) => { sevOut.textContent = `${e.target.value}/5` })
    const injNote = el('input', { placeholder: 'What aggravates it? (optional)' })
    const addInj = async () => {
      if (!area.value.trim()) { ctx.toast('Name the area'); return }
      await db.add('injuries', {
        date: db.todayISO(), area: area.value.trim(), side: side.value || null,
        severity: +sev.value, status: 'active', note: injNote.value.trim(), resolvedDate: null,
      })
      ctx.toast('Niggle logged'); refresh()
    }

    const chartData = [...sorted].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-30)

    return [
      deload.warn && el('div.card.warn',
        el('div.row', { style: { gap: '8px', marginBottom: '4px' } },
          el('span.ico', { style: { color: 'var(--warn)' }, html: icon('alert', 16) }),
          el('strong', { style: { fontSize: '14px' } }, 'Consider a deload or rest day')),
        el('ul', { style: { margin: '4px 0 0', paddingLeft: '18px', fontSize: '13px', lineHeight: '1.55' } },
          deload.reasons.map((r) => el('li', r)))),
      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Daily readiness'),
        el('label', 'Date'), dateInput,
        el('div', { style: { marginTop: '12px' } },
          el('label', 'Readiness ', rOut), rRange),
        el('div', { style: { marginTop: '8px' } },
          el('label', 'Soreness ', sOut), sRange),
        el('div', { style: { marginTop: '10px' } }, el('label', 'Sleep (hours)'), sleepInput),
        el('div', { style: { marginTop: '10px' } }, el('label', 'Note (optional)'), noteInput),
        el('button.btn.primary.full', { style: { marginTop: '12px' }, onclick: saveCheckin }, existing ? 'Update check-in' : 'Save check-in')),
      chartData.length > 1 && el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Last 30 days'),
        chart([
          { label: 'Readiness', color: '#34d399', points: chartData.map((r) => ({ x: r.date, y: r.readiness })) },
          { label: 'Soreness', color: '#f87171', points: chartData.map((r) => ({ x: r.date, y: r.soreness })) },
        ], { yLabel: '1–10 scale' }),
        legend([{ label: 'Readiness', color: '#34d399' }, { label: 'Soreness', color: '#f87171' }])),
      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Injuries / niggles'),
        activeInj.length
          ? activeInj.map((i) => el('div.kv',
              el('div',
                el('div', { style: { fontWeight: '600', fontSize: '14px' } }, `${i.area}${i.side ? ` (${i.side})` : ''} · ${i.severity}/5`),
                el('div.muted', { style: { fontSize: '12px' } }, `since ${i.date}${i.note ? ` · ${i.note}` : ''}`)),
              el('div.spread',
                el('button.btn.ghost.sm', {
                  onclick: async () => { await db.update('injuries', i.id, { status: 'resolved', resolvedDate: db.todayISO() }); ctx.toast('Resolved'); refresh() },
                }, 'Resolve'),
                el('button.btn.danger.sm', {
                  onclick: async () => { if (confirm('Delete this entry?')) { await db.del('injuries', i.id); refresh() } },
                }, '✕'))))
          : el('div.muted', { style: { fontSize: '13px' } }, 'Nothing active.'),
        el('hr.sep'),
        area,
        el('div.grid2', { style: { marginTop: '8px', alignItems: 'center' } },
          el('div', el('label', 'Side'), side),
          el('div', el('label', 'Severity ', sevOut), sev)),
        el('div', { style: { marginTop: '8px' } }, injNote),
        el('button.btn.full', { style: { marginTop: '10px' }, onclick: addInj }, '+ Log niggle'),
        resolvedInj.length > 0 && el('div', { style: { marginTop: '12px' } },
          el('label', 'Resolved'),
          resolvedInj.map((i) => el('div.kv',
            el('span.muted', `${i.area}${i.side ? ` (${i.side})` : ''} · ${i.severity}/5`),
            el('span.muted.num', `${i.date} → ${i.resolvedDate || '—'}`))))),
    ]
  }

  async function refresh() {
    ctx.setTopbar({ title: 'Progress' })
    const [sessions, sets, dayTypes, library, readiness, injuries] = await Promise.all([
      db.all('sessions'), db.all('sets'), db.getDayTypes(), db.getExerciseLibrary(),
      db.all('readiness'), db.all('injuries'),
    ])

    const seg = el('div.seg',
      [
        ['strength', 'Strength'],
        ['climbing', 'Climbing'],
        ['recovery', 'Recovery'],
      ].map(([id, label]) => el('button', {
        class: section === id ? 'active' : '',
        onclick: () => { section = id; refresh() },
      }, label)))

    const body = section === 'strength'
      ? await renderStrength(sessions, sets, dayTypes, library)
      : section === 'climbing'
        ? renderClimbing(sessions, dayTypes)
        : renderRecovery(readiness, sessions, sets, dayTypes, injuries)

    clear(root)
    mount(root, seg, body)
  }

  await refresh()
  return root
}

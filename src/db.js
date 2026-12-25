// Local-only IndexedDB (no server, no sync). Zero-dependency wrapper over raw
// IndexedDB, focused on Gym (lifting), Calisthenics, and Climbing.

import { DEFAULT_PROGRAM, DAY_TYPES, EXERCISE_LIBRARY, SUPPORTED_KINDS, inferTracking } from './program.js'

const DB_NAME = 'workout_tracker'
const DB_VERSION = 7
const SUPPORTED_SET = new Set(SUPPORTED_KINDS)
const ACTIVE_STORES = [
  'sessions', 'sets', 'readiness', 'program',
  'dayTypes', 'exerciseLibrary', 'sessionExercises', 'injuries',
]
let _db = null

function normalizeKind(kind, name) {
  if (kind === 'bouldering') return 'climbing'
  if (name === 'Calisthenics' && (!kind || kind === 'lifting')) return 'calisthenics'
  return kind || 'lifting'
}

function seedDayTypeRecords() {
  return DAY_TYPES.map((name, i) => {
    const def = DEFAULT_PROGRAM[name] || {}
    return {
      name,
      kind: def.kind || 'lifting',
      weekday: def.weekday || '',
      order: i,
    }
  })
}

// Convert either a new `climbing` record or a legacy `bouldering` record into
// one consistent shape. Returns null if the session is not a climbing session.
export function normalizeClimbing(session) {
  if (!session) return null
  const c = session.climbing
  if (c && typeof c === 'object') {
    return {
      style: c.style || 'bouldering',
      minutes: c.minutes ?? '',
      sends: Array.isArray(c.sends) ? c.sends.map((x) => ({
        grade: String(x.grade || ''),
        count: Math.max(1, Number(x.count) || 1),
        flash: !!x.flash,
      })).filter((x) => x.grade) : [],
      gradesText: c.gradesText ?? c.grades ?? '',
      gripFatigue: c.gripFatigue ?? null,
      notes: c.notes ?? '',
    }
  }
  const b = session.bouldering
  if (b && typeof b === 'object') {
    return {
      style: 'bouldering',
      minutes: b.minutes ?? '',
      sends: [],
      gradesText: b.grades ?? '',
      gripFatigue: null,
      notes: b.notes ?? '',
    }
  }
  return null
}

function openDb() {
  if (_db) return Promise.resolve(_db)
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = (event) => {
      const db = req.result
      const tx = req.transaction
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true })
        s.createIndex('date', 'date')
      }
      if (!db.objectStoreNames.contains('sets')) {
        const s = db.createObjectStore('sets', { keyPath: 'id', autoIncrement: true })
        s.createIndex('sessionId', 'sessionId')
      }
      if (!db.objectStoreNames.contains('readiness')) {
        const s = db.createObjectStore('readiness', { keyPath: 'id', autoIncrement: true })
        s.createIndex('date', 'date', { unique: true })
      }
      if (!db.objectStoreNames.contains('program')) {
        db.createObjectStore('program', { keyPath: 'dayType' })
      }
      if (!db.objectStoreNames.contains('dayTypes')) {
        const s = db.createObjectStore('dayTypes', { keyPath: 'name' })
        for (const d of seedDayTypeRecords()) s.add(d)
      }
      if (!db.objectStoreNames.contains('exerciseLibrary')) {
        const s = db.createObjectStore('exerciseLibrary', { keyPath: 'key' })
        for (const e of EXERCISE_LIBRARY) s.add({ ...e })
      }
      if (!db.objectStoreNames.contains('sessionExercises')) {
        db.createObjectStore('sessionExercises', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('injuries')) {
        const s = db.createObjectStore('injuries', { keyPath: 'id', autoIncrement: true })
        s.createIndex('status', 'status')
      }

      // v7 migration: focus on Gym (lifting), Calisthenics, and Climbing.
      // Legacy stores (sports, techniques, techCategories) are left untouched
      // so nothing breaks or vanishes on upgrade; active code ignores them.
      if (event && event.oldVersion > 0 && event.oldVersion < 7) {
        if (db.objectStoreNames.contains('dayTypes')) {
          const dt = tx.objectStore('dayTypes')
          const getAll = dt.getAll()
          getAll.onsuccess = () => {
            const rows = getAll.result || []
            const dropNames = new Set(['BJJ', 'Judo', 'Muay Thai', 'Running', 'Stretching'])
            for (const r of rows) {
              const kind = normalizeKind(r.kind, r.name)
              if (dropNames.has(r.name) || !SUPPORTED_SET.has(kind)) {
                dt.delete(r.name)
              } else if (kind !== r.kind || 'martial' in r) {
                dt.put({ name: r.name, kind, weekday: r.weekday || '', order: r.order ?? 0 })
              }
            }
            const names = new Set(rows.map((r) => r.name))
            for (const seed of seedDayTypeRecords()) {
              if (!names.has(seed.name)) dt.put(seed)
            }
          }
        }
        if (db.objectStoreNames.contains('exerciseLibrary')) {
          const elStore = tx.objectStore('exerciseLibrary')
          const getAll = elStore.getAll()
          getAll.onsuccess = () => {
            const rows = getAll.result || []
            const keys = new Set()
            for (const e of rows) {
              keys.add(e.key)
              if (!e.tracking) {
                elStore.put({ ...e, tracking: inferTracking(e) })
              }
            }
            for (const def of EXERCISE_LIBRARY) {
              if (!keys.has(def.key)) elStore.put({ ...def })
            }
          }
        }
      }
    }
    req.onsuccess = () => { _db = req.result; resolve(_db) }
    req.onerror = () => reject(req.error)
  })
}

// ---- Simple notification so views can re-render on any data change ----------
const listeners = new Set()
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn) }
function changed() { listeners.forEach((fn) => fn()) }

// ---- CRUD helpers -----------------------------------------------------------
export async function all(store) {
  const db = await openDb()
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).getAll()
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function byIndex(store, index, value) {
  const db = await openDb()
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).index(index).getAll(value)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function get(store, id) {
  const db = await openDb()
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).get(id)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function add(store, value) {
  const db = await openDb()
  const id = await new Promise((res, rej) => {
    const r = db.transaction(store, 'readwrite').objectStore(store).add(value)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  changed()
  return id
}

export async function put(store, value) {
  const db = await openDb()
  await new Promise((res, rej) => {
    const r = db.transaction(store, 'readwrite').objectStore(store).put(value)
    r.onsuccess = () => res()
    r.onerror = () => rej(r.error)
  })
  changed()
}

export async function update(store, id, patch) {
  const cur = await get(store, id)
  if (!cur) return
  await put(store, { ...cur, ...patch })
}

export async function del(store, id) {
  const db = await openDb()
  await new Promise((res, rej) => {
    const r = db.transaction(store, 'readwrite').objectStore(store).delete(id)
    r.onsuccess = () => res()
    r.onerror = () => rej(r.error)
  })
  changed()
}

export async function clearAll() {
  const db = await openDb()
  const stores = ACTIVE_STORES.filter((name) => db.objectStoreNames.contains(name))
  await new Promise((res, rej) => {
    const t = db.transaction(stores, 'readwrite')
    for (const s of stores) t.objectStore(s).clear()
    t.oncomplete = () => res()
    t.onerror = () => rej(t.error)
  })
  changed()
}

// ---- Editable program & day types -------------------------------------------
export async function getDayTypes() {
  let days = await all('dayTypes')
  days = days
    .map((d) => ({ name: d.name, kind: normalizeKind(d.kind, d.name), weekday: d.weekday || '', order: d.order ?? 0 }))
    .filter((d) => SUPPORTED_SET.has(d.kind))
  if (!days.length) {
    for (const d of seedDayTypeRecords()) await put('dayTypes', d)
    days = seedDayTypeRecords()
  }
  return days.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name || '').localeCompare(b.name || ''))
}

function normalizeExercises(list) {
  return (list || []).map((e) => ({ ...e, tracking: inferTracking(e) }))
}

export async function getProgram() {
  const days = await getDayTypes()
  const custom = Object.fromEntries((await all('program')).map((r) => [r.dayType, r.exercises]))
  const out = {}
  for (const d of days) {
    const seedEx = DEFAULT_PROGRAM[d.name]?.exercises ?? []
    out[d.name] = {
      weekday: d.weekday || undefined,
      kind: d.kind,
      climbing: d.kind === 'climbing',
      exercises: normalizeExercises(custom[d.name] ?? seedEx),
      customised: d.name in custom,
      hasDefault: d.name in DEFAULT_PROGRAM,
    }
  }
  return out
}

export async function getExercisesFor(dayType) {
  return (await getProgram())[dayType]?.exercises ?? []
}

export async function saveDay(dayType, exercises) {
  await put('program', { dayType, exercises: normalizeExercises(exercises) })
}

export async function resetDay(dayType) {
  await del('program', dayType)
}

export async function addDayType({ name, kind = 'lifting', weekday = '' } = {}) {
  const days = await all('dayTypes')
  const nm = (name || '').trim()
  if (!nm || days.some((d) => d.name === nm)) return null
  const safeKind = SUPPORTED_SET.has(kind) ? kind : 'lifting'
  const order = days.reduce((m, d) => Math.max(m, d.order ?? 0), -1) + 1
  await put('dayTypes', { name: nm, kind: safeKind, weekday: weekday || '', order })
  return nm
}

export async function updateDayType(name, patch) {
  const { name: _ignore, ...rest } = patch || {}
  if (rest.kind && !SUPPORTED_SET.has(rest.kind)) delete rest.kind
  await update('dayTypes', name, rest)
}

export async function renameDayType(oldName, newName) {
  newName = (newName || '').trim()
  if (!newName) return false
  const days = await all('dayTypes')
  const rec = days.find((d) => d.name === oldName)
  if (!rec) return false
  if (newName === oldName) return true
  if (days.some((d) => d.name === newName)) return false
  const effectiveEx = (await getProgram())[oldName]?.exercises ?? []
  await put('dayTypes', { name: newName, kind: normalizeKind(rec.kind, newName), weekday: rec.weekday || '', order: rec.order ?? 0 })
  await del('dayTypes', oldName)
  await put('program', { dayType: newName, exercises: effectiveEx })
  if ((await all('program')).some((p) => p.dayType === oldName)) await del('program', oldName)
  for (const s of await all('sessions')) if (s.dayType === oldName) await put('sessions', { ...s, dayType: newName })
  changed()
  return true
}

export async function saveDayTypeOrder(orderedNames) {
  const byName = Object.fromEntries((await all('dayTypes')).map((d) => [d.name, d]))
  let i = 0
  for (const n of orderedNames) {
    const d = byName[n]
    if (d) await put('dayTypes', { ...d, order: i++ })
  }
}

export async function deleteDayType(name) {
  if ((await all('sessions')).some((s) => s.dayType === name)) return false
  await del('dayTypes', name)
  if ((await all('program')).some((x) => x.dayType === name)) await del('program', name)
  changed()
  return true
}

// ---- Exercise library (user-managed, canonical keys) -------------------------
const slugKey = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'exercise'

export async function getExerciseLibrary() {
  let lib = await all('exerciseLibrary')
  if (!lib.length) {
    for (const e of EXERCISE_LIBRARY) await put('exerciseLibrary', { ...e })
    lib = await all('exerciseLibrary')
  }
  return lib
    .map((e) => ({ ...e, tracking: inferTracking(e) }))
    .sort((a, b) => (a.muscle || '').localeCompare(b.muscle || '') || (a.name || '').localeCompare(b.name || ''))
}

export async function addLibraryEntry({ name, muscle = '', tracking = 'weighted', sets = 3, rir = '1–2', rest = 240, unilateral, toFailure } = {}) {
  const nm = (name || '').trim()
  if (!nm) return null
  const taken = new Set((await all('exerciseLibrary')).map((e) => e.key))
  let key = slugKey(nm), n = 2
  while (taken.has(key)) key = `${slugKey(nm)}_${n++}`
  const entry = {
    key, name: nm, muscle,
    tracking: (tracking === 'bodyweight' || tracking === 'isometric') ? tracking : 'weighted',
    sets, rir, rest,
  }
  if (unilateral) entry.unilateral = true
  if (toFailure) entry.toFailure = true
  await put('exerciseLibrary', entry)
  return entry
}

export async function updateLibraryEntry(key, patch) {
  const { key: _ignore, ...rest } = patch || {}
  await update('exerciseLibrary', key, rest)
}

export async function deleteLibraryEntry(key) { await del('exerciseLibrary', key) }

// ---- Temporary (date-scoped) exercises ---------------------------------------
const sessionExId = (date, dayType) => `${date}|${dayType}`

export async function getSessionExercises(date, dayType) {
  const rec = await get('sessionExercises', sessionExId(date, dayType))
  return normalizeExercises(rec?.exercises ?? [])
}

export async function saveSessionExercises(date, dayType, exercises) {
  if (exercises.length) {
    await put('sessionExercises', {
      id: sessionExId(date, dayType),
      date, dayType,
      exercises: normalizeExercises(exercises),
    })
  } else {
    await del('sessionExercises', sessionExId(date, dayType))
  }
}

export async function deleteSession(id) {
  const sets = await byIndex('sets', 'sessionId', id)
  const db = await openDb()
  await new Promise((res, rej) => {
    const t = db.transaction(['sessions', 'sets'], 'readwrite')
    for (const s of sets) t.objectStore('sets').delete(s.id)
    t.objectStore('sessions').delete(id)
    t.oncomplete = () => res()
    t.onerror = () => rej(t.error)
  })
  changed()
}

// ---- Export / Import --------------------------------------------------------
export const SCHEMA_VERSION = 7

function isSupportedSession(s, sessionSets, dayKindMap) {
  const climbing = normalizeClimbing(s)
  if (climbing) return true
  if (sessionSets.length > 0) return true
  const kind = dayKindMap[s.dayType]
  if (kind && SUPPORTED_SET.has(kind)) return true
  if (s.martial || s.cardio) return false
  return false
}

export async function exportData() {
  const [dayTypes, program, exerciseLibrary, sessionExercises, injuries, sessions, sets, readiness] = await Promise.all([
    getDayTypes(), all('program'), getExerciseLibrary(), all('sessionExercises'),
    all('injuries'), all('sessions'), all('sets'), all('readiness'),
  ])
  const setsBySession = {}
  for (const s of sets) (setsBySession[s.sessionId] ??= []).push(s)
  const dayKindMap = Object.fromEntries(dayTypes.map((d) => [d.name, d.kind]))

  return {
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    app: 'workout-tracker',
    day_types: dayTypes.map((d) => ({
      name: d.name, kind: d.kind, weekday: d.weekday || '', order: d.order ?? 0,
    })),
    program: program
      .filter((p) => p.dayType in dayKindMap)
      .map((p) => ({ day_type: p.dayType, exercises: normalizeExercises(p.exercises) })),
    exercise_library: exerciseLibrary
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map((e) => ({
        key: e.key, name: e.name || '', muscle: e.muscle || '',
        tracking: inferTracking(e),
        sets: e.sets ?? null, rir: e.rir ?? '', rest: e.rest ?? null,
        unilateral: !!e.unilateral, to_failure: !!e.toFailure,
      })),
    session_exercises: sessionExercises
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((x) => ({ date: x.date, day_type: x.dayType, exercises: normalizeExercises(x.exercises) })),
    injuries: injuries
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((i) => ({
        date: i.date, area: i.area || '', side: i.side || null,
        severity: i.severity ?? null, status: i.status || 'active',
        note: i.note || '', resolved_date: i.resolvedDate || null,
      })),
    sessions: sessions
      .filter((s) => isSupportedSession(s, setsBySession[s.id] || [], dayKindMap))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((s) => ({
        date: s.date,
        day_type: s.dayType,
        notes: s.notes || '',
        climbing: normalizeClimbing(s),
        sets: (setsBySession[s.id] || [])
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map((x) => ({
            exercise_key: x.exerciseKey,
            exercise_name: x.exerciseName,
            set_index: x.setIndex,
            side: x.side ?? null,
            is_drop_set: !!x.isDropSet,
            weight: x.weight,
            reps: x.reps,
            rir: x.rir,
          })),
      })),
    readiness: readiness
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((r) => ({
        date: r.date,
        readiness: r.readiness,
        soreness: r.soreness,
        sleep_hours: r.sleep_hours,
        note: r.note || '',
      })),
  }
}

export async function importData(doc) {
  if (!doc || typeof doc !== 'object') throw new Error('Not a valid backup file.')
  if (doc.schema_version > SCHEMA_VERSION)
    throw new Error(`Backup schema v${doc.schema_version} is newer than this app (v${SCHEMA_VERSION}).`)

  // Day types — filter & normalize legacy v1–v6 entries (ignore martial/cardio).
  if (Array.isArray(doc.day_types)) {
    for (const d of await all('dayTypes')) await del('dayTypes', d.name)
    let i = 0
    for (const d of doc.day_types) {
      if (!d || !d.name) continue
      const kind = normalizeKind(d.kind, d.name)
      if (!SUPPORTED_SET.has(kind)) continue
      await put('dayTypes', { name: d.name, kind, weekday: d.weekday || '', order: d.order ?? i++ })
    }
  }

  for (const p of doc.program || []) {
    if (p.day_type) await put('program', { dayType: p.day_type, exercises: normalizeExercises(p.exercises) })
  }

  if (Array.isArray(doc.exercise_library)) {
    for (const e of await all('exerciseLibrary')) await del('exerciseLibrary', e.key)
    for (const e of doc.exercise_library) {
      if (!e || !e.key) continue
      const rec = {
        key: e.key, name: e.name || e.key, muscle: e.muscle || '',
        tracking: inferTracking(e),
        sets: e.sets ?? 3, rir: e.rir ?? '', rest: e.rest ?? 240,
      }
      if (e.unilateral) rec.unilateral = true
      if (e.to_failure) rec.toFailure = true
      await put('exerciseLibrary', rec)
    }
  }

  if (Array.isArray(doc.session_exercises)) {
    for (const x of await all('sessionExercises')) await del('sessionExercises', x.id)
    for (const x of doc.session_exercises) {
      if (x && x.date && x.day_type) await saveSessionExercises(x.date, x.day_type, x.exercises || [])
    }
  }

  if (Array.isArray(doc.injuries)) {
    for (const i of await all('injuries')) await del('injuries', i.id)
    for (const i of doc.injuries) {
      if (!i || !i.date) continue
      await add('injuries', {
        date: i.date, area: i.area || '', side: i.side || null,
        severity: i.severity ?? null, status: i.status || 'active',
        note: i.note || '', resolvedDate: i.resolved_date || null,
      })
    }
  }

  const existingSessions = await all('sessions')
  for (const s of doc.sessions || []) {
    const climbing = normalizeClimbing(s)
    const hasSets = Array.isArray(s.sets) && s.sets.length > 0
    // Skip legacy martial / running sessions that have neither sets nor climbing data.
    if ((s.martial || s.cardio) && !hasSets && !climbing) continue

    for (const e of existingSessions.filter((e) => e.date === s.date && e.dayType === s.day_type)) {
      await deleteSession(e.id)
    }
    const sessionId = await add('sessions', {
      date: s.date, dayType: s.day_type, notes: s.notes || '',
      climbing,
    })
    let order = 0
    for (const x of s.sets || []) {
      await add('sets', {
        sessionId, exerciseKey: x.exercise_key, exerciseName: x.exercise_name,
        setIndex: x.set_index, side: x.side ?? null, isDropSet: !!x.is_drop_set,
        weight: x.weight, reps: x.reps, rir: x.rir, order: order++,
      })
    }
  }

  const existingReadiness = await all('readiness')
  for (const r of doc.readiness || []) {
    const e = existingReadiness.find((x) => x.date === r.date)
    if (e) await del('readiness', e.id)
    await add('readiness', {
      date: r.date, readiness: r.readiness, soreness: r.soreness,
      sleep_hours: r.sleep_hours, note: r.note || '',
    })
  }
  changed()
}

export function todayISO() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

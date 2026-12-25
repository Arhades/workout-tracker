import { el, clear, mount } from '../dom.js'
import * as db from '../db.js'
import { KIND_LABEL, SUPPORTED_KINDS } from '../program.js'
import { icon } from '../components/icons.js'

const WD_OPTS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export async function SettingsView(ctx, { initialSection = 'main', onBack } = {}) {
  const root = el('div')
  let section = initialSection // 'main' | 'days' | 'library'
  let libSearch = ''

  async function doExport(suffix = '') {
    const data = await db.exportData()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = el('a', { href: url, download: `workout-backup-${db.todayISO()}${suffix}.json` })
    a.click()
    URL.revokeObjectURL(url)
    ctx.toast('Backup exported')
  }

  async function doImport(file) {
    try {
      const doc = JSON.parse(await file.text())
      if (!confirm('Import this backup? Matching sessions/check-ins will be replaced. A safety backup downloads first.')) return
      await doExport('-pre-import')
      await db.importData(doc)
      ctx.toast('Backup imported'); refresh()
    } catch (err) {
      alert('Import failed: ' + err.message)
    }
  }

  async function clearAllData() {
    if (!confirm('Delete ALL local data? Export a backup first — this cannot be undone.')) return
    if (!confirm('Really delete everything?')) return
    await db.clearAll()
    ctx.toast('All data cleared'); refresh()
  }

  // ---- Manage Days sub-view -------------------------------------------------
  async function renderDays() {
    ctx.setTopbar({ title: 'Manage days', showSettings: false, onBack: () => { section = 'main'; refresh() } })
    const days = await db.getDayTypes()
    const names = days.map((d) => d.name)

    const moveDay = async (idx, dir) => {
      const j = idx + dir
      if (j < 0 || j >= names.length) return
      const arr = [...names]
      ;[arr[idx], arr[j]] = [arr[j], arr[idx]]
      await db.saveDayTypeOrder(arr); refresh()
    }

    const row = (d, idx) => {
      const nameInput = el('input', { value: d.name })
      nameInput.addEventListener('change', async () => {
        const nn = nameInput.value.trim()
        if (!nn || nn === d.name) { nameInput.value = d.name; return }
        const ok = await db.renameDayType(d.name, nn)
        if (!ok) { ctx.toast('Name taken or invalid'); nameInput.value = d.name; return }
        ctx.toast('Renamed'); refresh()
      })
      const kindSel = el('select', SUPPORTED_KINDS.map((k) =>
        el('option', { value: k, selected: d.kind === k }, KIND_LABEL[k])))
      kindSel.addEventListener('change', async () => {
        await db.updateDayType(d.name, { kind: kindSel.value })
        ctx.toast('Updated'); refresh()
      })
      const wdSel = el('select', WD_OPTS.map((w) =>
        el('option', { value: w, selected: (d.weekday || '') === w }, w || '— any —')))
      wdSel.addEventListener('change', async () => {
        await db.updateDayType(d.name, { weekday: wdSel.value })
        ctx.toast('Updated')
      })
      const remove = async () => {
        const ok = await db.deleteDayType(d.name)
        if (!ok) { ctx.toast('Has logged sessions — rename instead'); return }
        ctx.toast('Day deleted'); refresh()
      }

      return el('div.card.tight',
        el('div.row.between',
          el('div', { style: { flex: '1 1 auto' } }, nameInput),
          el('div.spread', { style: { flex: '0 0 auto' } },
            el('button.btn.ghost.sm', { onclick: () => moveDay(idx, -1), disabled: idx === 0 }, '↑'),
            el('button.btn.ghost.sm', { onclick: () => moveDay(idx, 1), disabled: idx === names.length - 1 }, '↓'),
            el('button.btn.danger.sm', { onclick: remove }, '✕'))),
        el('div.grid2', { style: { marginTop: '8px' } },
          el('div', el('label', 'Type'), kindSel),
          el('div', el('label', 'Weekday'), wdSel)))
    }

    const addName = el('input', { placeholder: 'New day — e.g. Upper, Skill Day, Lead' })
    const addKind = el('select', SUPPORTED_KINDS.map((k) => el('option', { value: k }, KIND_LABEL[k])))
    const addWd = el('select', WD_OPTS.map((w) => el('option', { value: w }, w || '— any —')))
    const add = async () => {
      const nm = addName.value.trim()
      if (!nm) { ctx.toast('Name the day'); return }
      const created = await db.addDayType({ name: nm, kind: addKind.value, weekday: addWd.value })
      if (!created) { ctx.toast('Name already exists'); return }
      ctx.toast('Day added'); refresh()
    }

    clear(root)
    mount(root,
      el('p.sub', 'Gym, Calisthenics, and Climbing days. Renaming keeps all logged history attached.'),
      days.map(row),
      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Add day'),
        addName,
        el('div.grid2', { style: { marginTop: '8px' } },
          el('div', el('label', 'Type'), addKind),
          el('div', el('label', 'Weekday'), addWd)),
        el('button.btn.primary.full', { style: { marginTop: '10px' }, onclick: add }, '+ Add day')))
  }

  // ---- Exercise Library sub-view --------------------------------------------
  async function renderLibrary() {
    ctx.setTopbar({ title: 'Exercise library', showSettings: false, onBack: () => { section = 'main'; refresh() } })
    const library = await db.getExerciseLibrary()

    const listHost = el('div')
    const searchInput = el('input', { placeholder: 'Filter exercises…', value: libSearch })

    const libRow = (e) => {
      const patch = (p) => db.updateLibraryEntry(e.key, p)
      const bind = (input, key, numeric) => {
        input.addEventListener('change', () => {
          const v = input.value.trim()
          patch({ [key]: numeric ? (v === '' ? '' : Number(v)) : v })
        })
        return input
      }
      const trackSel = el('select', [
        el('option', { value: 'weighted', selected: e.tracking === 'weighted' }, 'Weighted'),
        el('option', { value: 'bodyweight', selected: e.tracking === 'bodyweight' }, 'Bodyweight'),
        el('option', { value: 'isometric', selected: e.tracking === 'isometric' }, 'Isometric'),
      ])
      trackSel.addEventListener('change', () => patch({ tracking: trackSel.value }))

      const check = (labelText, key) => {
        const cb = el('input', { type: 'checkbox' }); cb.checked = !!e[key]
        cb.addEventListener('change', () => patch({ [key]: cb.checked || undefined }))
        return el('label.chk', cb, el('span', labelText))
      }

      const remove = async () => {
        if (!confirm(`Remove “${e.name}” from the library? Logged history and templates are kept.`)) return
        await db.deleteLibraryEntry(e.key)
        ctx.toast('Removed'); refresh()
      }

      return el('div.card.tight',
        el('div.row.between',
          el('div', { style: { flex: '1 1 auto' } }, bind(el('input', { value: e.name || '', placeholder: 'Name' }), 'name')),
          el('button.btn.danger.sm', { onclick: remove }, '✕')),
        el('div.grid2', { style: { marginTop: '8px' } },
          el('div', el('label', 'Muscle'), bind(el('input', { value: e.muscle || '', placeholder: 'Muscle' }), 'muscle')),
          el('div', el('label', 'Tracking'), trackSel)),
        el('div.grid3', { style: { marginTop: '8px' } },
          el('div', el('label', 'Sets'), bind(el('input', { inputmode: 'numeric', value: e.sets ?? '' }), 'sets', true)),
          el('div', el('label', 'RIR'), bind(el('input', { value: e.rir ?? '' }), 'rir')),
          el('div', el('label', 'Rest (s)'), bind(el('input', { inputmode: 'numeric', value: e.rest ?? '' }), 'rest', true))),
        el('div.spread', { style: { marginTop: '8px' } },
          check('Unilateral L/R', 'unilateral'),
          check('To failure', 'toFailure')),
        el('div.muted', { style: { fontSize: '11px', marginTop: '6px' } }, `key: ${e.key}`))
    }

    const paintList = () => {
      const q = libSearch.trim().toLowerCase()
      const visible = q
        ? library.filter((e) => (e.name + ' ' + (e.muscle || '') + ' ' + e.tracking).toLowerCase().includes(q))
        : library
      clear(listHost)
      mount(listHost, visible.length ? visible.map(libRow) : el('div.empty', 'No matching exercises.'))
    }
    searchInput.addEventListener('input', (e) => { libSearch = e.target.value; paintList() })
    paintList()

    const newName = el('input', { placeholder: 'New exercise name' })
    const newMuscle = el('input', { placeholder: 'Muscle (optional)' })
    const newTrack = el('select', [
      el('option', { value: 'weighted' }, 'Weighted'),
      el('option', { value: 'bodyweight' }, 'Bodyweight'),
      el('option', { value: 'isometric' }, 'Isometric'),
    ])
    const add = async () => {
      if (!newName.value.trim()) { ctx.toast('Name the exercise'); return }
      await db.addLibraryEntry({ name: newName.value, muscle: newMuscle.value.trim(), tracking: newTrack.value })
      ctx.toast('Added to library'); refresh()
    }

    clear(root)
    mount(root,
      el('div.card.tight', el('label', 'Search'), searchInput),
      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Add exercise'),
        newName,
        el('div.grid2', { style: { marginTop: '8px' } },
          el('div', el('label', 'Muscle'), newMuscle),
          el('div', el('label', 'Tracking'), newTrack)),
        el('button.btn.primary.full', { style: { marginTop: '10px' }, onclick: add }, '+ Add to library')),
      listHost)
  }

  // ---- Main Settings view ---------------------------------------------------
  async function renderMain() {
    ctx.setTopbar({ title: 'Settings', showSettings: false, onBack })
    const [sessions, sets, readiness, library, injuries, dayTypes] = await Promise.all([
      db.all('sessions'), db.all('sets'), db.all('readiness'),
      db.getExerciseLibrary(), db.all('injuries'), db.getDayTypes(),
    ])
    const fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true })
    fileInput.addEventListener('change', (e) => {
      if (e.target.files[0]) doImport(e.target.files[0])
      e.target.value = ''
    })

    clear(root)
    mount(root,
      el('div.card',
        el('label', { style: { marginBottom: '2px' } }, 'Program'),
        el('button.setting-row', { onclick: () => { section = 'days'; refresh() } },
          el('span', `Manage days (${dayTypes.length})`),
          el('span.ico.muted', { html: icon('chevronRight', 18) })),
        el('button.setting-row', { onclick: () => { section = 'library'; refresh() } },
          el('span', `Exercise library (${library.length})`),
          el('span.ico.muted', { html: icon('chevronRight', 18) }))),

      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Backup & restore'),
        el('div.kv', el('span', 'Sessions'), el('strong.num', String(sessions.length))),
        el('div.kv', el('span', 'Logged sets'), el('strong.num', String(sets.filter((s) => s.reps != null).length))),
        el('div.kv', el('span', 'Readiness check-ins'), el('strong.num', String(readiness.length))),
        el('div.kv', el('span', 'Injury entries'), el('strong.num', String(injuries.length))),
        el('div.kv', el('span', 'Export schema'), el('span.muted.num', `v${db.SCHEMA_VERSION}`)),
        el('div.grid2', { style: { marginTop: '12px' } },
          el('button.btn.primary', { onclick: () => doExport() },
            el('span.ico', { html: icon('download', 16) }), 'Export JSON'),
          el('button.btn', { onclick: () => fileInput.click() },
            el('span.ico', { html: icon('upload', 16) }), 'Import JSON')),
        el('p.muted', { style: { fontSize: '12px', margin: '8px 0 0' } },
          'Local-only storage. Back up regularly — imports auto-download a safety snapshot first.'),
        fileInput),

      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Install on iPhone'),
        el('ol.muted', { style: { fontSize: '13px', paddingLeft: '18px', margin: 0, lineHeight: '1.65' } },
          el('li', { html: 'Open in <strong>Safari</strong>.' }),
          el('li', { html: 'Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.' }),
          el('li', 'Runs full-screen and offline.'))),

      el('div.card',
        el('h2', { style: { marginTop: 0 } }, 'Danger zone'),
        el('button.btn.danger.full', { onclick: clearAllData }, 'Delete all local data')))
  }

  async function refresh() {
    if (section === 'days') return renderDays()
    if (section === 'library') return renderLibrary()
    return renderMain()
  }

  await refresh()
  return root
}

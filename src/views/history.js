import { el, clear, mount, fmtDate } from '../dom.js'
import * as db from '../db.js'
import { KIND_LABEL, CLIMBING_STYLE_LABEL } from '../program.js'
import { kindByDayMap } from '../load.js'
import { icon } from '../components/icons.js'

export async function HistoryView(ctx) {
  const root = el('div')
  let filter = 'all' // 'all' | 'lifting' | 'calisthenics' | 'climbing'

  async function refresh() {
    ctx.setTopbar({ title: 'History' })
    const [sessions, sets, dayTypes] = await Promise.all([
      db.all('sessions'), db.all('sets'), db.getDayTypes(),
    ])
    const kindMap = kindByDayMap(dayTypes)
    const setsBySession = {}
    for (const s of sets) if (s.reps != null) (setsBySession[s.sessionId] ??= []).push(s)

    const enriched = sessions.map((s) => {
      const climbing = db.normalizeClimbing(s)
      const sSets = setsBySession[s.id] || []
      const kind = kindMap[s.dayType] || (climbing ? 'climbing' : null)
      // Skip legacy martial / running sessions that have neither sets nor climbing data.
      if (!kind && !sSets.length && !climbing) return null
      return { session: s, sets: sSets, climbing, kind: kind || 'lifting' }
    }).filter(Boolean).sort((a, b) => (a.session.date < b.session.date ? 1 : a.session.date > b.session.date ? -1 : (b.session.id - a.session.id)))

    const visible = filter === 'all' ? enriched : enriched.filter((x) => x.kind === filter)

    const seg = el('div.seg',
      [
        ['all', 'All'],
        ['lifting', 'Gym'],
        ['calisthenics', 'Calis'],
        ['climbing', 'Climbing'],
      ].map(([id, label]) => el('button', {
        class: filter === id ? 'active' : '',
        onclick: () => { filter = id; refresh() },
      }, label)))

    const cardFor = ({ session, sets: sSets, climbing, kind }) => {
      let summary = ''
      if (kind === 'climbing' && climbing) {
        const sendTxt = climbing.sends.map((x) => `${x.grade}${x.count > 1 ? `×${x.count}` : ''}${x.flash ? '⚡' : ''}`).join(', ')
        summary = [
          CLIMBING_STYLE_LABEL[climbing.style] || climbing.style,
          climbing.minutes && `${climbing.minutes} min`,
          sendTxt || climbing.gradesText,
          climbing.gripFatigue != null && `grip ${climbing.gripFatigue}/5`,
        ].filter(Boolean).join(' · ') || 'Climbing session'
      } else {
        const names = [...new Set(sSets.map((x) => x.exerciseName).filter(Boolean))]
        const preview = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '')
        summary = sSets.length
          ? `${sSets.length} set${sSets.length === 1 ? '' : 's'}${preview ? ` · ${preview}` : ''}`
          : 'No sets recorded'
      }

      const noteText = (climbing?.notes || session.notes || '').trim()
      return el('div.card.tight.clickable', { onclick: () => ctx.openSession(session.date, session.dayType) },
        el('div.row.between',
          el('div',
            el('div.exname', { style: { fontSize: '15px' } }, session.dayType),
            el('div.muted', { style: { fontSize: '12px', marginTop: '2px' } }, fmtDate(session.date))),
          el('div.row', { style: { gap: '6px' } },
            el('span.pill.kind-' + kind, KIND_LABEL[kind] || kind),
            el('span.ico.muted', { html: icon('chevronRight', 16) }))),
        el('div.num', { style: { fontSize: '13px', color: 'var(--text)', marginTop: '8px' } }, summary),
        noteText && el('div.muted', {
          style: { fontSize: '12px', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, noteText))
    }

    clear(root)
    mount(root,
      seg,
      visible.length
        ? visible.map(cardFor)
        : el('div.empty', filter === 'all' ? 'No logged sessions yet.' : `No ${KIND_LABEL[filter]?.toLowerCase() || filter} sessions yet.`))
  }

  await refresh()
  return root
}

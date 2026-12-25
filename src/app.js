import { el, clear } from './dom.js'
import { icon } from './components/icons.js'
import { TrainView } from './views/train.js'
import { ProgressView } from './views/progress.js'
import { HistoryView } from './views/history.js'
import { SettingsView } from './views/settings.js'

const TABS = [
  { id: 'train', label: 'Train', ico: 'dumbbell', view: TrainView },
  { id: 'progress', label: 'Progress', ico: 'chart', view: ProgressView },
  { id: 'history', label: 'History', ico: 'clock', view: HistoryView },
]

const topbar = el('header.topbar')
const content = el('main.content')
const timerHost = el('div') // persistent host for the fixed rest-timer pill

let toastTimer = null
function toast(msg) {
  const node = el('div.toast', msg)
  document.body.append(node)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.remove(), 2200)
}

let active = 'train'
let inSettings = false
let pendingSession = null // { date, dayType } when jumping from History -> Train

function setTopbar({ title = '', actions = [], showSettings = true, onBack = null } = {}) {
  clear(topbar)
  const left = el('div.topbar-title',
    onBack && el('button.icon-btn', { title: 'Back', onclick: onBack, html: icon('arrowLeft', 20) }),
    el('span', title))
  const right = el('div.topbar-actions',
    actions,
    showSettings && el('button.icon-btn', { title: 'Settings', onclick: () => openSettings(), html: icon('settings', 20) }))
  topbar.append(left, right)
}

const tabButtons = TABS.map((t) =>
  el('button', { class: t.id === active ? 'active' : '', onclick: () => select(t.id) },
    el('span.ico', { html: icon(t.ico, 20) }),
    t.label))
const tabbar = el('nav.tabbar', tabButtons)

const ctx = {
  toast,
  timerHost,
  setTopbar,
  openSettings,
  openSession(date, dayType) {
    pendingSession = { date, dayType }
    select('train')
  },
  consumePendingSession() {
    const p = pendingSession
    pendingSession = null
    return p
  },
}

async function openSettings(initialSection = 'main') {
  inSettings = true
  clear(timerHost)
  tabbar.style.display = 'none'
  clear(content)
  content.append(el('div.empty', '…'))
  try {
    const node = await SettingsView(ctx, {
      initialSection,
      onBack: () => {
        inSettings = false
        tabbar.style.display = ''
        select(active)
      },
    })
    clear(content)
    content.append(node)
  } catch (err) {
    clear(content)
    content.append(el('div.card', { style: { color: 'var(--bad)' } },
      el('strong', 'Failed to load settings.'),
      el('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px', marginTop: '8px' } }, String(err && err.stack || err))))
  }
  window.scrollTo(0, 0)
}

async function select(id) {
  inSettings = false
  active = id
  tabbar.style.display = ''
  tabButtons.forEach((b, i) => b.classList.toggle('active', TABS[i].id === id))
  clear(timerHost) // stop any running rest timer when navigating away
  setTopbar({ title: TABS.find((t) => t.id === id)?.label || '' })
  clear(content)
  content.append(el('div.empty', '…'))
  try {
    const node = await TABS.find((t) => t.id === id).view(ctx)
    clear(content)
    content.append(node)
  } catch (err) {
    clear(content)
    content.append(el('div.card', { style: { color: 'var(--bad)' } },
      el('strong', 'Something broke rendering this tab.'),
      el('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px', marginTop: '8px' } }, String(err && err.stack || err))))
  }
  window.scrollTo(0, 0)
}

const app = el('div.app', topbar, content, timerHost, tabbar)
document.getElementById('root').append(app)
select('train')

// Register service worker for offline support (no-op when opened via file://).
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}

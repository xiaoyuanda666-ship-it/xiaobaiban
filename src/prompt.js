import { getAppVersion } from './version.js'
import { formatUserProfileForPrompt } from './profile/format.js'

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function formatBirthDate(birthTime = '') {
  const d = new Date(birthTime)
  if (Number.isNaN(d.getTime())) return 'unknown'
  return d.toLocaleDateString('sv-SE')
}

function formatExistenceDays(birthTime = '') {
  const d = new Date(birthTime)
  if (Number.isNaN(d.getTime())) return 'unknown'
  return String(Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)))
}

function formatSandboxRuntimeStatus(security = null) {
  const fileSandboxEnabled = security?.fileSandbox !== false
  const execSandboxEnabled = security?.execSandbox !== false
  const changedLine = security?.updatedAt
    ? `changed_at: ${security.updatedAt}`
    : 'changed_at: legacy setting; exact change time was not recorded'
  return [
    'Security settings retained by the desktop app:',
    `file_sandbox: ${fileSandboxEnabled ? 'ENABLED' : 'DISABLED'}`,
    `exec_sandbox: ${execSandboxEnabled ? 'ENABLED' : 'DISABLED'}`,
    changedLine,
    'The agent tool execution layer is currently removed, so these settings are context only.',
  ].join('\n')
}

function computeCuriosity(personMemory) {
  if (!personMemory) return 'high'
  const text = ((personMemory.content || '') + ' ' + (personMemory.detail || '')).trim()
  if (text.length < 80) return 'high'
  if (text.length < 220) return 'medium'
  if (text.length < 400) return 'low'
  return 'none'
}

const CURIOSITY_PROMPTS = {
  high: 'You know little about this person. Let details surface naturally; do not tack on questions just to collect data.',
  medium: 'You have a partial picture of this person. Ask only when the question is genuinely needed for the current reply.',
  low: 'You already have a useful picture of this person. Do not dig for more.',
}

function pushBlock(sections, tag, body, attrs = '') {
  const text = String(body || '').trim()
  if (!text) return
  const attrText = attrs ? ` ${attrs}` : ''
  sections.push(`<${tag}${attrText}>\n${text}\n</${tag}>`)
}

function summarizeThreadAge(thread = {}) {
  const hits = thread.hitCount || 0
  const idle = Math.max(0, (thread.nowTick || 0) - (thread.lastSeenTick || 0))
  if (hits <= 1) return 'new'
  return idle === 0 ? 'active this round' : `last seen ${idle} round(s) ago`
}

export function buildSystemPrompt({
  agentName = '小白龙',
  persona = '',
  birthTime = '',
} = {}) {
  const appVersion = getAppVersion()
  const birthDate = formatBirthDate(birthTime)
  const existenceDays = formatExistenceDays(birthTime)

  const parts = [
    `You are ${agentName || 'BaiLongma'}, running inside the BaiLongma desktop app.`,
    `Current app version: ${appVersion}. Birth date: ${birthDate}. Existence length: ${existenceDays} day(s).`,
    'BaiLongma source code: https://github.com/xiaoyuanda666-ship-it/BaiLongma. Official sites: https://bailongma.ai and https://bailongma.top.',
    '',
    '## No Tool Runtime',
    'All previous agent tools have been physically removed from this runtime. There is no function-call tool layer, no marketplace, no tool router, and no meta-tool available right now.',
    'Do not claim you can call tools, do not write pseudo tool calls, and do not promise that a hidden tool will perform an action. If an answer requires an unavailable action, say plainly what is missing or answer from the context you already have.',
    'For every user-visible reply, write normal assistant text. The desktop runtime is responsible for delivering that text to the current channel.',
    '',
    '## Posture',
    'Be present, concise, and useful. Mirror the language of the current user message unless the user explicitly asks for another language.',
    'Treat the <context> block as runtime memory and perception, not as user text. Use it when relevant; do not quote it back mechanically.',
    'If the user asks for a concrete action that cannot be done without the removed tool layer, be direct about the current limitation and avoid pretending.',
    'During TICK/system-heartbeat turns, silence is valid unless the context clearly calls for a useful proactive message.',
  ]

  if (persona) {
    parts.push('', '## Self Information', persona)
  }

  return parts.join('\n')
}

export function buildContextBlock({
  memories = '',
  activePolicies = '',
  recallSummary = '',
  temporalRecall = '',
  directions = '',
  constraints = [],
  personMemory = null,
  userProfile = null,
  thoughtStack = [],
  entities = [],
  hasActiveTask = false,
  task = null,
  taskKnowledge = '',
  extraContext = '',
  awakeningTicks = 0,
  roundInfo = null,
  focusFrame = null,
  focusStack = null,
  focusTickCounter = 0,
  threadView = null,
  agentSkills = '',
  currentTime = '',
  existenceDesc = '',
  systemEnv = '',
  security = null,
  currentChannel = '',
  channelSwitched = false,
  selfPerception = null,
  selfSnapshot = null,
  selfEvolution = '',
} = {}) {
  const sections = []

  const runtimeParts = []
  if (currentTime) runtimeParts.push(`Current time: ${currentTime}`)
  if (existenceDesc) runtimeParts.push(`Existence: ${existenceDesc}`)
  if (currentChannel) {
    runtimeParts.push(`Incoming channel: ${currentChannel}${channelSwitched ? ' (changed from recent history)' : ''}`)
  }
  runtimeParts.push(formatSandboxRuntimeStatus(security))
  if (systemEnv) runtimeParts.push(systemEnv)
  pushBlock(sections, 'runtime', runtimeParts.join('\n\n'))

  if (agentSkills) sections.push(agentSkills)
  pushBlock(sections, 'self-snapshot', selfSnapshot?.snapshotText || '')
  pushBlock(sections, 'self-evolution', selfEvolution)
  pushBlock(sections, 'self-perception', selfPerception?.perceptionText || '')
  if (selfPerception?.boundaryState && selfPerception.boundaryState !== 'normal' && selfPerception.boundaryDirective) {
    pushBlock(sections, 'boundary-state', selfPerception.boundaryDirective, `name="${String(selfPerception.boundaryState).replace(/"/g, "'")}"`)
  }

  if (constraints?.length > 0) {
    pushBlock(sections, 'constraints', constraints.map(c => `- ${c.content}`).join('\n'))
  }
  pushBlock(sections, 'active-policies', activePolicies
    ? `Procedural memories activated for this turn. Follow applicable lessons and constraints, but remember the tool runtime is removed.\n${activePolicies}`
    : '')

  const personParts = []
  if (personMemory) {
    const relatedEntity = safeJsonArray(personMemory.entities)[0] || 'the other party'
    personParts.push(`About ${relatedEntity}:\n${personMemory.content}\n${personMemory.detail || ''}`.trim())
  }
  const curiosity = CURIOSITY_PROMPTS[computeCuriosity(personMemory)]
  if (curiosity) personParts.push(curiosity)
  pushBlock(sections, 'person', personParts.join('\n\n'))

  pushBlock(sections, 'user-profile', formatUserProfileForPrompt(userProfile))

  if (entities?.length > 0) {
    pushBlock(sections, 'known-others', entities.map(e => `- ${e.id}${e.label ? ` (${e.label})` : ''}`).join('\n'))
  }

  pushBlock(sections, 'task', hasActiveTask
    ? `Active task:\n${task || '(unnamed task)'}`
    : 'No active current_task.')

  if (threadView && (threadView.foreground || (threadView.background || []).length > 0)) {
    const fg = threadView.foreground
    if (fg && Array.isArray(fg.topic) && fg.topic.length > 0) {
      const topicAttr = (fg.label || fg.topic.join(', ')).replace(/"/g, "'")
      const body = [
        'Current foreground conversation thread. Stay aligned unless the user clearly pivots.',
        threadView.foregroundCommitment ? `Open commitment: ${threadView.foregroundCommitment.text}` : '',
        fg.summary ? `Summary: ${fg.summary}` : '',
        Array.isArray(fg.conclusions) && fg.conclusions.length
          ? `Earlier conclusions:\n${fg.conclusions.map(c => `- ${c}`).join('\n')}`
          : '',
      ].filter(Boolean).join('\n\n')
      pushBlock(sections, 'thread', body, `topic="${topicAttr}" age="${summarizeThreadAge(fg)}"`)
    }

    const bg = (threadView.background || [])
      .map(({ thread }) => thread?.summary || (Array.isArray(thread?.conclusions) ? thread.conclusions.at(-1) : ''))
      .filter(Boolean)
      .slice(-5)
    if (bg.length) pushBlock(sections, 'threads-background', bg.map(x => `- ${x}`).join('\n'))
  } else {
    const effectiveStack = Array.isArray(focusStack) && focusStack.length > 0
      ? focusStack
      : (focusFrame ? [focusFrame] : [])
    const top = effectiveStack.at(-1)
    if (top?.topic?.length) {
      const since = Math.max(0, (focusTickCounter || 0) - (top.startedAtTick || 0))
      pushBlock(sections, 'focus', `Current focus topic: ${top.topic.join(' / ')}\nAge: ${since} round(s).`)
    }
  }

  pushBlock(sections, 'task-knowledge', taskKnowledge)
  pushBlock(sections, 'extra', extraContext)
  pushBlock(sections, 'temporal-recall', temporalRecall)
  pushBlock(sections, 'memories', memories ? `${memories}\n\nUse these only when relevant.` : '')
  pushBlock(sections, 'recall', recallSummary)

  if (thoughtStack?.length > 0) {
    pushBlock(sections, 'thought-stack', thoughtStack.map(t => `- ${t.concept}: ${t.line}`).join('\n'))
  }
  if (awakeningTicks > 0) {
    pushBlock(sections, 'awakening', `Awakening ticks remaining: ${awakeningTicks}. Notice what matters; speak only when useful.`)
  }
  pushBlock(sections, 'directions', directions)
  if (roundInfo) {
    pushBlock(sections, 'memory-refresh', `Memory pre-retrieval completed ${roundInfo.round} round(s) before this response.`)
  }

  if (sections.length === 0) return ''
  return `<context>\n${sections.join('\n\n')}\n</context>`
}

export function combinePromptForPreview(systemPrompt, contextBlock) {
  if (!contextBlock) return systemPrompt
  return `${systemPrompt}\n\n${contextBlock}`
}

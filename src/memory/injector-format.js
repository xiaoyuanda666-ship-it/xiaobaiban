function extractBodyPath(memory = {}) {
  if (memory.body_path) return memory.body_path
  try {
    const detail = JSON.parse(memory.detail || '{}')
    return detail.body_path || detail.path || null
  } catch {
    return null
  }
}

export function formatTemporalRecall(buckets) {
  if (!buckets || !Array.isArray(buckets.items) || buckets.items.length === 0) return ''
  const label = buckets.label || 'temporal recall'
  const lines = buckets.items.slice(0, 12).map(item => {
    const date = item.timestamp ? String(item.timestamp).slice(0, 10) : 'unknown date'
    return `- [${date}] ${item.content || item.summary || ''}`.trim()
  })
  return `[${label}]\n${lines.join('\n')}`
}

export function formatMemoriesForPrompt(memories, recallMemories = []) {
  const parts = []

  if (memories?.length > 0) {
    parts.push(memories.map(memory => {
      const typeLabel = memory.event_type ? `[${memory.event_type}] ` : ''
      const titlePart = memory.title ? `"${memory.title}" ` : ''
      const bodyPath = extractBodyPath(memory)
      const bodyHint = bodyPath ? `\n  Full text path retained in memory: ${bodyPath}` : ''
      const salienceMark = memory.salience >= 4 ? ` salience=${memory.salience}` : ''
      const date = memory.timestamp ? memory.timestamp.slice(0, 10) : 'unknown date'
      return `- [${date}${salienceMark}] ${typeLabel}${titlePart}${memory.content || ''}${bodyHint}`
    }).join('\n'))
  }

  if (recallMemories?.length > 0) {
    parts.push('[Recall details]\n' + recallMemories.map(memory => {
      const titlePart = memory.title ? `"${memory.title}" ` : ''
      const bodyPath = extractBodyPath(memory)
      const bodyHint = bodyPath ? `\n  Full text path retained in memory: ${bodyPath}` : ''
      const date = memory.timestamp ? memory.timestamp.slice(0, 10) : 'unknown date'
      return `- [${date}] ${titlePart}${memory.content || ''}\n  ${memory.detail || ''}${bodyHint}`
    }).join('\n'))
  }

  return parts.join('\n\n')
}

export function formatPrefetchedItems(prefetchedItems = []) {
  if (!prefetchedItems?.length) return ''
  const body = prefetchedItems.map(item => {
    const fetchedTime = item.fetched_at?.slice(11, 16) || ''
    return `[${item.source}] (${fetchedTime} already fetched)\n${item.content}`
  }).join('\n\n')
  return body + '\n\nThe data above has already been prefetched. Use it directly and phrase the response naturally.'
}

export function formatSceneManifest(manifest = []) {
  if (!manifest?.length) return ''
  const lines = manifest.map(s => {
    const flags = []
    if (s.focus) flags.push('focus')
    if (s.intent && s.intent !== 'inform') flags.push(s.intent)
    const tail = flags.length ? ` [${flags.join(', ')}]` : ''
    return `- id="${s.id}" kind=${s.kind}${tail}`
  })
  return `[Surfaces currently on screen]\n${lines.join('\n')}\nThese are existing app UI surfaces. The agent tool layer is removed, so treat them as context only.`
}

export function summarizeUISignals(signals = []) {
  if (!Array.isArray(signals) || signals.length === 0) return ''
  const lines = signals.slice(-12).map(signal => {
    const type = signal.type || 'ui_signal'
    const target = signal.target ? ` target=${signal.target}` : ''
    let payload = ''
    try {
      payload = signal.payload ? ` ${JSON.stringify(signal.payload).slice(0, 180)}` : ''
    } catch {}
    return `- ${type}${target}${payload}`
  })
  return `[Recent UI signals]\n${lines.join('\n')}`
}

export function formatTaskKnowledge(taskKnowledge = []) {
  if (!taskKnowledge?.length) return ''
  return taskKnowledge.map(memory => {
    const date = memory.timestamp ? memory.timestamp.slice(0, 10) : 'unknown date'
    const title = memory.title ? `${memory.title}: ` : ''
    const detail = memory.detail ? `\n${memory.detail}` : ''
    return `- [${date}] ${title}${memory.content || ''}${detail}`
  }).join('\n')
}

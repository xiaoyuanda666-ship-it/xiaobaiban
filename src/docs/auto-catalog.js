import { getProviderSummaries } from '../config.js'

export function buildToolCatalogText() {
  return [
    'No built-in agent tools are currently available.',
    'The previous tool schema tree, executor, router, and marketplace have been removed.',
    'Future tool-management primitives will be rebuilt from a clean design.',
  ].join('\n')
}

export function buildModelCatalogText() {
  const summaries = getProviderSummaries()
  const lines = []
  for (const [key, info] of Object.entries(summaries)) {
    if (key === 'custom') continue
    const ids = (info.models || []).filter(m => !m.deprecated).map(m => m.id)
    const def = info.defaultModel
    const others = ids.filter(id => id !== def)
    const modelStr = def
      ? `default ${def}${others.length ? '; also ' + others.join(', ') : ''}`
      : (ids.join(', ') || 'none')
    lines.push(`- ${info.label} (provider id: ${key}): ${modelStr}`)
  }
  lines.push('- Custom endpoint (custom): any OpenAI-compatible service with baseURL + model name.')
  return lines.join('\n')
}

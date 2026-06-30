export async function runConsolidator({ entity, memories } = {}) {
  if (!Array.isArray(memories) || memories.length === 0) {
    return { actions: 0, skipped: true }
  }

  console.log(`[consolidator] skipped for ${entity || 'unknown'}: agent memory tools have been removed`)
  return { actions: 0, skipped: true }
}

export async function runRecognizer(turn) {
  return runRecognizerBatch([turn])
}

export async function runRecognizerBatch(turns) {
  const count = Array.isArray(turns) ? turns.length : 0
  if (count > 0) {
    console.log(`[recognizer] skipped ${count} turn(s): agent memory tools have been removed`)
  }
  return []
}

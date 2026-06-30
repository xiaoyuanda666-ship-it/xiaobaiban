export const REVIEWER_PROMPT = ''
export const REVIEWER_TOOLS = []

export async function runWorkReview({ traceId = null } = {}) {
  return {
    pass: true,
    issues: [],
    summary: 'Work review skipped because the agent tool layer has been removed.',
    inconclusive: true,
    traceId,
  }
}

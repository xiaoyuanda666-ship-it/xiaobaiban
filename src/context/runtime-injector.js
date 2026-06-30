import { buildKeywordRuntimeContext } from './keyword-context.js'
import { buildHotspotPanelStateContext } from '../hotspots.js'
import { buildWorldcupPanelStateContext } from '../worldcup.js'
import { buildPersonCardRuntimeContext, buildPersonCardPanelStateContext } from '../person-cards.js'
import { buildDocRuntimeContext, buildDocPanelStateContext, detectDocTopic } from '../docs.js'

export async function runRuntimeInjector({
  message = '',
  task = null,
  taskKnowledge = '',
  memories = '',
  fastUserPath = false,
  signal = null,
} = {}) {
  const text = String(message || '')

  // 同步派生（无 await，无 IO，直接算）—— 放最前面让后面的 await 期间这些已就绪
  const hotspotStateText = buildHotspotPanelStateContext()
  const worldcupStateText = buildWorldcupPanelStateContext()
  const personCardStateText = buildPersonCardPanelStateContext()
  const personCardContextText = buildPersonCardRuntimeContext(text)
  const detectedDocTopic = detectDocTopic(text)
  const docStateText = buildDocPanelStateContext(detectedDocTopic)
  const docContextText = buildDocRuntimeContext(text)

  // Wave 1 优化：异步上下文并发跑，保留面板状态与轻量关键词上下文。
  const [
    keywordContextText,
  ] = await Promise.all([
    buildKeywordRuntimeContext(text),
  ])

  const hotspotContextText = ''
  const worldcupContextText = ''
  const weatherContextText = ''

  const taskExtraContextItems = []
  const taskExtraContextText = ''

  const contextParts = [
    keywordContextText,
    hotspotStateText,
    hotspotContextText,
    worldcupStateText,
    worldcupContextText,
    personCardStateText,
    personCardContextText,
    weatherContextText,
    docStateText,
    docContextText,
    taskExtraContextText,
  ].filter(Boolean)

  return {
    keywordContextText,
    hotspotStateText,
    hotspotContextText,
    worldcupStateText,
    worldcupContextText,
    personCardStateText,
    personCardContextText,
    weatherContextText,
    detectedDocTopic,
    docStateText,
    docContextText,
    taskExtraContextText,
    taskExtraContextItems,
    contextText: contextParts.join('\n\n'),
  }
}

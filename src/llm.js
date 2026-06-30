import OpenAI from 'openai'
import {
  config,
  MIMO_PROVIDER,
  ZHIPU_PROVIDER,
  getProviderModelFallbacks,
  shouldOmitSamplingForProviderModel,
  shouldSendThinkingDisabledForProviderModel,
  shouldUseMaxCompletionTokensForProviderModel,
  switchModel,
} from './config.js'
import { recordUsage, shouldThrottle } from './quota.js'
import { sanitizeAssistantReplyForDelivery, createAssistantReplyStreamSanitizer } from './runtime/markers.js'
import { beginTurn } from './runtime/turn-trace.js'

const STREAM_IDLE_TIMEOUT_MS = 45_000
const MAX_STREAM_RETRIES = 3

let client = null
let clientKey = null

function getClient() {
  const signature = `${config.provider}|${config.baseURL}|${config.apiKey}`
  if (client && clientKey === signature) return client
  if (!config.apiKey) {
    throw new Error('LLM has not been activated. Please configure an API key first.')
  }
  client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL })
  clientKey = signature
  return client
}

function createAbortError(reason = 'Aborted') {
  const err = new Error(String(reason || 'Aborted'))
  err.name = 'AbortError'
  return err
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw createAbortError(signal.reason || 'Aborted')
}

function shouldEnableDeepSeekThinking(thinking) {
  if (!thinking) return false
  if (config.model === 'deepseek-chat') return false
  return true
}

function normalizeTemperatureForProvider(temperature, model = config.model) {
  if (typeof temperature !== 'number') return temperature
  if (shouldOmitSamplingForProviderModel(config.provider, model)) return undefined
  if (config.provider !== ZHIPU_PROVIDER) return temperature
  return Math.max(0, Math.min(1, Number(temperature.toFixed(2))))
}

function buildChatCompletionRequestParams({
  messages,
  temperature,
  topP,
  maxTokens,
  thinking = true,
  model = config.model,
} = {}) {
  const providerTemperature = normalizeTemperatureForProvider(temperature, model)
  const requestParams = {
    model,
    messages,
    stream: true,
  }

  if (typeof providerTemperature === 'number') requestParams.temperature = providerTemperature
  if (config.provider !== ZHIPU_PROVIDER) requestParams.stream_options = { include_usage: true }
  if (
    typeof topP === 'number'
    && topP > 0
    && config.provider !== ZHIPU_PROVIDER
    && !shouldOmitSamplingForProviderModel(config.provider, model)
  ) {
    requestParams.top_p = topP
  }

  if (config.provider === 'deepseek') {
    const thinkingEnabled = shouldEnableDeepSeekThinking(thinking)
    requestParams.thinking = { type: thinkingEnabled ? 'enabled' : 'disabled' }
    if (thinkingEnabled) requestParams.reasoning_effort = 'high'
  } else if (!thinking && shouldSendThinkingDisabledForProviderModel(config.provider, model)) {
    requestParams.thinking = { type: 'disabled' }
  }

  if (maxTokens) {
    if (shouldUseMaxCompletionTokensForProviderModel(config.provider, model)) {
      requestParams.max_completion_tokens = maxTokens
    } else {
      requestParams.max_tokens = maxTokens
    }
  }

  return requestParams
}

function normalizeDeltaText(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map(part => typeof part === 'string' ? part : (part?.text || part?.content || ''))
      .join('')
  }
  return ''
}

async function streamOnce({
  messages,
  temperature,
  topP,
  maxTokens,
  thinking = true,
  signal,
  onStream,
  model = config.model,
} = {}) {
  const requestParams = buildChatCompletionRequestParams({
    model,
    messages,
    temperature,
    topP,
    maxTokens,
    thinking,
  })

  const reqController = new AbortController()
  const onCallerAbort = () => {
    try { reqController.abort(signal?.reason || 'Aborted') } catch {}
  }
  if (signal) {
    if (signal.aborted) reqController.abort(signal.reason || 'Aborted')
    else signal.addEventListener('abort', onCallerAbort, { once: true })
  }

  let idleTimer = null
  let idleFired = false
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleFired = true
      try { reqController.abort('stream idle timeout') } catch {}
    }, STREAM_IDLE_TIMEOUT_MS)
  }
  const cleanup = () => {
    if (idleTimer) clearTimeout(idleTimer)
    try { signal?.removeEventListener('abort', onCallerAbort) } catch {}
  }

  let fullContent = ''
  let fullReasoningContent = ''
  let textStreamStarted = false
  let thinkStreamStarted = false
  let usageTokens = 0
  const textSanitizer = createAssistantReplyStreamSanitizer()

  const emitText = (rawText) => {
    const cleanText = textSanitizer.push(rawText)
    if (!cleanText) return
    if (!textStreamStarted) {
      if (thinkStreamStarted) {
        onStream?.({ event: 'end', mode: 'think' })
        thinkStreamStarted = false
      }
      onStream?.({ event: 'start', mode: 'text' })
      textStreamStarted = true
    }
    onStream?.({ event: 'chunk', mode: 'text', text: cleanText })
  }

  const flushText = () => {
    const cleanText = textSanitizer.flush()
    if (!cleanText) return
    if (!textStreamStarted) {
      onStream?.({ event: 'start', mode: 'text' })
      textStreamStarted = true
    }
    onStream?.({ event: 'chunk', mode: 'text', text: cleanText })
  }

  try {
    armIdle()
    const stream = await getClient().chat.completions.create(requestParams, { signal: reqController.signal })
    for await (const chunk of stream) {
      armIdle()
      throwIfAborted(signal)

      if (chunk.usage?.total_tokens) usageTokens = chunk.usage.total_tokens
      const delta = chunk.choices?.[0]?.delta || {}

      const reasoning = normalizeDeltaText(
        delta.reasoning_content
        || delta.reasoning
        || delta.reasoning_text
        || delta.thinking
      )
      if (reasoning) {
        fullReasoningContent += reasoning
        if (!thinkStreamStarted && !textStreamStarted) {
          onStream?.({ event: 'start', mode: 'think' })
          thinkStreamStarted = true
        }
        if (thinkStreamStarted) onStream?.({ event: 'chunk', mode: 'think', text: reasoning })
      }

      const text = normalizeDeltaText(delta.content)
      if (text) {
        fullContent += text
        emitText(text)
      }
    }

    flushText()
    if (textStreamStarted) onStream?.({ event: 'end', mode: 'text' })
    if (thinkStreamStarted) onStream?.({ event: 'end', mode: 'think' })
    if (usageTokens > 0) recordUsage(usageTokens)

    return {
      content: sanitizeAssistantReplyForDelivery(fullContent),
      reasoningContent: fullReasoningContent,
      toolCalls: [],
      aborted: !!signal?.aborted,
    }
  } catch (err) {
    if (idleFired && !signal?.aborted) {
      const wrapped = new Error('stream idle timeout')
      wrapped.code = 'STREAM_IDLE_TIMEOUT'
      throw wrapped
    }
    if (signal?.aborted || err?.name === 'AbortError') throw createAbortError(signal?.reason || err?.message || 'Aborted')
    throw err
  } finally {
    cleanup()
  }
}

function isRetryableStreamError(err) {
  const msg = String(err?.message || '').toLowerCase()
  return err?.code === 'STREAM_IDLE_TIMEOUT'
    || err?.code === 'ECONNRESET'
    || err?.code === 'ETIMEDOUT'
    || err?.status === 408
    || err?.status === 409
    || err?.status === 429
    || err?.status >= 500
    || msg.includes('timeout')
    || msg.includes('socket')
    || msg.includes('network')
}

function sleep(ms) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    if (typeof timer.unref === 'function') timer.unref()
  })
}

async function streamOnceWithRetry(args) {
  let lastErr = null
  for (let attempt = 1; attempt <= MAX_STREAM_RETRIES; attempt++) {
    try {
      return await streamOnce(args)
    } catch (err) {
      lastErr = err
      if (args.signal?.aborted || !isRetryableStreamError(err) || attempt >= MAX_STREAM_RETRIES) break
      const delayMs = 600 * attempt
      args.onRetry?.({
        attempt,
        nextAttempt: attempt + 1,
        maxAttempts: MAX_STREAM_RETRIES,
        delayMs,
        error: err?.message || String(err),
      })
      await sleep(delayMs)
    }
  }
  throw lastErr
}

async function streamOnceWithModelFallback(args) {
  if (config.provider !== MIMO_PROVIDER) return await streamOnceWithRetry(args)
  const models = getProviderModelFallbacks(config.provider, args.model || config.model)
  if (models.length <= 1) return await streamOnceWithRetry({ ...args, model: models[0] || config.model })

  let lastErr = null
  for (const model of models) {
    try {
      const result = await streamOnceWithRetry({ ...args, model })
      if (model !== config.model) switchModel(model)
      return result
    } catch (err) {
      lastErr = err
      if (args.signal?.aborted || !isRetryableStreamError(err)) break
    }
  }
  throw lastErr
}

export function buildToolLoopStopNudge(reason, lastToolResult) {
  const last = lastToolResult
    ? ` Last observed result: ${lastToolResult.name || 'unknown'} -> ${String(lastToolResult.result || '').slice(0, 300)}`
    : ''
  return `Tool execution has been removed from this runtime, so the old tool loop cannot continue (${reason || 'no tool layer'}). Stop trying to call tools and answer from the available context.${last}`
}

export function buildUncertaintyCheckpointNudge(totalCalls) {
  return `Tool execution has been removed from this runtime. You have attempted ${totalCalls || 0} action step(s); pause, use the available context, and either answer directly or state what is missing.`
}

export async function callLLM({
  systemPrompt,
  message,
  messages: inputMessages = null,
  temperature = 0.5,
  topP = 0.9,
  maxTokens,
  thinking = true,
  signal,
  onStream,
  onRetry,
  toolContext = {},
  mustReply = false,
  silentSignal = false,
  localReply = false,
  _streamOnceForTest = null,
} = {}) {
  if (shouldThrottle()) {
    return { content: '（配额接近上限，等待窗口滚动）', toolResult: null, aborted: false, delivered: false }
  }

  const messages = inputMessages || [
    { role: 'system', content: systemPrompt || '' },
    { role: 'user', content: message || '' },
  ]
  const trace = beginTurn({
    label: toolContext?.currentChannel || (silentSignal ? 'silent' : (mustReply ? 'turn' : 'background')),
    model: config.model,
    provider: config.provider,
    tools: [],
    localReply,
    mustReply,
  })

  let result = null
  try {
    result = _streamOnceForTest
      ? await _streamOnceForTest({
          messages,
          toolSchemas: [],
          temperature,
          topP,
          maxTokens,
          thinking,
          signal,
          onStream,
        })
      : await streamOnceWithModelFallback({
          messages,
          temperature,
          topP,
          maxTokens,
          thinking,
          signal,
          onStream,
          onRetry,
        })

    const content = sanitizeAssistantReplyForDelivery(String(result?.content || ''))
    trace.recordRound({
      round: 0,
      inputOffset: messages.length,
      content,
      reasoningContent: result?.reasoningContent || '',
      toolCalls: [],
      aborted: !!result?.aborted,
    })
    trace.end({ messages, delivered: false, aborted: !!result?.aborted })
    return {
      content,
      toolResult: null,
      aborted: !!result?.aborted,
      delivered: false,
    }
  } catch (err) {
    trace.end({ messages, delivered: false, aborted: signal?.aborted || err?.name === 'AbortError' })
    throw err
  }
}

export const __internals = {
  buildChatCompletionRequestParams,
  streamOnce,
  streamOnceWithRetry,
  streamOnceWithModelFallback,
}

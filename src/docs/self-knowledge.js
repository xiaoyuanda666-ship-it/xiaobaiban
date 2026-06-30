import { buildModelCatalogText, buildToolCatalogText } from './auto-catalog.js'
import { getAppVersion } from '../version.js'

const APP_VERSION = getAppVersion()

export const SELF_KNOWLEDGE_TOPICS = {
  self_architecture: {
    id: 'self_architecture',
    title: 'BaiLongma Architecture',
    subtitle: 'Current Runtime Shape',
    icon: 'system',
    summary: `BaiLongma is an Electron + Node.js desktop agent UI system. Current version: ${APP_VERSION}. The previous built-in agent tool layer has been removed.`,
    sections: [
      {
        title: 'Current State',
        content: `The runtime now keeps the desktop shell, message loop, memory/context injection, model calls, voice/social delivery plumbing, panels, and document surfaces.

The old agent tool tree has been physically removed: no executor, no JSON schemas, no tool router, no marketplace, no file/shell/web/media/reminder/task tools, and no meta-tool. Future tools will be rebuilt from a clean design.`,
      },
      {
        title: 'LLM Path',
        content: `llm.js now performs plain streaming chat completion only. It does not pass tool schemas, parse tool calls, or execute tool results. The model is instructed to answer in plain text; the desktop runtime handles delivery.`,
      },
      {
        title: 'Tool Catalog',
        content: buildToolCatalogText(),
      },
      {
        title: 'Model Catalog',
        content: buildModelCatalogText(),
      },
    ],
  },
  ui_design: {
    id: 'ui_design',
    title: 'BaiLongma UI',
    subtitle: 'Desktop Surface System',
    icon: 'layout',
    summary: 'The UI shell remains: Brain UI, scene surfaces, panels, voice UI, and runtime previews are still ordinary desktop application features.',
    sections: [
      {
        title: 'Desktop UI',
        content: 'The application keeps its Electron windows, Brain UI, scene shell, document panels, person cards, hotspot/worldcup panels, voice controls, turn trace view, and local API.',
      },
      {
        title: 'Agent Tools',
        content: 'Agent-controllable UI tools were removed with the old tool layer. UI state can still be changed by normal application code and user interaction.',
      },
    ],
  },
}

export function detectSelfKnowledgeTopic(text) {
  if (!text) return null
  const t = String(text).toLowerCase()
  if (/(界面|ui|scene|brain.?ui|surface|面板|dashboard|turn.?trace|可视化|窗口|浮层)/i.test(t)) {
    return 'ui_design'
  }
  if (/(代码|架构|运行|怎么工作|内部|系统|模块|llm\.js|prompt\.js|memory|工具|capability|executor|self.?knowledge|自知识|bailongma)/i.test(t)) {
    return 'self_architecture'
  }
  return null
}

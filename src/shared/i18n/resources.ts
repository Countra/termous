import enUSWebSearch from './locales/en-US/web-search.json' with { type: 'json' }
import enUSNotes from './locales/en-US/notes.json' with { type: 'json' }
import zhCNNotes from './locales/zh-CN/notes.json' with { type: 'json' }
import enUSAppSearch from './locales/en-US/app-search.json' with { type: 'json' }
import zhCNAppSearch from './locales/zh-CN/app-search.json' with { type: 'json' }
import enUSCodingAgent from './locales/en-US/coding-agent.json' with { type: 'json' }
import zhCNCodingAgent from './locales/zh-CN/coding-agent.json' with { type: 'json' }
import zhCNWebSearch from './locales/zh-CN/web-search.json' with { type: 'json' }
import type { AppLanguage } from '#common/contracts'
import enUSTranslation from './locales/en-US/translation.json' with { type: 'json' }
import zhCNTranslation from './locales/zh-CN/translation.json' with { type: 'json' }
import enUSDesktopWorkflow from './locales/en-US/desktop-workflow.json' with { type: 'json' }
import zhCNDesktopWorkflow from './locales/zh-CN/desktop-workflow.json' with { type: 'json' }
import enUSAnalysisWorkspace from './locales/en-US/analysis-workspace.json' with { type: 'json' }
import zhCNAnalysisWorkspace from './locales/zh-CN/analysis-workspace.json' with { type: 'json' }
import enUSExtensions from './locales/en-US/extensions.json' with { type: 'json' }
import zhCNExtensions from './locales/zh-CN/extensions.json' with { type: 'json' }
import enUSLocalTools from './locales/en-US/local-tools.json' with { type: 'json' }
import zhCNLocalTools from './locales/zh-CN/local-tools.json' with { type: 'json' }
import zhCNPreparation from './locales/zh-CN/mcp-preparation.json' with { type: 'json' }
import enUSPreparation from './locales/en-US/mcp-preparation.json' with { type: 'json' }
import zhCNFileReview from './locales/zh-CN/file-review.json' with { type: 'json' }
import enUSFileReview from './locales/en-US/file-review.json' with { type: 'json' }
import zhCNAgentNavigation from './locales/zh-CN/agent-navigation.json' with { type: 'json' }
import enUSAgentNavigation from './locales/en-US/agent-navigation.json' with { type: 'json' }
import zhCNDeviceSharing from './locales/zh-CN/device-sharing.json' with { type: 'json' }
import enUSDeviceSharing from './locales/en-US/device-sharing.json' with { type: 'json' }
import zhCNRemoteFileTransfer from './locales/zh-CN/remote-file-transfer.json' with { type: 'json' }
import enUSRemoteFileTransfer from './locales/en-US/remote-file-transfer.json' with { type: 'json' }

export const defaultNamespace = 'translation'

export const resources = {
  'zh-CN': {
    [defaultNamespace]: { ...zhCNTranslation, appSearch: zhCNAppSearch, deviceSharing: zhCNDeviceSharing, remoteFileTransfer: zhCNRemoteFileTransfer, notes: zhCNNotes, codingAgent: zhCNCodingAgent, nav: { notes: zhCNNotes.title, ...zhCNTranslation.nav, 'coding-agent': zhCNCodingAgent.title }, agentNavigation: zhCNAgentNavigation, webSearch: zhCNWebSearch, fileReview: zhCNFileReview, localTools: zhCNLocalTools, mcpPreparation: zhCNPreparation, extensions: zhCNExtensions, settings: { ...zhCNTranslation.settings, tabMcp: 'MCP 服务', descriptions: { ...zhCNTranslation.settings.descriptions, extensions: zhCNExtensions.description } }, desktopWorkflow: { ...zhCNDesktopWorkflow, analysisWorkspace: zhCNAnalysisWorkspace } },
  },
  'en-US': {
    [defaultNamespace]: { ...enUSTranslation, appSearch: enUSAppSearch, deviceSharing: enUSDeviceSharing, remoteFileTransfer: enUSRemoteFileTransfer, notes: enUSNotes, codingAgent: enUSCodingAgent, nav: { notes: enUSNotes.title, ...enUSTranslation.nav, 'coding-agent': enUSCodingAgent.title }, agentNavigation: enUSAgentNavigation, webSearch: enUSWebSearch, fileReview: enUSFileReview, localTools: enUSLocalTools, mcpPreparation: enUSPreparation, extensions: enUSExtensions, settings: { ...enUSTranslation.settings, tabMcp: 'MCP server', descriptions: { ...enUSTranslation.settings.descriptions, extensions: enUSExtensions.description } }, desktopWorkflow: { ...enUSDesktopWorkflow, analysisWorkspace: enUSAnalysisWorkspace } },
  },
} as const satisfies Record<AppLanguage, Record<typeof defaultNamespace, object>>

export const supportedLanguages = Object.keys(resources) as AppLanguage[]

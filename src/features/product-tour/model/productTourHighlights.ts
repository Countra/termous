import type { ProductTourStepId } from './productTourTypes.ts'

// 每期只调整速览的编排并递增内容版本。保留固定标识，让旧记录和常驻专题的进度互不影响。
export const productTourHighlights = {
  id: 'highlights',
  version: 2,
  steps: [
    'terminalCompletion',
    'workbenchFiles',
    'workbenchNotes',
    'commandConsole',
    'deviceSharing',
    'fileDelivery',
    'hostEnvironments',
    'mountDevelopment',
    'remoteAutomation',
    'remoteViewing',
    'automationSource',
    'automationTrial',
    'automationVersions',
    'settingsUpdates',
  ] as const satisfies readonly [ProductTourStepId, ...ProductTourStepId[]],
} as const

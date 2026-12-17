export const cloudPasswordByteLimits = { min: 12, max: 256 } as const

export function newCloudPasswordLengthIssue(value: string) {
  const length = new TextEncoder().encode(value).length
  if (length < cloudPasswordByteLimits.min) return 'passwordTooShort'
  if (length > cloudPasswordByteLimits.max) return 'passwordTooLong'
}

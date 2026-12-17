const termousReleaseTagBaseURL = 'termous://release/desktop'

export function termousReleasePageUrl(version: string | null | undefined) {
  const normalizedVersion = version?.trim().replace(/^v(?=\d)/i, '') ?? ''
  if (!normalizedVersion) {
    return null
  }
  return `${termousReleaseTagBaseURL}/${encodeURIComponent(normalizedVersion)}`
}

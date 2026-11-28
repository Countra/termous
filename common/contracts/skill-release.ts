export const skillReleaseFile = 'release.json'

export interface SkillRelease {
  version: string
  previous?: { version: string; skills: Record<string, string> }
}

export function isSkillReleaseVersion(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim()
    && /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(value)
}

export function compareSkillReleaseVersions(left: string, right: string) {
  const rightParts = right.split('.').map(Number)
  for (const [index, part] of left.split('.').entries()) {
    const distance = Number(part) - rightParts[index]!
    if (distance) return distance
  }
  return 0
}

export function decodeSkillRelease(value: unknown): SkillRelease {
  if (!record(value) || !isSkillReleaseVersion(value.version) || Object.keys(value).some(key => key !== 'version' && key !== 'previous')) {
    throw new Error('AGENT_SKILLS_RELEASE_INVALID')
  }
  if (value.previous === undefined) return { version: value.version }
  const previous = value.previous
  if (!record(previous) || Object.keys(previous).length !== 2 || !isSkillReleaseVersion(previous.version)
    || compareSkillReleaseVersions(value.version, previous.version) <= 0 || !record(previous.skills)) {
    throw new Error('AGENT_SKILLS_RELEASE_INVALID')
  }
  const skills = Object.entries(previous.skills)
  if (skills.length === 0 || skills.length > 64 || skills.some(([name, digest]) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
    || name.length > 64 || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) {
    throw new Error('AGENT_SKILLS_RELEASE_INVALID')
  }
  return { version: value.version, previous: { version: previous.version, skills: previous.skills as Record<string, string> } }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

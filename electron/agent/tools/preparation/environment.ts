import { isRecord } from '../../contracts/validation.ts'
import { defaultValue, fail, rows, type Arguments, type PreparationContext } from './contracts.ts'

const prefix = 'termous.environments.'
const get = prefix + 'get'
const check = prefix + 'targets.check'
const bindings = prefix + 'templates.bindings.list'
const targetKey = 'environment-targets'
const maxTargets = 64

function revisionKey(id: unknown) { return 'environment:' + String(id) }

function observedRevision(ctx: PreparationContext, args: Arguments) {
  const snapshot = ctx.read(revisionKey(args.id))
  if (!snapshot?.reviewed || !Number.isSafeInteger(snapshot.revision)
    || args.expected_revision !== undefined && args.expected_revision !== snapshot.revision) {
    fail('AGENT_READ_REQUIRED', 'Read this environment and reconcile the observed version before continuing.', {
      kind: 'reread', tool: get, arguments: { id: args.id },
    })
  }
  args.expected_revision = snapshot.revision
  if (ctx.has('impact_token')) {
    if (typeof snapshot.impact_token !== 'string' || !snapshot.impact_token) {
      if (snapshot.links_reviewed) fail('AGENT_PREPARATION_PERMISSION_REQUIRED', 'The current caller cannot manage all links of this template.', 'user_action')
      fail('AGENT_READ_REQUIRED', 'Review the full set of template links first.', {
        kind: 'reread', tool: bindings, arguments: { id: args.id },
      })
    }
    args.impact_token = snapshot.impact_token
  }
  return snapshot
}

// 已确认过的目标沿用原令牌，不能用新的路由覆盖已观察到的目标。只有新增目标可以自动查询。
async function prepareRoutes(ctx: PreparationContext, args: Arguments, ids: unknown, reconfirm = false) {
  if (!Array.isArray(ids) || !ids.length) return
  if (ids.length > maxTargets || ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
    fail('AGENT_PARAMETER_INVALID', 'Specify at most 64 distinct SSH profiles.')
  }
  const tokens = new Map<string, string>()
  const checked = ctx.read(targetKey)
  for (const id of ids) {
    const token = checked?.tokens instanceof Map ? checked.tokens.get(id) : undefined
    if (typeof token === 'string') tokens.set(id, token)
  }
  const missing = ids.filter(id => !tokens.has(id))
  if (missing.length) {
    const query = { ssh_profile_ids: missing }
    if (reconfirm || checked?.truncated) fail('AGENT_READ_REQUIRED', 'Verify the target routes explicitly before saving.', {
      kind: 'reread', tool: check, arguments: { ssh_profile_ids: ids },
    })
    const output = await ctx.invoke(check, query, 'environment_targets')
    for (const target of rows(output.targets)) {
      if (typeof target.ssh_profile_id === 'string' && missing.includes(target.ssh_profile_id)
        && typeof target.route_token === 'string' && target.route_token) tokens.set(target.ssh_profile_id, target.route_token)
    }
    if (tokens.size !== ids.length) fail('AGENT_TARGET_SELECTION_REQUIRED', 'The selected SSH targets could not all be verified.', 'user_action')
  }
  args.route_tokens = Object.fromEntries(tokens)
}

export async function prepareEnvironment(ctx: PreparationContext, args: Arguments) {
  const binding = ctx.bindings.find(v => v.kind === 'ssh_profile' || v.kind === 'ssh_session')
  if (ctx.name === prefix + 'presets.create' && binding) defaultValue(args, 'ssh_profile_id', binding.ssh_profile_id)
  if (binding && [args.ssh_profile_id, args.ssh_profile_ids, args.add].flat().some(id => id !== undefined && id !== binding.ssh_profile_id)) {
    fail('AGENT_RESOURCE_BINDING_MISMATCH', 'The requested environment target differs from the bound SSH profile.')
  }
  const snapshot = ctx.has('expected_revision') ? observedRevision(ctx, args) : undefined
  if (!ctx.has('route_tokens')) return
  if (ctx.name === prefix + 'presets.update') {
    if (snapshot?.route_changed === true) await prepareRoutes(ctx, args, snapshot.ssh_profile_ids, true)
    return
  }
  await prepareRoutes(ctx, args, args.add ?? args.ssh_profile_ids ?? (args.ssh_profile_id ? [args.ssh_profile_id] : []))
}

// 仅缓存本轮已核验的标识和修订。环境详情、变量值和路径不进入准备缓存。
export function observeEnvironment(ctx: PreparationContext, args: Arguments, output: Arguments) {
  if (ctx.name === 'termous.commands.presets.list') {
    ctx.remember(`ssh-presets:${args.session_id}`, Object.fromEntries(rows(output.items)
      .filter(v => typeof v.preset_id === 'string' && Number.isSafeInteger(v.revision)).map(v => [v.preset_id, v.revision])))
    return
  }
  if (!ctx.name.startsWith(prefix)) return
  if (ctx.name === check) {
    // 一批路由只占一个快照，避免核对 64 个目标时淘汰模板版本。超出窗口后缺失项须显式重查。
    const prior = ctx.read(targetKey)
    const tokens = new Map<string, string>(prior?.tokens instanceof Map ? prior.tokens : [])
    for (const target of rows(output.targets)) {
      if (typeof target.ssh_profile_id === 'string' && typeof target.route_token === 'string') {
        tokens.delete(target.ssh_profile_id)
        tokens.set(target.ssh_profile_id, target.route_token)
      }
    }
    const truncated = prior?.truncated || tokens.size > maxTargets
    ctx.remember(targetKey, { tokens: new Map([...tokens].slice(-maxTargets)), truncated })
  } else if (ctx.name === get || ctx.name === bindings) {
    const item = ctx.name === get ? output.item : output.bindings
    if (isRecord(item) && (ctx.name !== get || item.id === args.id)) {
      const { revision, impact_token, route_changed, ssh_profile_ids } = item
      const prior = ctx.read(revisionKey(args.id))
      // 仅刷新关联时不能将尚未查看的新版配置当作已确认版本。
      const reviewed = ctx.name === get || prior?.reviewed === true && prior.revision === revision
      ctx.remember(revisionKey(args.id), { revision, impact_token, route_changed, ssh_profile_ids, reviewed, links_reviewed: ctx.name === bindings })
    }
  } else if (typeof output.id === 'string' && output.unchanged !== true) {
    ctx.forget(revisionKey(output.id))
  }
}

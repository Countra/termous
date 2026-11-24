import { useEffect, useRef, useState } from 'react'
import type { NoteGateway, NoteGroup } from '#entities/note'

interface GroupCatalog {
  api: NoteGateway
  groups?: NoteGroup[]
  error: string
}

export function useNoteGroups(api: NoteGateway, epoch: number) {
  const [result, setResult] = useState<GroupCatalog>()
  const request = useRef<{api: NoteGateway; abort: AbortController}>(undefined)
  useEffect(() => {
    const abort = new AbortController()
    request.current = {api, abort}
    void api.groups(abort.signal).then(groups => {
      if (!abort.signal.aborted) setResult({api, groups: groups ?? [], error: ''})
    }).catch(reason => {
      if (!abort.signal.aborted) setResult(previous => ({
        api, groups: previous?.api === api ? previous.groups : undefined, error: String(reason),
      }))
    })
    return () => abort.abort()
  }, [api, epoch])

  function acceptChange(group: NoteGroup, action: 'save' | 'remove') {
    const active = request.current
    if (active?.api !== api) return
    // 旧列表请求可能早于写入完成，不能用它覆盖服务端已确认的变更。
    active.abort.abort()
    setResult(catalog => {
      // 初次读取未完成时交给下一次刷新，避免把单条回执当成完整分组列表。
      if (catalog?.api !== api || !catalog.groups) return catalog
      const current = catalog.groups.find(item => item.id === group.id)
      if (current && current.revision > group.revision) return catalog
      if (action === 'remove') return {...catalog, groups: catalog.groups.filter(item => item.id !== group.id)}
      const groups = current ? catalog.groups.map(item => item.id === group.id ? group : item) : [...catalog.groups, group]
      return {...catalog, groups}
    })
  }

  async function saveGroup(...args: Parameters<NoteGateway['saveGroup']>) {
    const saved = await api.saveGroup(...args)
    acceptChange(saved, 'save')
    return saved
  }

  async function removeGroup(group: NoteGroup) {
    await api.removeGroup(group)
    acceptChange(group, 'remove')
  }

  const catalog = result?.api === api ? result : undefined
  return {groups: catalog?.groups ?? [], error: catalog?.error ?? '', loading: !catalog, saveGroup, removeGroup}
}

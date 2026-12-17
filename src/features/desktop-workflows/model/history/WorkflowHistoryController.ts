import type { WorkflowHistoryCommand } from '#common/contracts'
import type { Script, Version, VersionHistory, WorkflowGateway } from '#entities/desktop-workflow'
import { workflowFailure, type WorkflowFailure } from '../failure'

export interface WorkflowHistoryState {
  id: string
  editingID: string
  scriptID: string
  name: string
  page?: VersionHistory
  pageNumber: number
  selected?: number
  detail?: Version
  loading?: 'page' | 'detail'
  pending?: 'delete' | 'restore' | 'reload'
  pageError?: WorkflowFailure
  detailError?: WorkflowFailure
  actionError?: WorkflowFailure
  reloadRequired?: boolean
}

export class WorkflowHistoryController {
  private state?: WorkflowHistoryState
  private read?: AbortController
  private cursors = [0]

  constructor(private readonly gateway: WorkflowGateway, private readonly changed: (value?: WorkflowHistoryState) => void) {}

  async open(editingID: string, script: Script) {
    if (this.state?.editingID === editingID) return
    this.read?.abort()
    this.cursors = [0]
    this.state = { id: crypto.randomUUID(), editingID, scriptID: script.id, name: script.name, pageNumber: 1 }
    await this.loadPage(this.cursors)
  }

  close() {
    if (!this.state) return
    this.read?.abort()
    this.read = undefined
    this.state = undefined
    this.changed()
  }

  private update(patch: Partial<WorkflowHistoryState>) {
    if (!this.state) return
    this.state = { ...this.state, ...patch }
    this.changed(this.state)
  }

  private beginRead() {
    this.read?.abort()
    this.read = new AbortController()
    return this.read.signal
  }

  private async loadPage(cursors: number[], selectFirstHistory = false) {
    const state = this.state
    if (!state) return
    const signal = this.beginRead()
    this.update({ loading: 'page', pageError: undefined })
    try {
      let page = await this.gateway.versionHistory(state.scriptID, cursors[cursors.length - 1] || undefined, signal)
      if (signal.aborted) return
      if (!page.items.length && cursors.length > 1) {
        cursors = [0]
        page = await this.gateway.versionHistory(state.scriptID, undefined, signal)
      }
      if (signal.aborted) return
      this.cursors = cursors
      const firstHistory = page.items[0]?.number ?? page.current.number
      let selected = page.current.number
      if (selectFirstHistory) {
        selected = firstHistory
      } else if (state.selected !== undefined) {
        const visible = page.current.number === state.selected || page.items.some(item => item.number === state.selected)
        selected = visible ? state.selected : firstHistory
      }
      const detail = state.detail?.number === selected ? state.detail : undefined
      this.update({ page, pageNumber: cursors.length, selected, detail, loading: undefined, detailError: undefined })
      if (!detail) await this.select(selected)
    } catch (reason) {
      if (!signal.aborted) this.update({ loading: undefined, pageError: workflowFailure(reason) })
    }
  }

  private async select(version: number) {
    const state = this.state
    if (!state?.page || state.detail?.number === version || (state.selected === version && state.loading === 'detail') || (state.page.current.number !== version &&
      !state.page.items.some(item => item.number === version))) return
    const signal = this.beginRead()
    this.update({ selected: version, detail: undefined, loading: 'detail', detailError: undefined })
    try {
      const detail = await this.gateway.version(state.scriptID, version, signal)
      if (!signal.aborted) this.update({ detail, loading: undefined })
    } catch (reason) {
      if (!signal.aborted) this.update({ loading: undefined, detailError: workflowFailure(reason) })
    }
  }

  async dispatch(command: WorkflowHistoryCommand, reload: () => Promise<boolean>) {
    const state = this.state
    if (!state || state.id !== command.id || state.pending) return
    if (command.kind === 'close') { this.close(); return }
    if (command.kind === 'reload') {
      if (state.reloadRequired) await this.reload(state.id, reload)
      return
    }
    if (state.reloadRequired) return
    if (command.kind === 'refresh') {
      this.update({ actionError: undefined })
      await this.loadPage(this.cursors)
      return
    }
    if (state.loading === 'page' || state.pageError) return
    if (command.kind === 'page') {
      if (command.direction === 'older' && state.page?.next_before) {
        await this.loadPage([...this.cursors, state.page.next_before], true)
      } else if (command.direction === 'newer' && this.cursors.length > 1) {
        await this.loadPage(this.cursors.slice(0, -1), true)
      }
      return
    }
    if (command.kind === 'select') { await this.select(command.version); return }
    if (command.kind !== 'delete' && command.kind !== 'restore') return
    const page = state.page
    if (!page || page.current.number !== command.revision) return
    if (command.kind === 'delete') {
      if (page.protected_count === null || !command.versions.every(number => page.items.some(item => item.number === number && !item.protected))) return
    } else if (state.detail?.number !== command.version || command.version === page.current.number) return

    this.read?.abort()
    this.update({ pending: command.kind, loading: undefined, actionError: undefined })
    try {
      if (command.kind === 'delete') {
        await this.gateway.deleteVersions(state.scriptID, command.revision, command.versions)
      } else {
        await this.gateway.restore(state.scriptID, command.version, command.revision)
      }
    } catch (reason) {
      if (this.state?.id === state.id) {
        this.update({ pending: undefined, actionError: workflowFailure(reason) })
        await this.loadPage(this.cursors)
      }
      return
    }
    if (this.state?.id !== state.id) return
    if (command.kind === 'restore') {
      this.update({ reloadRequired: true })
      await this.reload(state.id, reload)
    } else {
      this.update({ pending: undefined })
      await this.loadPage(this.cursors)
    }
  }

  private async reload(id: string, load: () => Promise<boolean>) {
    this.update({ pending: 'reload' })
    try {
      const loaded = await load()
      if (loaded && this.state?.id === id) this.close()
    } finally {
      if (this.state?.id === id) this.update({ pending: undefined })
    }
  }
}

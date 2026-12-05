export type SnippetInputAction = 'insert' | 'paste' | 'execute'
export type SnippetInputResult = 'sent' | 'unconfirmed' | 'busy' | 'inactive' | 'rejected' | 'terminalNotReady' | 'pasteUnavailable'
type WriteInput = (data: Uint8Array, generation: bigint, sequence: bigint, action?: SnippetInputAction) => Promise<void>
type SnippetInputReceipt = { status: Exclude<SnippetInputResult, 'unconfirmed'> } |
  { status: 'unconfirmed'; generation: bigint; sequence: bigint }

// 确认丢失时冻结输入；重读状态只能确认已接受的序号，不能自动重放字节。
export class TerminalInput {
  private generation = 0n
  private accepted = 0n
  private pending?: bigint
  private queue = new Uint8Array(0)
  private timer?: ReturnType<typeof setTimeout>
  private enabled = false
  private frozen = false
  private revision = 0
  private snippet?: (result: SnippetInputResult) => void
  private write: WriteInput
  private changed: (uncertain: boolean) => void
  constructor(write: WriteInput, changed: (uncertain: boolean) => void) { this.write = write; this.changed = changed }

  update(generation: bigint, accepted: bigint, enabled: boolean, uncertain = false) {
    if (generation < this.generation) return
    if (this.generation !== generation || !enabled) {
      this.clear()
      this.generation = generation
      this.accepted = accepted
      this.frozen = uncertain
    } else if (accepted < this.accepted) {
      return
    } else if (uncertain) {
      this.frozen = true
      this.queue = new Uint8Array(0)
      this.finishSnippet('unconfirmed')
    } else if (this.pending !== undefined && accepted >= this.pending) {
      clearTimeout(this.timer)
      this.pending = undefined
      this.accepted = accepted
      this.frozen = false
      this.finishSnippet('sent')
      this.flush()
    } else if (this.pending === undefined) {
      this.accepted = accepted
      this.frozen = uncertain
    }
    this.enabled = enabled
    this.changed(this.frozen)
  }
  push(data: Uint8Array) {
    if (!this.enabled || this.frozen || !data.length) return
    if (this.tryPush(data) === 'queue_full') this.freeze()
  }
  // 显式填入可以报告队列已满；普通键盘输入继续沿用丢失输入时冻结的规则。
  tryPush(data: Uint8Array) {
    if (!this.enabled || this.frozen || !data.length) return false
    if (this.queue.length + data.length > 16384) return 'queue_full' as const
    const next = new Uint8Array(this.queue.length + data.length)
    next.set(this.queue); next.set(data, this.queue.length); this.queue = next
    this.flush()
    return true
  }

  async pushSnippet(data: Uint8Array, action: SnippetInputAction): Promise<SnippetInputReceipt> {
    if (!this.enabled || this.frozen || !data.length) return { status: 'inactive' }
    if (this.pending !== undefined || this.queue.length) return { status: 'busy' }
    if (data.length > (action === 'paste' ? 16372 : action === 'execute' ? 16383 : 16384)) return { status: 'rejected' }
    // 片段单独占用一个输入序号，保留原按键合并规则及主机确认边界。
    const generation = this.generation
    const sequence = this.accepted + 1n
    return new Promise(resolve => {
      this.snippet = status => resolve(status === 'unconfirmed' ? { status, generation, sequence } : { status })
      this.send(data, action)
    })
  }

  rejectSnippet(generation: bigint, accepted: bigint, result: 'rejected' | 'terminalNotReady' | 'pasteUnavailable') {
    if (!this.snippet || generation !== this.generation || this.pending !== accepted + 1n || accepted !== this.accepted) return false
    clearTimeout(this.timer)
    this.pending = undefined
    this.finishSnippet(result)
    this.flush()
    return true
  }

  acknowledge(generation: bigint, sequence: bigint) {
    if (generation !== this.generation || this.pending !== sequence) return
    clearTimeout(this.timer)
    this.pending = undefined
    this.accepted = sequence
    this.finishSnippet('sent')
    if (!this.frozen) this.flush()
  }
  freeze() { this.frozen = true; this.queue = new Uint8Array(0); this.finishSnippet('unconfirmed'); this.changed(true) }
  private flush() {
    if (this.pending !== undefined || this.frozen || !this.enabled || !this.queue.length) return
    const data = this.queue
    this.queue = new Uint8Array(0)
    this.send(data)
  }
  private send(data: Uint8Array, action?: SnippetInputAction) {
    const sequence = this.accepted + 1n
    const revision = ++this.revision
    this.pending = sequence
    // 换代次、确认或释放后，旧发送的迟到失败不能冻结后续输入。
    const failed = () => { if (this.enabled && this.revision === revision && this.pending === sequence) this.freeze() }
    this.timer = setTimeout(failed, 5000)
    void this.write(data, this.generation, sequence, action).catch(failed)
  }
  private finishSnippet(result: SnippetInputResult) {
    const finish = this.snippet
    this.snippet = undefined
    finish?.(result)
  }
  private clear() {
    this.revision++; clearTimeout(this.timer); this.pending = undefined; this.queue = new Uint8Array(0)
    this.finishSnippet('unconfirmed')
  }
  dispose() { this.clear(); this.enabled = false }
}

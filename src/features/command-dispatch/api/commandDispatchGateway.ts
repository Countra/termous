import type {
  CommandContextInput,
  CommandEnvironmentPreset,
  CommandEnvironmentValues,
  CommandExecutionContext,
  CommandPresetInput,
  CommandDispatchTask,
  CommandDispatchTaskInput,
} from '#entities/command-dispatch'

export interface CommandDispatchRequestOptions {
  signal?: AbortSignal
}

export interface CommandDispatchLatestRequestOptions extends CommandDispatchRequestOptions {
  fresh?: boolean
}

export interface CommandDispatchGateway {
  listEnvironmentPresets(sshProfileId: string, options?: CommandDispatchRequestOptions): Promise<{ items: CommandEnvironmentPreset[] }>
  environmentPreset(id: string): Promise<CommandEnvironmentPreset & CommandEnvironmentValues>
  createEnvironmentPreset(input: CommandPresetInput): Promise<CommandEnvironmentPreset>
  updateEnvironmentPreset(id: string, input: CommandPresetInput & { expected_revision: number }): Promise<CommandEnvironmentPreset>
  deleteEnvironmentPreset(id: string, revision: number): Promise<void>
  createExecutionContext(input: CommandContextInput): Promise<CommandExecutionContext>
  executionContext(id: string): Promise<CommandExecutionContext>
  closeExecutionContext(id: string): Promise<void>
  lookupTask(input: CommandDispatchTaskInput): Promise<CommandDispatchTask>
  tasks(options?: CommandDispatchRequestOptions & { clientRequestId?: string }): Promise<{ revision: number; items: CommandDispatchTask[] }>
  tasksEventsUrl(): string
  createTask(
    input: CommandDispatchTaskInput,
    options?: CommandDispatchRequestOptions,
  ): Promise<CommandDispatchTask>
  latestTask(options?: CommandDispatchLatestRequestOptions): Promise<CommandDispatchTask | null>
  task(taskId: string, options?: CommandDispatchRequestOptions): Promise<CommandDispatchTask>
  interruptTask(
    taskId: string,
    options?: CommandDispatchRequestOptions,
  ): Promise<CommandDispatchTask>
  interruptTarget(
    taskId: string,
    sessionId: string,
    options?: CommandDispatchRequestOptions,
  ): Promise<CommandDispatchTask>
  taskEventsUrl(taskId: string): string
  latestTasksEventsUrl(): string
  targetOutputUrl(taskId: string, sessionId: string, cursor?: {
    streamEpoch: string
    lastOffset: string
  }): string
}

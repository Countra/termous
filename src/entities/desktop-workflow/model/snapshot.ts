import type { DesktopSnapshotMetadata } from '#entities/remote-desktop'

export interface Point { x: number; y: number }
export interface Region extends Point { width: number; height: number }
export interface Preview { id: string; state: string; reason?: string; can_restore_window?: boolean }
export interface Snapshot { metadata: DesktopSnapshotMetadata; blob: Blob }

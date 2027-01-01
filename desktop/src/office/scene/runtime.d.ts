import type { Status } from '../../../shared/contracts'

export type Pose = Status | 'stale' | null
export interface OfficeFrame {
  states: Pose[]
  sign: string
  delivery: string | null
  playing: boolean
  night: boolean
}
export interface Anchor {
  x: number
  y: number
  height: number
}
export interface Station {
  update(frame: OfficeFrame): void
  move(dx: number, dy: number): void
  reset(): void
  dispose(): void
}
// The scene needs neither the IPC bridge nor message text, prompts or memory.
export function createStation(
  canvas: HTMLCanvasElement,
  initial: OfficeFrame,
  project: (positions: Anchor[]) => void,
  unavailable: () => void,
): Station

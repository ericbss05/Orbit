import type { RoutineDraft } from "@/lib/openai/agent-response-schema"

export type SavedRoutine = RoutineDraft & {
  id: string
  agentId: string
  isActive: boolean
  nextRunAt: string | null
  executionStatus?: "queued" | "running" | "awaiting_approval" | "completed" | "failed" | "skipped" | "cancelled"
  latestExecutionId?: string | null
  latestExecutionError?: string | null
  latestExecutionCompletedAt?: string | null
}

export type RoutineEditEventDetail = {
  agentId: string
  /** Routine de groupe : l'édition se fait dans la conversation du groupe. */
  channelId?: string
  routine: SavedRoutine
}

export type RoutinesChangedEventDetail = {
  agentId: string
  /** Routine de groupe : ne concerne pas les routines personnelles de l'agent. */
  channelId?: string
}

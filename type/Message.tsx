import type { AgentResponse } from "@/lib/openai/agent-response-schema"
import type { AttachmentInfo } from "@/lib/attachment-types"

export type MessageType = {
    id: string
    role: "user" | "agent" | "assistant"
    content: string
    time: string
    response?: AgentResponse
    toolCards?: ToolSuggestionCardData[]
    editingRoutineId?: string
    /** Fichiers joints par l'utilisateur à ce message. */
    attachments?: AttachmentInfo[]
    /** Channels only: the agent that wrote this message. */
    agentId?: string
    agentName?: string
    agentImage?: string | null
}

export type ToolSuggestionCardData = {
    slug: string
    name: string
    description: string
    reason: string
    icon?: string
    category?: string | null
    isConnected: boolean
    isEnabled: boolean
}

// Kept as an alias for callers that used the earlier name.
export type ToolConnectionCardData = ToolSuggestionCardData

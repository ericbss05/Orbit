import type { ChatEvent } from "@/lib/chat-events"
import type { WebSearchSource } from "@/lib/exa"

export type LiveSearchItem = {
  query: string
  status: "searching" | "done" | "failed"
  sources: WebSearchSource[]
}

/** Recherches web en cours pendant que l'agent répond (affichées en direct). */
export type LiveSearch = {
  /** Agent qui est en train de répondre (channels). */
  typingAgentId?: string
  agentName?: string
  searches: LiveSearchItem[]
  quota?: { used: number; limit: number }
  quotaReached: boolean
}

export function reduceLiveSearch(state: LiveSearch | null, event: ChatEvent): LiveSearch | null {
  const base: LiveSearch = state ?? { searches: [], quotaReached: false }
  const agentName = event.agentName ?? base.agentName

  switch (event.type) {
    case "agent_started":
      // Un nouvel agent prend la parole : on repart d'un état de recherche vierge.
      return { searches: [], quotaReached: false, typingAgentId: event.agentId, agentName: event.agentName }
    case "search_started":
      return { ...base, agentName, searches: [...base.searches, { query: event.query, status: "searching", sources: [] }] }
    case "search_results":
      return {
        ...base,
        agentName,
        quota: event.quota,
        searches: updateLast(base.searches, event.query, { status: "done", sources: event.sources }),
      }
    case "search_failed":
      return { ...base, agentName, searches: updateLast(base.searches, event.query, { status: "failed" }) }
    case "search_blocked":
      return { ...base, agentName, quotaReached: true }
    default:
      return state
  }
}

// La dernière recherche en cours portant cette requête reçoit le résultat.
function updateLast(searches: LiveSearchItem[], query: string, patch: Partial<LiveSearchItem>) {
  const index = searches.map((s) => s.query).lastIndexOf(query)
  return searches.map((s, i) => (i === index ? { ...s, ...patch } : s))
}

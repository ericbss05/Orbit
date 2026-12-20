import type { WebSearchSource } from "@/lib/exa";

/** Événements émis pendant un tour d'agent, relayés en direct au navigateur (NDJSON). */
export type ChatEvent = (
    | { type: "agent_started" } // un agent commence à répondre (channels : permet d'afficher qui écrit)
    | { type: "search_started"; query: string }
    | { type: "search_results"; query: string; sources: WebSearchSource[]; quota: { used: number; limit: number } }
    | { type: "search_failed"; query: string }
    | { type: "search_blocked"; limit: number }
) & {
    /** Renseignés dans les channels, pour savoir quel agent cherche. */
    agentId?: string;
    agentName?: string;
};

export type ChatEventHandler = (event: ChatEvent) => void;

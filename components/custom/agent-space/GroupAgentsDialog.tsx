"use client"

import axios from "axios"
import { useEffect, useState } from "react"

import { AgentConfigContext } from "@/context/AgentConfigContext"
import type { AgentConfigType } from "@/type/Agent"
import { AgentConfigDialog } from "./AgentConfigDialog"

type Member = { agentId: string; name: string; agentImage?: string | null }

/**
 * Réglages manuels des agents d'un groupe : instructions (prompt système), outils et permissions, mémoire, documents.
 * Chaque agent se règle avec les mêmes écrans que dans sa propre conversation ; on bascule de l'un à l'autre en haut.
 */
export function GroupAgentsDialog({
  open,
  onOpenChange,
  agents,
  initialAgentId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  agents: Member[]
  initialAgentId?: string | null
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [agentConfig, setAgentConfig] = useState<AgentConfigType | null>(null)

  // À l'ouverture : l'agent demandé, sinon le premier du groupe.
  useEffect(() => {
    if (open) setSelectedId(initialAgentId && agents.some((a) => a.agentId === initialAgentId) ? initialAgentId : (agents[0]?.agentId ?? null))
  }, [open, initialAgentId, agents])

  useEffect(() => {
    if (!open || !selectedId) return
    let ignore = false
    setAgentConfig(null)
    axios
      .get<AgentConfigType>("/api/agent", { params: { agentId: selectedId } })
      .then(({ data }) => !ignore && setAgentConfig(data))
      .catch(() => !ignore && setAgentConfig(null))
    return () => {
      ignore = true
    }
  }, [open, selectedId])

  // Tant que la configuration de l'agent n'est pas chargée, les écrans n'affichent rien de faux.
  if (!open || !agentConfig) return null

  return (
    <AgentConfigContext.Provider value={{ agentConfig, setAgentConfig }}>
      <AgentConfigDialog
        open={open}
        onOpenChange={(value) => {
          onOpenChange(value)
          // Le nom ou l'avatar ont pu changer : le groupe se rafraîchit.
          if (!value) window.dispatchEvent(new Event("channels-changed"))
        }}
        groupAgents={agents}
        onSelectAgent={setSelectedId}
      />
    </AgentConfigContext.Provider>
  )
}

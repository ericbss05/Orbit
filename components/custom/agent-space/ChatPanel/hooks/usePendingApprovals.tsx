import axios from "axios"
import { useCallback, useEffect, useState } from "react"

export type PendingApproval = {
  workflowId: string
  agentId?: string
  agentName?: string | null
  routineName: string
  actions: Array<{ tool: string; summary: string; level: number | null; label: string | null }>
  canAlwaysApprove: boolean
  createdAt: string
}

/** Validations en attente (actions de routines en pause) pour un agent : interrogées toutes les 15 s. */
export function usePendingApprovals(agentId?: string, channelId?: string) {
  const [approvals, setApprovals] = useState<PendingApproval[]>([])

  const refresh = useCallback(async () => {
    if (!agentId && !channelId) return
    try {
      const { data } = await axios.get<{ approvals: PendingApproval[] }>("/api/agent/approvals", { params: channelId ? { channelId } : { agentId } })
      setApprovals(data.approvals)
    } catch {
      // Silencieux : la prochaine interrogation réessaie.
    }
  }, [agentId, channelId])

  useEffect(() => {
    setApprovals([])
    if (!agentId && !channelId) return
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    const onFocus = () => void refresh()
    window.addEventListener("focus", onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", onFocus)
    }
  }, [agentId, channelId, refresh])

  return { approvals, refresh }
}

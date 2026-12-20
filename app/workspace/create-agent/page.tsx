"use client"

import axios from "axios"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { AgentForm, type AgentFormValues } from "@/components/custom/workspace/AgentForm"
import { toast } from "@/components/ui/toast"
import { buildAvatarUrl, shuffleAvatar } from "@/lib/avatar"

function CreateAgent() {
  const router = useRouter()
  // Avatar de départ tiré une fois : le formulaire garde ensuite son propre état.
  const [initial] = useState<AgentFormValues>(() => ({
    name: "",
    description: "",
    agentImage: (() => {
      const { seed, colors } = shuffleAvatar("all")
      return buildAvatarUrl(seed, colors)
    })(),
  }))

  const create = async (values: AgentFormValues) => {
    try {
      const newAgentId = crypto.randomUUID()
      const { data } = await axios.post<{ channelId?: string | null }>("/api/agent", { ...values, agentId: newAgentId })
      router.push(data.channelId ? "/workspace/channels/" + data.channelId : "/workspace/" + newAgentId)
    } catch (e) {
      console.error("Error creating agent: ", e)
      toast.add({ type: "error", title: "Impossible de créer l'agent" })
    }
  }

  return <AgentForm mode="create" initial={initial} onSubmit={create} />
}

export default CreateAgent

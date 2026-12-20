"use client"

import axios from "axios"
import { useParams, useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { AgentForm, type AgentFormValues } from "@/components/custom/workspace/AgentForm"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"

/** « Modifier votre agent » : identité et comportement (les outils restent dans la configuration du chat). */
export default function EditAgentPage() {
  const { agentId } = useParams<{ agentId: string }>()
  const router = useRouter()
  const [initial, setInitial] = useState<AgentFormValues | null>(null)

  useEffect(() => {
    axios
      .get(`/api/agent?agentId=${encodeURIComponent(agentId)}`)
      .then(({ data }) =>
        setInitial({ name: data.name ?? "", description: data.description ?? "", agentImage: data.agentImage ?? "" })
      )
      .catch(() => {
        toast.add({ type: "error", title: "Agent introuvable" })
        router.replace("/workspace/agents")
      })
  }, [agentId, router])

  if (!initial) {
    return (
      <main className="mx-auto max-w-6xl space-y-6 px-10 pt-16">
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-96 rounded-3xl" />
      </main>
    )
  }

  const save = async (values: AgentFormValues) => {
    try {
      await axios.put("/api/agent", { agentId, ...values })
      toast.add({ type: "success", title: "Agent enregistré" })
      router.push("/workspace/agents")
    } catch {
      toast.add({ type: "error", title: "Impossible d'enregistrer l'agent" })
    }
  }

  const remove = async () => {
    try {
      await axios.delete(`/api/agent?agentId=${encodeURIComponent(agentId)}`)
      toast.add({ type: "success", title: "Agent supprimé" })
      router.push("/workspace/agents")
    } catch {
      toast.add({ type: "error", title: "Impossible de supprimer l'agent" })
    }
  }

  return <AgentForm mode="edit" agentId={agentId} initial={initial} onSubmit={save} onDelete={remove} />
}

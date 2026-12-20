"use client"

import axios from "axios"
import { Brain, Loader2, Plus, Trash2 } from "lucide-react"
import { useCallback, useContext, useEffect, useState } from "react"
import { AgentConfigContext } from "@/context/AgentConfigContext"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"

type MemoryItem = { id: string; content: string; source: string; updatedAt: string }

/** Mémoire à long terme de l'agent : ce qu'il a retenu de toi, consultable, ajustable et effaçable. */
export function MemoryTab() {
  const agentId: string | undefined = useContext(AgentConfigContext)?.agentConfig?.agentId
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState("")
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    if (!agentId) return
    try {
      const { data } = await axios.get<{ enabled: boolean; memories: MemoryItem[] }>("/api/agent/memory", { params: { agentId } })
      setMemories(data.memories)
      setEnabled(data.enabled)
    } catch {
      toast.add({ type: "error", title: "Impossible de charger la mémoire" })
    } finally {
      setLoading(false)
    }
  }, [agentId])

  useEffect(() => {
    load()
  }, [load])

  const add = async () => {
    if (!draft.trim() || adding) return
    setAdding(true)
    try {
      const { data } = await axios.post<{ memories: MemoryItem[] }>("/api/agent/memory", { agentId, content: draft })
      setMemories(data.memories)
      setDraft("")
    } catch {
      toast.add({ type: "error", title: "Impossible d'enregistrer ce souvenir" })
    } finally {
      setAdding(false)
    }
  }

  const remove = async (id?: string) => {
    if (!id && !window.confirm("Erase everything this agent remembers about you?")) return
    try {
      await axios.delete("/api/agent/memory", { params: { agentId, id } })
      setMemories((current) => (id ? current.filter((m) => m.id !== id) : []))
    } catch {
      toast.add({ type: "error", title: "Impossible de supprimer" })
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs leading-5 text-muted-foreground">
        Ce que l'agent a retenu de vos conversations. Il utilise les souvenirs pertinents pour répondre, même des semaines plus tard. Les mots de passe et autres secrets ne sont jamais enregistrés.
      </p>

      {!enabled && <p className="text-xs text-amber-600">La mémoire est désactivée sur ce serveur (OPENAI_API_KEY manquante).</p>}

      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Ajouter un souvenir…"
          maxLength={300}
          className="bg-background"
        />
        <Button onClick={add} disabled={!draft.trim() || adding} size="icon" aria-label="Ajouter un souvenir" className="shrink-0">
          {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        </Button>
      </div>

      {loading ? (
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      ) : memories.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <Brain className="size-6" />
          Rien de mémorisé pour le moment.
        </div>
      ) : (
        <>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {memories.map((memory) => (
              <li key={memory.id} className="group flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 break-words">{memory.content}</span>
                <button
                  type="button"
                  aria-label="Oublier ceci"
                  onClick={() => remove(memory.id)}
                  className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" size="sm" onClick={() => remove()} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
            Tout oublier
          </Button>
        </>
      )}
    </div>
  )
}

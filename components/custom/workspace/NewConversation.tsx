"use client"

import { ArrowUpIcon, CheckIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { AgentOrb } from "@/components/custom/AgentOrb"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { agentTint } from "@/lib/agent-tint"
import { cn } from "@/lib/utils"

type AgentChoice = { agentId: string; name: string; agentImage: string | null }

/** Page d'accueil du workspace : écrire une demande, choisir l'agent qui la reçoit. */
export function NewConversation({ agents }: { agents: AgentChoice[] }) {
  const router = useRouter()
  const [selectedId, setSelectedId] = useState(agents[0]?.agentId ?? "")
  const [message, setMessage] = useState("")

  const selected = agents.find((a) => a.agentId === selectedId) ?? agents[0]
  const canSend = message.trim().length > 0 && Boolean(selected)

  const send = () => {
    if (!canSend) return
    router.push(`/workspace/${encodeURIComponent(selected.agentId)}?q=${encodeURIComponent(message.trim())}`)
  }

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <div className="px-4 pt-3">
        <SidebarTrigger className="text-foreground" />
      </div>

      <div className="mx-auto w-full max-w-3xl px-6 pb-16 pt-10 sm:pt-16">
        <div className="text-center">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Orbit</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-[44px] sm:leading-tight">Nouvelle conversation</h1>
        </div>

        <label htmlFor="new-message" className="mt-12 block text-base font-medium">
          Votre demande
        </label>
        <div className="mt-3 rounded-3xl border border-border bg-background p-2 transition-[border-color,box-shadow] focus-within:border-foreground/30 focus-within:ring-4 focus-within:ring-foreground/5">
          <textarea
            id="new-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
            placeholder="Écrivez votre message ici..."
            rows={5}
            autoFocus
            className="block min-h-36 w-full resize-none bg-transparent px-3.5 py-3 text-base outline-none placeholder:text-muted-foreground"
          />
          <div className="flex justify-end px-1 pb-1">
            <button
              type="button"
              aria-label="Envoyer"
              onClick={send}
              disabled={!canSend}
              className="flex size-11 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:bg-muted-foreground/60 disabled:opacity-100"
            >
              <ArrowUpIcon className="size-5" />
            </button>
          </div>
        </div>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Sera envoyé à {selected?.name}. Choisissez un autre agent ci-dessous si besoin.
        </p>

        <h2 className="mt-14 text-xl font-semibold tracking-tight">Vos agents</h2>
        <div role="radiogroup" aria-label="Agent" className="mt-4 flex flex-wrap gap-4">
          {agents.map((agent) => {
            const active = agent.agentId === selectedId
            return (
              <button
                key={agent.agentId}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelectedId(agent.agentId)}
                style={{ background: agentTint(agent) }}
                className={cn(
                  "relative flex h-44 w-40 flex-col justify-between rounded-3xl border p-4 text-left transition-[border-color,transform] hover:-translate-y-0.5",
                  active ? "border-foreground/40" : "border-border"
                )}
              >
                <AgentOrb agent={agent} size={40} />
                {active && <CheckIcon className="absolute right-4 top-4 size-4" />}
                <span className="truncate text-base font-semibold">{agent.name}</span>
              </button>
            )
          })}
        </div>
      </div>
    </main>
  )
}

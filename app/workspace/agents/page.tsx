"use client"

import { HashIcon, MessageSquareIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import axios from "axios"

import { ChannelDialog, type ChannelListItem } from "@/components/custom/workspace/ChannelDialog"
import { AgentOrb } from "@/components/custom/AgentOrb"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { agentTint } from "@/lib/agent-tint"

type AgentItem = {
  agentId: string
  name: string
  description?: string | null
  agentImage?: string | null
  parentAgentId?: string | null
}

/** Répertoire des agents : leurs channels, accès à leur configuration, création de channels. */
export default function AgentsPage() {
  const router = useRouter()
  const [agents, setAgents] = useState<AgentItem[] | null>(null)
  const [channels, setChannels] = useState<ChannelListItem[]>([])
  const [toDelete, setToDelete] = useState<AgentItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dialogAgentId, setDialogAgentId] = useState<string | null | undefined>(undefined)

  const load = useCallback(async () => {
    const [agentsRes, channelsRes] = await Promise.all([
      axios.get<AgentItem[]>("/api/agent"),
      axios.get<{ channels: ChannelListItem[] }>("/api/channels"),
    ])
    setAgents(agentsRes.data)
    setChannels(channelsRes.data.channels)
  }, [])

  const confirmDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      await axios.delete(`/api/agent?agentId=${encodeURIComponent(toDelete.agentId)}`)
      setToDelete(null)
      await load()
      window.dispatchEvent(new Event("channels-changed"))
      window.dispatchEvent(new Event("agents-changed"))
    } finally {
      setDeleting(false)
    }
  }

  useEffect(() => {
    load().catch(() => setAgents([]))
  }, [load])

  // Un sous-agent n'a pas sa propre carte : il est rangé sous l'agent qui l'a créé
  // (s'il n'existe plus, il redevient un agent normal pour rester accessible).
  const agentIds = new Set((agents ?? []).map((a) => a.agentId))
  const topLevelAgents = (agents ?? []).filter((a) => !a.parentAgentId || !agentIds.has(a.parentAgentId))

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <div className="px-4 pt-3">
        <SidebarTrigger className="text-foreground" />
      </div>

      <div className="mx-auto max-w-5xl px-6 pb-16 pt-8 sm:px-8">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">Vos agents</h1>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" className="rounded-xl" onClick={() => setDialogAgentId(null)} disabled={!agents?.length}>
              <HashIcon className="size-4" /> Nouveau channel
            </Button>
            <Button size="lg" className="rounded-xl" nativeButton={false} render={<Link href="/workspace/create" />}>
              <PlusIcon className="size-4" /> Nouvel agent
            </Button>
          </div>
        </div>

        {agents === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-64 rounded-3xl" />
            ))}
          </div>
        ) : agents.length === 0 ? (
          <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            Aucun agent pour le moment. Créez le premier.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {topLevelAgents.map((agent) => {
              const subAgents = agents.filter((a) => a.parentAgentId === agent.agentId)
              const agentChannels = channels.filter((c) => c.agents.some((a) => a.agentId === agent.agentId))
              const details = [
                agentChannels.length > 0 ? `${agentChannels.length} channel${agentChannels.length > 1 ? "s" : ""}` : null,
                subAgents.length > 0 ? `${subAgents.length} sous-agent${subAgents.length > 1 ? "s" : ""}` : null,
              ].filter(Boolean)

              return (
                <article
                  key={agent.agentId}
                  style={{ background: agentTint(agent) }}
                  className="group relative flex h-64 flex-col justify-between rounded-3xl border border-border p-5 transition-transform hover:-translate-y-0.5"
                >
                  {/* Toute la carte ouvre la conversation ; le menu « … » reste cliquable par-dessus. */}
                  <Link
                    href={`/workspace/${encodeURIComponent(agent.agentId)}`}
                    aria-label={`Ouvrir ${agent.name}`}
                    className="absolute inset-0 rounded-3xl"
                  />

                  <AgentOrb agent={agent} size={52} />

                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Options de ${agent.name}`}
                      className="absolute right-4 top-4 z-10 flex size-9 items-center justify-center rounded-xl border border-border bg-background text-foreground outline-none transition-colors hover:bg-muted"
                    >
                      <MoreHorizontalIcon className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem onClick={() => router.push(`/workspace/${encodeURIComponent(agent.agentId)}`)}>
                        <MessageSquareIcon className="size-4" /> Ouvrir la conversation
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => router.push(`/workspace/${encodeURIComponent(agent.agentId)}/edit`)}>
                        <PencilIcon className="size-4" /> Modifier
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setDialogAgentId(agent.agentId)}>
                        <HashIcon className="size-4" /> Nouveau channel
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => setToDelete(agent)}>
                        <Trash2Icon className="size-4" /> Supprimer
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <div className="pointer-events-none min-w-0">
                    <h2 className="truncate text-xl font-semibold tracking-tight">{agent.name}</h2>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {details.length > 0 ? details.join(" · ") : agent.description || "Aucune description"}
                    </p>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer {toDelete?.name} ?</AlertDialogTitle>
            <AlertDialogDescription>
              L&apos;agent, ses sous-agents, sa conversation et ses routines seront supprimés définitivement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={confirmDelete}>Supprimer</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {dialogAgentId !== undefined && agents && (
        <ChannelDialog
          open
          channel={null}
          agents={agents}
          defaultAgentIds={dialogAgentId ? [dialogAgentId] : []}
          onOpenChange={(open) => !open && setDialogAgentId(undefined)}
          onSaved={(channelId) => {
            window.dispatchEvent(new Event("channels-changed"))
            router.push(`/workspace/channels/${encodeURIComponent(channelId)}`)
          }}
        />
      )}
    </main>
  )
}

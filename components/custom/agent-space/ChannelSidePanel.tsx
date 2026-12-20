"use client"

import axios from "axios"
import { Bot, ChevronRight, Clock3, Loader2, Monitor, Pencil, Play, Power, Repeat2, Square, SlidersHorizontal } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { AgentOrb } from "@/components/custom/AgentOrb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SHARED_COMPUTER_MIN_AGENTS } from "@/lib/e2b/shared-computer"
import type { RoutineEditEventDetail, SavedRoutine } from "@/type/Routine"
import type { ChannelInfo } from "./ChatPanel"
import type { PendingApproval } from "./ChatPanel/hooks/usePendingApprovals"
import { PendingApprovals } from "./PendingApprovals"
import { VMDesktop } from "./VMDesktop"
import { GroupAgentsDialog } from "./GroupAgentsDialog"

type GroupRoutine = {
  id: string
  name: string
  goal: string
  isActive: boolean
  nextRunAt: string | null
  agentId: string
  agentName: string | null
  agentImage: string | null
  executionStatus?: string
  schedule: { frequency: string; time: string; timezone: string }
}

const FREQUENCY: Record<string, string> = { once: "Une fois", daily: "Chaque jour", weekly: "Chaque semaine", monthly: "Chaque mois" }

/** Panneau de droite d'un channel : validations en attente, ordinateur commun du groupe, routines de ses agents. */
export function ChannelSidePanel({
  open,
  onOpenChange,
  channel,
  approvals,
  onApprovalsChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  channel: ChannelInfo
  approvals: PendingApproval[]
  onApprovalsChanged: () => void
}) {
  const [routines, setRoutines] = useState<GroupRoutine[] | null>(null)
  const [agentsDialog, setAgentsDialog] = useState<{ open: boolean; agentId: string | null }>({ open: false, agentId: null })
  const [runningId, setRunningId] = useState<string | null>(null)
  const [runNotice, setRunNotice] = useState<{ id: string; text: string; error?: boolean } | null>(null)
  const isGroup = channel.agents.length >= SHARED_COMPUTER_MIN_AGENTS

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get<{ routines: GroupRoutine[] }>("/api/routines", { params: { channelId: channel.id } })
      setRoutines(data.routines)
    } catch {
      setRoutines([])
    }
  }, [channel.id])

  const stopRoutine = async (routine: GroupRoutine) => {
    setRunningId(routine.id)
    setRunNotice(null)
    try {
      await axios.post("/api/routines/stop", { agentId: routine.agentId, routineId: routine.id })
      setRunNotice({ id: routine.id, text: "Routine arrêtée. Les actions déjà effectuées ne sont pas annulées." })
      await load()
    } catch (error) {
      setRunNotice({ id: routine.id, error: true, text: axios.isAxiosError(error) ? error.response?.data?.error ?? "Impossible d'arrêter la routine." : "Impossible d'arrêter la routine." })
    } finally {
      setRunningId(null)
    }
  }

  // Modifier : la conversation du groupe passe en mode édition, l'agent qui exécute la routine répond.
  const editRoutine = (routine: GroupRoutine) => {
    window.dispatchEvent(new CustomEvent<RoutineEditEventDetail>("routine-edit-requested", {
      detail: { agentId: routine.agentId, channelId: channel.id, routine: routine as unknown as SavedRoutine },
    }))
  }

  const toggleRoutine = async (routine: GroupRoutine) => {
    setRunningId(routine.id)
    try {
      await axios.patch("/api/routines", { agentId: routine.agentId, routineId: routine.id, isActive: !routine.isActive })
      await load()
    } catch {
      setRunNotice({ id: routine.id, error: true, text: "Impossible de changer l'état de la routine." })
    } finally {
      setRunningId(null)
    }
  }

  // Lancer une routine tout de suite, pour la tester (le résultat arrive dans la conversation du groupe).
  const runNow = async (routine: GroupRoutine) => {
    setRunningId(routine.id)
    setRunNotice(null)
    try {
      const { data } = await axios.post<{ alreadyRunning: boolean }>("/api/routines/run", { agentId: routine.agentId, routineId: routine.id })
      setRunNotice({ id: routine.id, text: data.alreadyRunning ? "Déjà en cours d'exécution." : "Lancée : le résultat sera posté dans la conversation." })
      await load()
    } catch (error) {
      setRunNotice({ id: routine.id, error: true, text: axios.isAxiosError(error) ? error.response?.data?.error ?? "Impossible de lancer la routine." : "Impossible de lancer la routine." })
    } finally {
      setRunningId(null)
    }
  }

  // Rechargées à l'ouverture, puis toutes les 20 s tant que le panneau est visible.
  useEffect(() => {
    if (!open) return
    void load()
    const timer = window.setInterval(load, 20000)
    const onChanged = (event: Event) => {
      if ((event as CustomEvent<{ channelId?: string }>).detail?.channelId === channel.id) void load()
    }
    window.addEventListener("routines-changed", onChanged)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("routines-changed", onChanged)
    }
  }, [open, load, channel.id])

  return (
    <aside
      className={`fixed right-0 top-0 z-40 flex h-screen w-[350px] flex-col border-l bg-background transition-transform duration-300 ease-in-out ${open ? "translate-x-0" : "translate-x-full"}`}
    >
      <div className="flex h-[72px] shrink-0 items-center justify-between border-b pl-5 pr-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">Espace du groupe</h2>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {isGroup ? "Ordinateur commun et routines" : "Routines de l'agent"}
          </p>
        </div>
        <Button aria-label="Fermer le panneau" size="icon" variant="ghost" className="size-9" onClick={() => onOpenChange(false)}>
          <ChevronRight className="size-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-5">
        <PendingApprovals approvals={approvals} onDecided={onApprovalsChanged} />

        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="size-4 text-muted-foreground" /> Agents du groupe
          </h3>
          <p className="text-xs leading-5 text-muted-foreground">
            Réglez à la main le prompt système, les outils et la mémoire de chaque agent, sans quitter le groupe.
          </p>
          <ul className="space-y-1.5">
            {channel.agents.map((agent) => (
              <li key={agent.agentId} className="flex items-center gap-2.5 rounded-xl border px-3 py-2">
                <AgentOrb agent={agent} size={24} />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {agent.name}
                  {agent.agentId === channel.mainAgentId && channel.agents.length > 1 && <span className="ml-1.5 text-xs text-muted-foreground">principal</span>}
                </span>
                <Button size="sm" variant="ghost" className="h-8 rounded-full px-3" onClick={() => setAgentsDialog({ open: true, agentId: agent.agentId })}>
                  <SlidersHorizontal className="size-3.5" /> Réglages
                </Button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Monitor className="size-4 text-muted-foreground" /> Ordinateur
          </h3>
          {isGroup ? (
            <>
              <p className="text-xs leading-5 text-muted-foreground">
                Dans ce groupe, les agents utilisent <strong>le même ordinateur</strong> : ils s&apos;y échangent des fichiers et
                voient le travail des autres. Leur ordinateur personnel n&apos;est pas utilisé ici.
              </p>
              <VMDesktop channelId={channel.id} />
            </>
          ) : (
            <p className="text-xs leading-5 text-muted-foreground">
              Ce channel n&apos;a qu&apos;un agent : il garde son ordinateur personnel (visible depuis sa conversation). Avec au moins{" "}
              {SHARED_COMPUTER_MIN_AGENTS} agents, le groupe partage un ordinateur commun.
            </p>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Repeat2 className="size-4 text-muted-foreground" /> Routines
          </h3>
          <p className="text-xs leading-5 text-muted-foreground">
            Routines propres à ce groupe, indépendantes de celles des agents. Demandez-en une dans la conversation : un agent du
            groupe l&apos;exécute alors avec l&apos;ordinateur commun. « Modifier » ouvre la modification dans la conversation.
          </p>
          {routines === null ? (
            <p className="text-xs text-muted-foreground">Chargement…</p>
          ) : routines.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">Aucune routine dans ce groupe.</p>
          ) : (
            routines.map((routine) => {
              const executor = channel.agents.find((a) => a.agentId === routine.agentId)
              return (
                <article key={routine.id} className="rounded-xl border p-3">
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">{routine.name}</p>
                    <Badge variant={routine.executionStatus === "running" ? "default" : routine.isActive ? "secondary" : "outline"}>
                      {routine.executionStatus === "running" ? "En cours" : routine.executionStatus === "awaiting_approval" ? "À valider" : routine.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{routine.goal}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Repeat2 className="size-3" />{FREQUENCY[routine.schedule.frequency] ?? routine.schedule.frequency} à {routine.schedule.time}</span>
                    <span className="flex items-center gap-1">
                      <Clock3 className="size-3" />
                      {routine.nextRunAt
                        ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: routine.schedule.timezone }).format(new Date(routine.nextRunAt))
                        : "Aucune exécution à venir"}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {routine.executionStatus === "running" || routine.executionStatus === "awaiting_approval" || routine.executionStatus === "queued" ? (
                      <Button size="sm" variant="destructive" disabled={runningId === routine.id} onClick={() => void stopRoutine(routine)}>
                        {runningId === routine.id ? <Loader2 className="size-3.5 animate-spin" /> : <Square className="size-3.5 fill-current" />}
                        Arrêter
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={runningId === routine.id || !routine.isActive}
                        title={routine.isActive ? undefined : "Activez la routine pour la lancer"}
                        onClick={() => void runNow(routine)}
                      >
                        {runningId === routine.id ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                        Lancer maintenant
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => editRoutine(routine)}>
                      <Pencil className="size-3.5" />
                      Modifier
                    </Button>
                    <Button size="sm" variant="ghost" disabled={runningId === routine.id} onClick={() => void toggleRoutine(routine)}>
                      <Power className="size-3.5" />
                      {routine.isActive ? "Désactiver" : "Activer"}
                    </Button>
                    {runNotice?.id === routine.id && (
                      <span className={`text-xs ${runNotice.error ? "text-destructive" : "text-muted-foreground"}`}>{runNotice.text}</span>
                    )}
                  </div>
                  {(executor || routine.agentName) && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                      Exécutée par
                      <AgentOrb agent={executor ?? { agentImage: routine.agentImage }} size={16} />
                      <span className="text-foreground">{executor?.name ?? routine.agentName}</span>
                    </p>
                  )}
                </article>
              )
            })
          )}
        </section>
      </div>

      <GroupAgentsDialog
        open={agentsDialog.open}
        onOpenChange={(value) => setAgentsDialog((current) => ({ ...current, open: value }))}
        agents={channel.agents}
        initialAgentId={agentsDialog.agentId}
      />
    </aside>
  )
}

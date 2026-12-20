"use client"

import { Loader2, PauseCircle, PlayCircle, Trash2, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { AgentConfigContext } from "@/context/AgentConfigContext"
import { toast } from "@/components/ui/toast"
import axios, { AxiosError } from "axios"
import { useRouter } from "next/navigation"
import { useContext, useState } from "react"

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof AxiosError) {
    const message = error.response?.data?.error
    if (typeof message === "string") return message
  }

  return fallback
}

export function AgentSettingsTab() {
  const { agentConfig, setAgentConfig } = useContext(AgentConfigContext)
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const router = useRouter()

  const isPaused = agentConfig?.e2bSandboxStatus === "paused"
  const isActive = !isPaused

  const updateAgentStatus = async (nextActive: boolean) => {
    if (!agentConfig?.agentId) return

    const previousStatus = agentConfig.e2bSandboxStatus
    const nextStatus = nextActive ? "active" : "paused"
    const nextPausedAt = nextActive ? null : new Date().toISOString()

    setIsUpdatingStatus(true)
    setAgentConfig((current: any) => ({
      ...current,
      e2bSandboxStatus: nextStatus,
      e2bPausedAt: nextPausedAt,
    }))

    try {
      await axios.put("/api/agent", {
        ...agentConfig,
        e2bSandboxStatus: nextStatus,
        e2bPausedAt: nextPausedAt,
      })

      toast.add({
        title: nextActive ? "Agent réactivé" : "Agent en pause",
        description: nextActive
          ? "Cet agent est de nouveau actif."
          : "Cet agent reste inactif jusqu'à sa réactivation.",
        type: "success",
      })
    } catch (error) {
      setAgentConfig((current: any) => ({
        ...current,
        e2bSandboxStatus: previousStatus,
      }))
      toast.add({
        title: "Impossible de changer l'état de l'agent",
        description: getErrorMessage(error, "Réessayez dans un instant."),
        type: "error",
      })
    } finally {
      setIsUpdatingStatus(false)
    }
  }

  const deleteAgent = async () => {
    if (!agentConfig?.agentId) return

    setIsDeleting(true)

    try {
      await axios.delete("/api/agent", {
        params: { agentId: agentConfig.agentId },
      })

      toast.add({
        title: "Agent supprimé",
        description: `${agentConfig.name} a été supprimé définitivement.`,
        type: "success",
      })
      setIsDeleteDialogOpen(false)
      router.push("/workspace")
      router.refresh()
    } catch (error) {
      toast.add({
        title: "Impossible de supprimer l'agent",
        description: getErrorMessage(error, "Please try again in a moment."),
        type: "error",
      })
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-7">
      <div>
        <h3 className="font-semibold">Gestion de l'agent</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Options générales de cet agent.
        </p>
      </div>

      <div className="rounded-xl border bg-background p-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
            {isActive ? (
              <PlayCircle className="size-4 text-emerald-600" />
            ) : (
              <PauseCircle className="size-4 text-amber-600" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Activité</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Mettez l'agent en pause : il reste inactif jusqu'à sa réactivation.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isUpdatingStatus && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                <Switch
                  checked={isActive}
                  disabled={isUpdatingStatus || !agentConfig?.agentId}
                  onCheckedChange={updateAgentStatus}
                  aria-label="Activer ou mettre l'agent en pause"
                />
              </div>
            </div>
            <div className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs">
              État actuel :{" "}
              <span className="font-medium text-foreground">
                {isActive ? "Actif" : "En pause"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-destructive/20 bg-destructive/[0.03] p-4">
        <h3 className="text-sm font-semibold text-destructive">Zone de danger</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Supprime définitivement cet agent, ses routines, ses workflows et sa conversation.
        </p>
        <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <AlertDialogTrigger render={<Button className="mt-4" variant="destructive" />}>
            <Trash2 className="size-4" />
            Supprimer l'agent
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogMedia className="bg-destructive/10 text-destructive">
                <TriangleAlert className="size-5" />
              </AlertDialogMedia>
              <AlertDialogTitle>Supprimer {agentConfig?.name || "cet agent"} ?</AlertDialogTitle>
              <AlertDialogDescription>
                Cette action est irréversible. L'agent, ses sous-agents, ses routines, ses workflows et sa conversation seront supprimés définitivement.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={isDeleting}
                onClick={deleteAgent}
              >
                {isDeleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                {isDeleting ? "Suppression…" : "Supprimer l'agent"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}

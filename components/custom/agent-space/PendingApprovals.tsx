"use client"

import axios from "axios"
import { Check, Loader2, ShieldCheck, X } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import type { PendingApproval } from "./ChatPanel/hooks/usePendingApprovals"

const DOT: Record<number, string> = { 1: "bg-emerald-500", 2: "bg-amber-500", 3: "bg-red-500" }

/** Actions de routines en pause, à valider à la main (barre latérale droite). */
export function PendingApprovals({ approvals, onDecided }: { approvals: PendingApproval[]; onDecided: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)

  if (approvals.length === 0) return null

  const decide = async (approval: PendingApproval, approved: boolean, always = false) => {
    setBusy(approval.workflowId)
    try {
      await axios.post("/api/agent/workflows", { workflowId: approval.workflowId, approved, always: approved && always })
      toast.add({
        type: "success",
        title: approved ? "Action validée" : "Action refusée",
        description: approved ? "La routine reprend." : "La routine est arrêtée.",
      })
      onDecided()
    } catch {
      toast.add({ type: "error", title: "Impossible d'enregistrer votre décision", description: "Réessayez dans un instant." })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="mb-5 space-y-3" aria-label="Actions à valider">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-amber-600" />
        <h3 className="text-sm font-semibold">À valider</h3>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          {approvals.length}
        </span>
      </div>

      {approvals.map((approval) => (
        <article key={approval.workflowId} className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] p-3.5">
          <p className="text-xs text-muted-foreground">Routine en pause{approval.agentName ? ` · ${approval.agentName}` : ""}</p>
          <p className="text-sm font-medium">{approval.routineName}</p>

          <ul className="mt-2.5 space-y-2">
            {approval.actions.map((action, index) => (
              <li key={`${action.tool}-${index}`} className="rounded-lg bg-background px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  {action.level != null && (
                    <span title={`Niveau ${action.level}`} className={cn("size-1.5 rounded-full", DOT[action.level] ?? "bg-muted-foreground")} />
                  )}
                  {action.label ?? action.tool}
                  {action.level === 3 && <span className="font-normal text-muted-foreground">· autorisation stricte</span>}
                </p>
                <p className="mt-1 line-clamp-3 break-words font-mono text-[11px] leading-4 text-muted-foreground">{action.summary}</p>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy === approval.workflowId} onClick={() => decide(approval, false)} className="text-muted-foreground">
              <X className="size-3.5" /> Refuser
            </Button>
            {approval.canAlwaysApprove && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy === approval.workflowId}
                onClick={() => decide(approval, true, true)}
                title="Ne plus demander pour ces actions pendant cette exécution"
                className="rounded-full"
              >
                Toujours oui (cette exécution)
              </Button>
            )}
            <Button size="sm" disabled={busy === approval.workflowId} onClick={() => decide(approval, true)} className="rounded-full px-4">
              {busy === approval.workflowId ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Valider
            </Button>
          </div>
        </article>
      ))}
    </section>
  )
}

"use client"

import { useEffect, useState } from "react"
import axios from "axios"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { formatBytes } from "@/lib/attachment-types"
import { cn } from "@/lib/utils"

type Meter = { used: number; limit: number }
type TokenMeter = Meter & { remaining: number; resetsAt: string | null }
type Usage = {
  tokens: { session: TokenMeter; week: TokenMeter }
  daily: { searches: Meter; plans: Meter; routines: Meter; resetsAt: string }
  storage: Meter
}

const compact = (n: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n)

function resetsIn(iso: string | null) {
  if (!iso) return "Starts with your next message"
  const minutes = Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days > 0) return `Resets in ${days}d ${hours}h`
  if (hours > 0) return `Resets in ${hours}h ${rest}min`
  return `Resets in ${rest}min`
}

function Bar({
  label, hint, used, limit, format = String,
}: Meter & { label: string; hint?: string; format?: (n: number) => string }) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0
  const percent = Math.round(ratio * 100)
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className={cn("text-xs tabular-nums", ratio >= 1 ? "font-medium text-destructive" : "text-muted-foreground")}>
          {percent}% used
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}
      >
        <div
          className={cn("h-full rounded-full transition-all", ratio >= 1 ? "bg-destructive" : ratio >= 0.8 ? "bg-amber-500" : "bg-foreground")}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span className="tabular-nums">{format(used)} / {format(limit)}</span>
        {hint && <span>{hint}</span>}
      </div>
    </div>
  )
}

/** Détail de la consommation : limites 5 h / hebdo, quotas du jour, stockage. Rendu hors du menu utilisateur (qui se ferme). */
export function UsageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(false)
    axios.get<Usage>("/api/user/usage")
      .then((r) => !cancelled && setUsage(r.data))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Usage</DialogTitle>
          <DialogDescription>
            Your agents&apos; activity is measured in tokens, with a limit for every 5 hours and one per week.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-sm text-destructive">Unable to load your usage. Please try again.</p>}
        {!usage && !error && <div className="h-56 animate-pulse rounded-lg bg-muted/60" />}

        {usage && (
          <div className="space-y-5">
            <Bar label="Current session (5 hours)" hint={resetsIn(usage.tokens.session.resetsAt)} format={compact} {...usage.tokens.session} />
            <Bar label="Weekly limit" hint={resetsIn(usage.tokens.week.resetsAt)} format={compact} {...usage.tokens.week} />

            <div className="space-y-3 border-t pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Today · {resetsIn(usage.daily.resetsAt).toLowerCase()}
              </p>
              <Bar label="Web searches" {...usage.daily.searches} />
              <Bar label="Plans" {...usage.daily.plans} />
              <Bar label="Routines" {...usage.daily.routines} />
            </div>

            <div className="border-t pt-4">
              <Bar label="File storage" format={formatBytes} {...usage.storage} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

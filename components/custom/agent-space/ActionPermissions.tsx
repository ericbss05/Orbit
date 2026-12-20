"use client"

import { ChevronDown } from "lucide-react"
import { useState } from "react"

import { APPROVAL_LEVEL_LABELS, TOOL_ACTION_CATALOG, type ApprovalLevel } from "@/lib/tool-actions/catalog"
import { cn } from "@/lib/utils"

const DOT: Record<ApprovalLevel, string> = { 1: "bg-emerald-500", 2: "bg-amber-500", 3: "bg-red-500" }

/** Répertoire des actions d'un outil classées par niveau d'autorisation (lecture seule). Null si l'outil n'est pas classé. */
export function ActionPermissions({ toolSlug }: { toolSlug: string }) {
  const toolkit = TOOL_ACTION_CATALOG[toolSlug.toLowerCase()]
  const [open, setOpen] = useState(false)
  if (!toolkit) return null

  const entries = Object.values(toolkit.actions)
  const levels: ApprovalLevel[] = [1, 2, 3]

  return (
    <div className="rounded-xl border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left"
      >
        <span>
          <span className="block text-sm font-medium">Permissions · {toolkit.name}</span>
          <span className="block text-xs text-muted-foreground">
            {levels.map((l) => `${entries.filter((e) => e[0] === l).length + (toolkit.prefixes ?? []).filter((f) => f.level === l).length} niv. ${l}`).join(" · ")}
          </span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-4 border-t px-3 py-3">
          {levels.map((level) => (
            <section key={level}>
              <p className="flex items-center gap-2 text-xs font-medium">
                <span className={cn("size-2 rounded-full", DOT[level])} />
                Niveau {level} · {APPROVAL_LEVEL_LABELS[level].short}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{APPROVAL_LEVEL_LABELS[level].description}</p>
              <ul className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                {Object.entries(toolkit.actions)
                  .filter(([, [l]]) => l === level)
                  .map(([slug, [, label]]) => (
                    <li key={slug} title={slug} className="truncate text-muted-foreground">
                      {label}
                    </li>
                  ))}
                {(toolkit.prefixes ?? [])
                  .filter((family) => family.level === level)
                  .map((family) => (
                    <li key={family.prefix} title={`${family.prefix}*`} className="truncate text-muted-foreground">
                      {family.label} · toute la famille
                    </li>
                  ))}
              </ul>
            </section>
          ))}
          <p className="text-[11px] text-muted-foreground">
            Une action absente de cette liste demande toujours une autorisation stricte.
          </p>
        </div>
      )}
    </div>
  )
}

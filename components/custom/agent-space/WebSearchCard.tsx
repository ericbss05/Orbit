"use client"

import { ChevronDown, TriangleAlert } from "lucide-react"
import { useState } from "react"

import type { WebSearchInfoData } from "@/lib/openai/agent-response-schema"
import { cn } from "@/lib/utils"

const MAX_LOGOS = 4

type Source = WebSearchInfoData["sources"][number]

function formatDate(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

function favicon(domain: string) {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
}

function SourceLogo({ source }: { source: Source }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${source.title} · ${source.domain}`}
      aria-label={`${source.title} (${source.domain})`}
      className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-background transition-transform hover:scale-110 focus-visible:scale-110"
    >
      <img src={favicon(source.domain)} alt="" className="size-4 rounded-sm" loading="lazy" />
    </a>
  )
}

/**
 * Sources utilisées par l'agent, une fois la réponse affichée : seulement les
 * logos cliquables (4 max, « +N » pour voir les autres), et un chevron qui
 * déplie le détail (requêtes, titres, dates, extraits, quota).
 */
export function WebSearchCard({ info }: { info: WebSearchInfoData }) {
  const [showAll, setShowAll] = useState(false)
  const [open, setOpen] = useState(false)

  const sources = info.sources
  const visible = showAll ? sources : sources.slice(0, MAX_LOGOS)
  const hidden = sources.length - MAX_LOGOS

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {visible.map((source) => (
            <SourceLogo key={source.url} source={source} />
          ))}

          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              aria-expanded={showAll}
              aria-label={showAll ? "Show fewer sources" : `Show ${hidden} more sources`}
              className="flex h-7 shrink-0 items-center justify-center rounded-full border bg-background px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted"
            >
              {showAll ? "Less" : `+${hidden}`}
            </button>
          )}

          {sources.length === 0 && (
            <span className="text-xs text-muted-foreground">Searched the web, no sources found</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Hide source details" : "Show source details"}
          className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {sources.length > 0 && (
            <span>
              {sources.length} source{sources.length === 1 ? "" : "s"}
            </span>
          )}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </button>
      </div>

      {open && (
        <div className="space-y-3 rounded-2xl border bg-card px-3.5 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {info.queries.map((query, index) => (
              <span
                key={index}
                className="max-w-full truncate rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground"
              >
                “{query}”
              </span>
            ))}
            {info.quota.limit > 0 && (
              <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                {info.quota.used}/{info.quota.limit} searches today
              </span>
            )}
          </div>

          {info.quotaReached && (
            <p className="flex items-center gap-1.5 text-xs text-amber-600">
              <TriangleAlert className="size-3.5 shrink-0" />
              Daily web search quota reached: some searches were skipped.
            </p>
          )}

          {sources.length > 0 && (
            <ul className="space-y-2.5 border-t pt-3">
              {sources.map((source) => (
                <li key={source.url} className="flex gap-2.5">
                  <img src={favicon(source.domain)} alt="" className="mt-0.5 size-4 shrink-0 rounded-sm" loading="lazy" />
                  <div className="min-w-0">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {source.title}
                    </a>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {source.domain}
                      {formatDate(source.publishedDate) && ` · ${formatDate(source.publishedDate)}`}
                    </p>
                    {source.snippet && (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{source.snippet}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

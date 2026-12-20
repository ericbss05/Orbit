import { Check, Globe, Loader2, TriangleAlert, X } from "lucide-react"

import type { LiveSearch } from "./liveSearch"

/**
 * Affichée pendant que l'agent répond : montre chaque recherche web dès qu'elle
 * démarre, puis fait apparaître ses sources une à une quand elles arrivent.
 */
export function LiveSearchCard({ live }: { live: LiveSearch }) {
  const searching = live.searches.some((s) => s.status === "searching")

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full max-w-[88%] animate-in fade-in-0 slide-in-from-bottom-1 space-y-3 rounded-[20px] border bg-card px-4 py-3 duration-300"
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Globe className={`size-4 shrink-0 text-muted-foreground ${searching ? "animate-pulse" : ""}`} />
        <span className="min-w-0 flex-1 truncate">
          {live.agentName ? `${live.agentName} is ` : ""}
          {searching ? "searching the web…" : "searched the web"}
        </span>
        {live.quota && (
          <span className="shrink-0 text-[11px] font-normal text-muted-foreground">
            {live.quota.used}/{live.quota.limit} today
          </span>
        )}
      </div>

      {live.searches.map((search, index) => (
        <div key={index} className="space-y-2 animate-in fade-in-0 duration-300">
          <div className="flex items-center gap-2 text-xs">
            {search.status === "searching" && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
            {search.status === "done" && <Check className="size-3.5 shrink-0 text-emerald-600" />}
            {search.status === "failed" && <X className="size-3.5 shrink-0 text-destructive" />}
            <span className="min-w-0 truncate text-muted-foreground">“{search.query}”</span>
            {search.status === "done" && (
              <span className="shrink-0 text-muted-foreground">
                · {search.sources.length} source{search.sources.length === 1 ? "" : "s"}
              </span>
            )}
            {search.status === "failed" && <span className="shrink-0 text-destructive">· failed</span>}
          </div>

          {search.sources.length > 0 && (
            <ul className="space-y-1.5 pl-5">
              {search.sources.map((source, i) => (
                <li
                  key={source.url}
                  className="flex min-w-0 items-center gap-2 animate-in fade-in-0 slide-in-from-left-1 duration-300 [animation-fill-mode:backwards]"
                  style={{ animationDelay: `${i * 120}ms` }}
                >
                  <img
                    src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(source.domain)}&sz=32`}
                    alt=""
                    className="size-4 shrink-0 rounded-sm"
                    loading="lazy"
                  />
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="min-w-0 truncate text-xs hover:underline"
                  >
                    {source.title}
                  </a>
                  <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">{source.domain}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      {live.quotaReached && (
        <p className="flex items-center gap-1.5 text-xs text-amber-600">
          <TriangleAlert className="size-3.5 shrink-0" />
          Daily web search quota reached: further searches are skipped.
        </p>
      )}
    </div>
  )
}

"use client"

import { Download, File as FileIcon, FileText, Music } from "lucide-react"

import { formatBytes, isInlineSafe, type AttachmentInfo } from "@/lib/attachment-types"
import { cn } from "@/lib/utils"

const src = (a: AttachmentInfo) => `/api/attachments/${encodeURIComponent(a.id)}`

/** Fichiers d'un message : images et vidéos affichées, audio avec lecteur, autres en pastille téléchargeable. */
export function AttachmentList({ attachments, align = "start" }: { attachments: AttachmentInfo[]; align?: "start" | "end" }) {
  if (!attachments?.length) return null

  const media = attachments.filter((a) => (a.kind === "image" || a.kind === "video") && isInlineSafe(a.mime))
  const others = attachments.filter((a) => !media.includes(a))

  return (
    <div className={cn("flex min-w-0 max-w-full flex-col gap-2", align === "end" ? "items-end" : "items-start")}>
      {media.length > 0 && (
        <div className={cn("flex flex-wrap gap-2", align === "end" && "justify-end")}>
          {media.map((a) =>
            a.kind === "image" ? (
              <a key={a.id} href={src(a)} target="_blank" rel="noreferrer noopener" title={a.name}>
                <img
                  src={src(a)}
                  alt={a.name}
                  loading="lazy"
                  className="max-h-72 max-w-full rounded-2xl border bg-muted object-cover sm:max-w-sm"
                />
              </a>
            ) : (
              <video
                key={a.id}
                src={src(a)}
                controls
                preload="metadata"
                className="max-h-80 max-w-full rounded-2xl border bg-black sm:max-w-md"
              />
            )
          )}
        </div>
      )}

      {others.map((a) =>
        a.kind === "audio" ? (
          <div key={a.id} className="flex w-full max-w-sm flex-col gap-1 rounded-2xl border bg-card p-2.5">
            <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <Music className="size-3.5 shrink-0" /> {a.name}
            </p>
            <audio src={src(a)} controls preload="metadata" className="w-full" />
          </div>
        ) : (
          <a
            key={a.id}
            href={src(a)}
            target="_blank"
            rel="noreferrer noopener"
            className="flex max-w-full items-center gap-2.5 rounded-2xl border bg-card px-3 py-2 text-foreground transition-colors hover:bg-muted"
          >
            {a.kind === "document" ? <FileText className="size-4 shrink-0" /> : <FileIcon className="size-4 shrink-0" />}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{a.name}</span>
              <span className="block text-[11px] text-muted-foreground">{formatBytes(a.size)}</span>
            </span>
            <Download className="ml-1 size-3.5 shrink-0 text-muted-foreground" />
          </a>
        )
      )}
    </div>
  )
}

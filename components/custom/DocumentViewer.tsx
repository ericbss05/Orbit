"use client"

import axios from "axios"
import { Download, Loader2 } from "lucide-react"
import { useEffect, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { USER_MD } from "@/components/custom/agent-space/ChatPanel/constants"

type View =
  | { kind: "pdf"; name: string; url: string }
  | { kind: "html"; name: string; html: string }
  | { kind: "markdown"; name: string; text: string }
  | { kind: "text"; name: string; text: string }
  | { kind: "table"; name: string; sheets: { name: string; rows: string[][]; truncated: boolean }[] }

// Mise en forme du HTML (Word, .html) affiché dans un cadre isolé : aucun script ne peut s'y exécuter.
const FRAME_CSS = `body{font:15px/1.6 system-ui,sans-serif;color:#1a1a1a;margin:24px;max-width:780px}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px}h1,h2,h3{line-height:1.25}`

// Compléments pour un document (titres plus grands, tableaux, code lisible sur fond clair).
const MD_EXTRA = [
  "[&_h1]:mt-6 [&_h1]:text-2xl [&_h2]:mt-5 [&_h2]:text-xl [&_h3]:mt-4 [&_h3]:text-lg",
  "[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_td]:border [&_th]:bg-muted [&_th]:px-3 [&_td]:px-3 [&_th]:py-1.5 [&_td]:py-1.5 [&_th]:text-left",
  "[&_code]:!bg-muted [&_pre]:!bg-muted [&_blockquote]:!border-border",
].join(" ")

/** Aperçu d'un document dans l'app (PDF, Word, Excel, CSV, Markdown, texte…), sans le télécharger. */
export function DocumentViewer({ documentId, name, onClose }: { documentId: string | null; name: string; onClose: () => void }) {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState(0)

  useEffect(() => {
    if (!documentId) return
    let ignore = false
    setView(null)
    setError(null)
    setSheet(0)
    axios
      .get<View>(`/api/documents/${encodeURIComponent(documentId)}`, { params: { view: 1 } })
      .then(({ data }) => !ignore && setView(data))
      .catch((e) => !ignore && setError((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? "Aperçu indisponible."))
    return () => {
      ignore = true
    }
  }, [documentId])

  const download = async () => {
    if (!documentId) return
    const { data } = await axios.get<{ url: string }>(`/api/documents/${encodeURIComponent(documentId)}`)
    window.open(data.url, "_blank", "noopener")
  }

  const currentSheet = view?.kind === "table" ? view.sheets[sheet] : null

  return (
    <Dialog open={documentId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[86vh] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-4xl">
        <div className="flex items-center gap-3 border-b px-5 py-3.5 pr-14">
          <DialogTitle className="min-w-0 flex-1 truncate text-base font-semibold">{name}</DialogTitle>
          <DialogDescription className="sr-only">Aperçu du document</DialogDescription>
          <Button size="sm" variant="outline" className="rounded-full" onClick={() => void download()}>
            <Download className="size-3.5" /> Télécharger
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-muted/30">
          {error ? (
            <p className="p-10 text-center text-sm text-muted-foreground">{error}</p>
          ) : !view ? (
            <div className="flex h-full items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>
          ) : view.kind === "pdf" ? (
            <iframe title={view.name} src={view.url} className="h-full w-full border-0 bg-background" />
          ) : view.kind === "html" ? (
            <iframe
              title={view.name}
              sandbox=""
              srcDoc={`<!doctype html><meta charset="utf-8"><style>${FRAME_CSS}</style>${view.html}`}
              className="h-full w-full border-0 bg-white"
            />
          ) : view.kind === "markdown" ? (
            <article className={cn(USER_MD, "mx-auto max-w-3xl bg-background px-8 py-6 text-[15px] leading-7", MD_EXTRA)}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _n, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
                {view.text}
              </ReactMarkdown>
            </article>
          ) : view.kind === "text" ? (
            <pre className="whitespace-pre-wrap break-words bg-background p-6 font-mono text-[13px] leading-6">{view.text}</pre>
          ) : (
            <div className="flex h-full flex-col bg-background">
              {view.sheets.length > 1 && (
                <div role="tablist" className="flex gap-1 overflow-x-auto border-b px-3 py-2">
                  {view.sheets.map((s, i) => (
                    <button
                      key={s.name}
                      type="button"
                      role="tab"
                      aria-selected={i === sheet}
                      onClick={() => setSheet(i)}
                      className={cn("shrink-0 rounded-full px-3 py-1 text-sm", i === sheet ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted")}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-max min-w-full border-collapse text-sm">
                  <tbody>
                    {currentSheet?.rows.map((row, r) => (
                      <tr key={r} className={r === 0 ? "sticky top-0 bg-muted font-medium" : "even:bg-muted/30"}>
                        <td className="w-10 border-b border-r px-2 py-1.5 text-right text-xs text-muted-foreground">{r + 1}</td>
                        {row.map((cell, c) => (
                          <td key={c} className="max-w-72 truncate border-b border-r px-3 py-1.5" title={cell}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {currentSheet?.truncated && <p className="p-3 text-center text-xs text-muted-foreground">Aperçu limité aux 300 premières lignes : téléchargez le fichier pour tout voir.</p>}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

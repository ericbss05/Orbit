import { RefObject, useContext, useEffect, useRef, useState } from "react"
import { ArrowUp, FileText, Loader2, Paperclip, Square, TriangleAlert, X } from "lucide-react"
import { AgentOrb } from "@/components/custom/AgentOrb"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { AgentConfigContext } from "@/context/AgentConfigContext"
import type { SavedRoutine } from "@/type/Routine"
import { agent } from "../agent-data"
import type { ChannelInfo } from "."
import type { useAttachmentUploads } from "./hooks/useAttachmentUploads"

type Props = {
  inputRef: RefObject<HTMLTextAreaElement | null>
  userInput: string
  onChange: (value: string) => void
  loading: boolean
  editingMessageId: string | null
  editingRoutine: SavedRoutine | null
  onSend: () => void
  onStop: () => void
  onCancelMessageEdit: () => void
  onCancelRoutineEdit: () => void
  channel?: ChannelInfo
  uploads: ReturnType<typeof useAttachmentUploads>
}

function EditBanner({ children, label, onCancel }: { children: React.ReactNode; label: string; onCancel: () => void }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3 rounded-full bg-muted py-1 pl-4 pr-1.5 text-xs">
      <span className="truncate">{children}</span>
      <Button aria-label={label} className="size-7 shrink-0 rounded-full" onClick={onCancel} size="icon" variant="ghost">
        <X className="size-4" />
      </Button>
    </div>
  )
}

export function ChatComposer({
  inputRef, userInput, onChange, loading, editingMessageId, editingRoutine,
  onSend, onStop, onCancelMessageEdit, onCancelRoutineEdit, channel, uploads,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [dragging, setDragging] = useState(false)
  const canSend = !loading && (userInput.trim().length > 0 || uploads.hasItems)
  const { agentConfig } = useContext(AgentConfigContext) ?? {}

  const mention = (name: string) => {
    onChange(`${userInput}${userInput && !/\s$/.test(userInput) ? " " : ""}@${name} `)
    inputRef.current?.focus()
  }

  // Sélecteur @ (comme sur les réseaux sociaux) : s'ouvre quand on tape « @ » dans un groupe.
  const [caret, setCaret] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)

  const mentionToken = channel && channel.agents.length > 1 ? /(^|\s)@([^\s@]*)$/.exec(userInput.slice(0, caret)) : null
  const tokenStart = mentionToken ? caret - mentionToken[2].length - 1 : -1
  const query = mentionToken?.[2].toLowerCase() ?? ""
  const options = mentionToken && channel
    ? [
        ...channel.agents.map((a) => ({ key: a.agentId, name: a.name, agent: a as { agentId: string; name: string; agentImage?: string | null } | null, hint: a.agentId === channel.mainAgentId ? "principal" : "" })),
        { key: "all", name: "all", agent: null, hint: "tous les agents" },
      ].filter((o) => o.name.toLowerCase().includes(query))
    : []
  const pickerOpen = options.length > 0 && dismissedAt !== tokenStart

  useEffect(() => setActiveIndex(0), [query, tokenStart])

  const pick = (name: string) => {
    const before = userInput.slice(0, tokenStart)
    const after = userInput.slice(caret)
    const inserted = `@${name} `
    onChange(`${before}${inserted}${after.replace(/^\s/, "")}`)
    const position = before.length + inserted.length
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(position, position)
      setCaret(position)
    })
  }

  // Auto-grow textarea
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [userInput, inputRef])

  return (
    <div className="shrink-0 bg-background px-5 pb-4 pt-2 sm:px-7">
      <div className="mx-auto max-w-3xl">
        {editingMessageId && (
          <EditBanner label="Cancel message edit" onCancel={onCancelMessageEdit}>
            Editing a message — the following messages will be deleted when you send
          </EditBanner>
        )}

        {editingRoutine && (
          <EditBanner label="Cancel routine edit" onCancel={onCancelRoutineEdit}>
            Editing <strong>{editingRoutine.name}</strong>
          </EditBanner>
        )}

        {channel && channel.agents.length > 1 && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Ask:</span>
            {[...channel.agents.map((a) => a.name), "all"].map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => mention(name)}
                className="rounded-full bg-muted px-2.5 py-1 text-foreground transition-colors hover:bg-accent"
              >
                @{name}
                {channel.agents.find((a) => a.name === name)?.agentId === channel.mainAgentId && (
                  <span className="ml-1 text-muted-foreground">★</span>
                )}
              </button>
            ))}
          </div>
        )}

        {uploads.items.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {uploads.items.map((item) => (
              <div
                key={item.localId}
                className="relative flex max-w-[220px] items-center gap-2 rounded-xl border bg-muted py-1.5 pl-1.5 pr-7 text-xs"
              >
                {item.previewUrl ? (
                  <img src={item.previewUrl} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background">
                    <FileText className="size-4 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0 truncate">{item.name}</span>
                {item.status === "uploading" && <Loader2 className="absolute right-2 top-2 size-3.5 animate-spin text-muted-foreground" />}
                {item.status === "error" && <TriangleAlert className="absolute right-2 top-2 size-3.5 text-destructive" />}
                {item.status !== "uploading" && (
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => uploads.remove(item.localId)}
                    className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-background/80 hover:bg-background"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault()
              setDragging(true)
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return
            e.preventDefault()
            setDragging(false)
            uploads.addFiles([...e.dataTransfer.files])
          }}
          className={`relative flex items-end gap-2 rounded-[26px] bg-muted py-1.5 pl-2 pr-1.5 transition-shadow focus-within:ring-1 focus-within:ring-foreground/20 ${dragging ? "ring-2 ring-foreground/40" : ""}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              uploads.addFiles([...(e.target.files ?? [])])
              e.target.value = ""
            }}
          />
          <Button
            aria-label="Attach files"
            title="Attach images, audio, video or documents"
            onClick={() => fileInputRef.current?.click()}
            size="icon"
            variant="ghost"
            className="size-9 shrink-0 rounded-full text-muted-foreground"
          >
            <Paperclip className="size-[18px]" />
          </Button>
          {pickerOpen && (
            <ul
              role="listbox"
              aria-label="Mentionner un agent"
              className="absolute bottom-full left-0 z-20 mb-2 max-h-60 w-72 overflow-y-auto rounded-2xl border bg-popover p-1.5 shadow-lg"
            >
              {options.map((option, index) => (
                <li key={option.key} role="option" aria-selected={index === activeIndex}>
                  <button
                    type="button"
                    // mouseDown : garde le focus dans la zone de texte
                    onMouseDown={(e) => {
                      e.preventDefault()
                      pick(option.name)
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm", index === activeIndex && "bg-muted")}
                  >
                    {option.agent ? (
                      <AgentOrb agent={option.agent} size={24} />
                    ) : (
                      <span className="flex size-6 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">@</span>
                    )}
                    <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
                    {option.hint && <span className="shrink-0 text-xs text-muted-foreground">{option.hint}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <textarea
            ref={inputRef}
            aria-label={`Message ${channel?.name ?? agentConfig?.name ?? agent.name}`}
            rows={1}
            value={userInput}
            onChange={(e) => {
              onChange(e.target.value)
              setCaret(e.target.selectionStart)
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files]
              if (files.length > 0) {
                e.preventDefault()
                uploads.addFiles(files)
              }
            }}
            onKeyDown={(e) => {
              if (pickerOpen) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  setActiveIndex((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length)
                  return
                }
                if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  pick(options[activeIndex].name)
                  return
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  setDismissedAt(tokenStart)
                  return
                }
              }
              if (e.key === "Escape" && editingMessageId) {
                e.preventDefault()
                onCancelMessageEdit()
                return
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                onSend()
              }
            }}
            placeholder={
              editingMessageId
                ? "Rewrite your message"
                : editingRoutine
                  ? "Describe the changes to this routine"
                  : channel
                    ? channel.agents.length > 1
                      ? `Message #${channel.name} — use @name to pick an agent`
                      : `Message #${channel.name}`
                    : "Ask your agent anything"
            }
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 outline-none placeholder:text-muted-foreground"
          />
          {loading ? (
            <Button
              aria-label="Arrêter l'agent"
              title="Arrêter l'agent"
              onClick={onStop}
              size="icon"
              className="size-9 shrink-0 rounded-full bg-foreground text-background transition-opacity hover:bg-foreground/85"
            >
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button
              aria-label="Send message"
              onClick={onSend}
              disabled={!canSend}
              size="icon"
              className="size-9 shrink-0 rounded-full bg-foreground text-background transition-opacity hover:bg-foreground/85 disabled:opacity-30"
            >
              <ArrowUp className="size-[18px]" />
            </Button>
          )}
        </div>

        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Orbit can make mistakes. Check important information.
        </p>
      </div>
    </div>
  )
}
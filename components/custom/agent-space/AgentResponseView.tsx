"use client"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import type { MessageType } from "@/type/Message"
import axios, { AxiosError } from "axios"
import { Check, Loader2, ShieldCheck, X, ChevronDown } from "lucide-react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { useCallback, useEffect, useState } from "react"
import { RoutineCard } from "./RoutineCard"
import { TeamProposalCard } from "./TeamProposalCard"
import { AttachmentList } from "./AttachmentList"
import { PlanCard } from "./PlanCard"
import { WebSearchCard } from "./WebSearchCard"
import { ToolSuggestionCard } from "./ToolSuggestionCard"
import { cn } from "@/lib/utils"

type AgentResponseViewProps = {
  message: MessageType
  agentId: string
  /** Conversation de groupe : la routine créée appartient au groupe. */
  channelId?: string
  onSuggestedReply?: (value: string) => void
  onWorkflowResult?: (result: { response: MessageType["response"], toolCards?: MessageType["toolCards"] }) => void
  onRoutineSaved?: (routineId?: string) => void
}

// Looks up whether a routine was already created from this message.
// The lookup is skipped entirely when the message has no routine card.
function useSavedRoutine(agentId: string, channelId: string | undefined, messageId: string | undefined, enabled: boolean) {
  const shouldLoad = enabled && Boolean(messageId)
  const [state, setState] = useState<{ loaded: boolean; routineId?: string }>({
    loaded: !shouldLoad,
  })

  const load = useCallback(async () => {
    if (!shouldLoad) return

    try {
      const { data } = await axios.get("/api/routines", { params: channelId ? { channelId } : { agentId } })
      const found = (data.routines as { id: string; messageId: string | null }[])
        .find((routine) => routine.messageId === messageId)
      setState({ loaded: true, routineId: found?.id })
    } catch {
      setState({ loaded: true })
    }
  }, [agentId, channelId, messageId, shouldLoad])

  useEffect(() => {
    load()
    window.addEventListener("routines-changed", load)
    return () => window.removeEventListener("routines-changed", load)
  }, [load])

  return state
}

export function AgentResponseView({
  message,
  agentId,
  channelId,
  onSuggestedReply,
  onWorkflowResult,
  onRoutineSaved,
}: AgentResponseViewProps) {
  const response = message.response
  const savedRoutine = useSavedRoutine(agentId, channelId, message.id, Boolean(response?.routine))

  if (!response) {
    return <MarkdownMessage>{message.content}</MarkdownMessage>
  }

  return (
    <div className="space-y-3">
      <MarkdownMessage>{response.message}</MarkdownMessage>
      {response.questions.length > 0 && (
        <div className="space-y-2">
          <ul className="list-disc space-y-1 pl-5">
            {response.questions.map((question) => (
              <li key={question.id}>
                {question.question}
                {question.options.length > 0 && (
                  <div className="mt-2 grid gap-2">
                    {question.options.map((option) => (
                      <Button
                        className="h-auto justify-start whitespace-normal py-2 text-left"
                        key={option.value}
                        onClick={() => onSuggestedReply?.(option.value)}
                        variant="outline"
                      >
                        <span>
                          <span className="block font-medium">{option.label}</span>
                          {option.description && (
                            <span className="block text-xs font-normal text-muted-foreground">
                              {option.description}
                            </span>
                          )}
                        </span>
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {response?.suggestedTools?.map((tool, index) => (
        <div key={`${tool.slug}-${index}`}>
          <ToolSuggestionCard agentId={agentId} onConnectionChange={() => console.log("CONNECTION")}
            tool={tool}
          />
        </div>
      ))}
      {response.routine && savedRoutine.loaded && (
        <RoutineCard
          // Remount when the saved state changes (created or deleted elsewhere)
          // so the internal isCreated state is re-initialised.
          key={savedRoutine.routineId ?? "unsaved"}
          agentId={agentId}
          channelId={channelId}
          routine={response.routine}
          toolCards={message.toolCards ?? []}
          routineId={message.editingRoutineId}
          messageId={message.id}
          savedRoutineId={savedRoutine.routineId}
          onSaved={() => onRoutineSaved?.(message.editingRoutineId)}
        />
      )}
      {response.attachments?.length > 0 && <AttachmentList attachments={response.attachments} />}
      {response.webSearch && <WebSearchCard info={response.webSearch} />}
      {response.plan && (
        <PlanCard
          key={response.plan.planId ?? "plan"}
          plan={response.plan}
          agentId={agentId}
          onFinished={(result) => onWorkflowResult?.(result)}
        />
      )}
      {response.teamProposal && (
        <TeamProposalCard
          // Un message modifié par l'agent (nouvelle proposition) repart d'un état propre.
          key={response.teamProposal.workflowId ?? "team"}
          proposal={response.teamProposal}
          agentId={agentId}
        />
      )}
      {response.confirmation && (
        <ConfirmationCard
          confirmation={response.confirmation}
          agentId={agentId}
          onResult={onWorkflowResult}
        />
      )}
    </div>
  )
}

function formatToolName(tool: string) {
  // "GMAIL_SEND_EMAIL" ou "gmail-send-email" -> "Gmail send email"
  const text = tool.replace(/[_-]+/g, " ").trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function ConfirmationCard({
  confirmation,
  agentId,
  onResult,
}: {
  confirmation: NonNullable<NonNullable<MessageType["response"]>["confirmation"]>
  agentId: string
  onResult?: AgentResponseViewProps["onWorkflowResult"]
}) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  // Pause « connexion » : l'exécution reprend d'elle-même quand tous les outils demandés sont connectés.
  const isConnection = confirmation.kind === "connection"
  const [connected, setConnected] = useState<Set<string>>(new Set())
  const [resumeFailed, setResumeFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    axios
      .get("/api/agent/workflows", {
        params: { workflowId: confirmation.workflowId },
      })
      .then(({ data }) => {
        if (!cancelled && data.decision) {
          setDecision(data.decision)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setLoaded(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [confirmation.workflowId])

  const decide = async (approved: boolean, always = false) => {
    setIsSubmitting(true)
    const targetDecision = approved ? "approved" : "rejected"

    try {
      const { data } = await axios.post("/api/agent/workflows", {
        workflowId: confirmation.workflowId,
        approved,
        always: approved && always,
      })
      setDecision(targetDecision)
      onResult?.(data)
    } catch (error) {
      if (error instanceof AxiosError && error.response?.status === 409) {
        // En cas de conflit (action déjà décidée dans un autre onglet/session)
        const serverDecision = error.response.data?.decision ?? targetDecision
        setDecision(serverDecision)
        toast.add({
          title: "Action déjà traitée",
          description: "Cette confirmation a déjà été enregistrée.",
          type: "info",
        })
      } else {
        if (isConnection) setResumeFailed(true)
        toast.add({
          title: "Unable to process confirmation",
          description: "The action was not executed. Please try again.",
          type: "error",
        })
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const allConnected = isConnection && confirmation.connectTools.every((t) => connected.has(t.slug))
  useEffect(() => {
    if (!allConnected || decision || isSubmitting || resumeFailed) return
    void decide(true).then(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allConnected])

  if (!loaded) return null

  return (
    <section
      className={cn(
        "rounded-2xl border bg-card px-4 py-3.5 transition-opacity",
        decision && "opacity-70"
      )}
    >
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{confirmation.title}</p>
          {confirmation.description && (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {confirmation.description}
            </p>
          )}

          {confirmation.actions.length > 0 && (
            <>
              {/* Noms des tools, toujours visibles */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {confirmation.actions.map((action, index) => (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                    key={`${action.tool}-${index}`}
                  >
                    {action.level != null && (
                      <span
                        title={`Niveau ${action.level}`}
                        className={cn(
                          "size-1.5 rounded-full",
                          action.level === 3 ? "bg-red-500" : action.level === 2 ? "bg-amber-500" : "bg-emerald-500"
                        )}
                      />
                    )}
                    {action.label ?? formatToolName(action.tool)}
                  </span>
                ))}
              </div>

              {/* Dépliant : uniquement le détail */}
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                aria-expanded={open}
              >
                <ChevronDown
                  className={cn("size-3.5 transition-transform", open && "rotate-180")}
                />
                {open ? "Masquer les détails" : "Voir les détails"}
              </button>

              <div
                className={cn(
                  "grid transition-[grid-template-rows] duration-200 ease-out",
                  open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                )}
              >
                <div className="overflow-hidden">
                  <ul className="mt-2 space-y-2 border-l pl-3">
                    {confirmation.actions.map((action, index) => (
                      <li key={`${action.tool}-${index}`}>
                        <p className="text-[11px] font-medium">
                          {action.label ?? formatToolName(action.tool)}
                          {action.level != null && (
                            <span className="ml-1.5 font-normal text-muted-foreground">
                              · niveau {action.level}
                              {action.level === 3 ? " (autorisation stricte)" : ""}
                            </span>
                          )}
                        </p>
                        <p className="break-words font-mono text-[11px] leading-5 text-muted-foreground">
                          {action.summary}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {isConnection && !decision && (
        <div className="mt-3 space-y-2">
          {confirmation.connectTools.map((tool) => (
            <ToolSuggestionCard
              key={tool.slug}
              agentId={agentId}
              tool={tool}
              variant="compact"
              onConnectionChange={(slug, isConnected) =>
                setConnected((current) => {
                  const next = new Set(current)
                  if (isConnected) next.add(slug)
                  else next.delete(slug)
                  return next
                })
              }
            />
          ))}
          {isSubmitting && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Reprise de la tâche…
            </p>
          )}
          {resumeFailed && (
            <Button size="sm" variant="outline" onClick={() => decide(true)} disabled={isSubmitting}>
              Reprendre la tâche
            </Button>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        {decision ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {decision === "approved" ? (
              <Check className="size-3.5" />
            ) : (
              <X className="size-3.5" />
            )}
            {decision === "approved" ? "Approved" : "Cancelled"}
          </span>
        ) : (
          <>
            <Button
              disabled={isSubmitting}
              onClick={() => decide(false)}
              size="sm"
              variant="ghost"
              className="text-muted-foreground"
            >
              Cancel
            </Button>
            {confirmation.canAlwaysApprove && !isConnection && (
              <Button
                disabled={isSubmitting}
                onClick={() => decide(true, true)}
                size="sm"
                variant="outline"
                className="rounded-full px-3"
                title="Ne plus demander pour ces actions, uniquement sur la mission en cours"
              >
                Toujours oui (cette mission)
              </Button>
            )}
            {!isConnection && (
              <Button
                disabled={isSubmitting}
                onClick={() => decide(true)}
                size="sm"
                className="rounded-full px-4"
              >
                {isSubmitting && <Loader2 className="animate-spin" />}
                Confirm
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function MarkdownMessage({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => <h1 className="mb-2 mt-4 text-lg font-semibold first:mt-0">{children}</h1>,
        h2: ({ children }) => <h2 className="mb-2 mt-4 text-base font-semibold first:mt-0">{children}</h2>,
        h3: ({ children }) => <h3 className="mb-1.5 mt-3 font-semibold first:mt-0">{children}</h3>,
        p: ({ children }) => <p className="my-2 leading-6 first:mt-0 last:mb-0">{children}</p>,
        ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
        ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
        blockquote: ({ children }) => <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground">{children}</blockquote>,
        a: ({ children, href }) => <a className="font-medium text-primary underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{children}</a>,
        code: ({ children, className }) => className ? (
          <code className={className}>{children}</code>
        ) : (
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
        ),
        pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">{children}</pre>,
        table: ({ children }) => <div className="my-3 overflow-x-auto"><table className="w-full border-collapse text-left text-xs">{children}</table></div>,
        th: ({ children }) => <th className="border px-2 py-1.5 font-semibold">{children}</th>,
        td: ({ children }) => <td className="border px-2 py-1.5 align-top">{children}</td>,
      }}
    >
      {children}
    </ReactMarkdown>
  )
}
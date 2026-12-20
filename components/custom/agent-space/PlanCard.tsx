"use client"

import { Brain, Check, ChevronDown, CircleDashed, Globe, Loader2, Trash2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import axios from "axios"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import type { AgentPlan, WebSearchInfoData } from "@/lib/openai/agent-response-schema"
import { WebSearchCard } from "./WebSearchCard"
import { cn } from "@/lib/utils"
import type { MessageType } from "@/type/Message"
import type { AttachmentInfo } from "@/lib/attachment-types"

type CatalogTool = { slug: string; name: string; isConnected: boolean }
type StepResult = { index: number; title: string; status: "completed" | "failed" | "skipped"; summary: string; error: string | null; attachments?: AttachmentInfo[]; webSearch?: WebSearchInfoData | null }
type PlanStatus = "loading" | "pending_approval" | "queued" | "running" | "completed" | "failed" | "cancelled"

const ACTIVE: PlanStatus[] = ["queued", "running"]

/**
 * Plan proposé par l'agent pour une demande complexe. Éditable avant approbation ;
 * une fois lancé, il s'exécute en arrière-plan (Inngest) et la carte suit la progression.
 */
export function PlanCard({
  plan: proposal,
  agentId,
  onFinished,
}: {
  plan: AgentPlan
  agentId: string
  onFinished?: (result: { response: NonNullable<MessageType["response"]> }) => void
}) {
  const planId = proposal.planId
  const [plan, setPlan] = useState(proposal)
  const [status, setStatus] = useState<PlanStatus>("loading")
  const [results, setResults] = useState<StepResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // null = automatique (ouvert si à décider ou en cours, replié sinon) ; sinon choix de l'utilisateur.
  const [open, setOpen] = useState<boolean | null>(null)
  const [catalog, setCatalog] = useState<CatalogTool[]>([])
  const seenActive = useRef(false)
  const finishedNotified = useRef(false)

  const apply = (data: { status: PlanStatus; steps?: AgentPlan["steps"]; stepResults?: StepResult[]; summary?: string | null; error?: string | null }) => {
    if (ACTIVE.includes(data.status)) seenActive.current = true
    setStatus(data.status)
    setResults(Array.isArray(data.stepResults) ? data.stepResults : [])
    setError(data.error ?? null)
    setSummary(data.summary ?? null)
    if (data.steps && data.status !== "pending_approval") setPlan((p) => ({ ...p, steps: data.steps! }))
  }

  // État initial, puis suivi toutes les 3 s tant que le plan tourne.
  useEffect(() => {
    if (!planId) return setStatus("cancelled")
    let cancelled = false
    let timer: number | undefined

    const load = async () => {
      try {
        const { data } = await axios.get("/api/agent/plans", { params: { planId } })
        if (cancelled) return
        const wasActive = seenActive.current
        apply(data)
        if (ACTIVE.includes(data.status)) {
          timer = window.setTimeout(load, 3000)
        } else if (wasActive && !finishedNotified.current && (data.status === "completed" || data.status === "failed")) {
          finishedNotified.current = true
          // Observé en direct : on affiche aussi le résultat dans la conversation.
          onFinished?.({ response: buildResultResponse(proposal.title, data) })
        }
      } catch {
        if (!cancelled) setStatus((s) => (s === "loading" ? "cancelled" : s))
      }
    }
    load()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId, status === "queued" || status === "running"])

  useEffect(() => {
    if (status !== "pending_approval" || !agentId) return
    axios
      .get<{ tools: CatalogTool[] }>("/api/tools/status", { params: { agentId } })
      .then(({ data }) => setCatalog(data.tools))
      .catch(() => setCatalog([]))
  }, [status, agentId])

  const updateStep = (index: number, patch: Partial<AgentPlan["steps"][number]>) =>
    setPlan((p) => ({ ...p, steps: p.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)) }))

  const toggleTool = (index: number, slug: string) => {
    const current = plan.steps[index].toolSlugs
    updateStep(index, { toolSlugs: current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug] })
  }

  const approve = async () => {
    if (!planId) return
    setBusy(true)
    try {
      await axios.post("/api/agent/plans", {
        planId,
        action: "approve",
        plan: { title: plan.title, goal: plan.goal, steps: plan.steps },
      })
      setStatus("queued")
    } catch (e) {
      const message = (e as { response?: { data?: { error?: string } } }).response?.data?.error
      toast.add({ type: "error", title: "Unable to start the plan", description: message })
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    if (!planId) return
    setBusy(true)
    try {
      await axios.post("/api/agent/plans", { planId, action: "cancel" })
      setStatus("cancelled")
    } catch {
      toast.add({ type: "error", title: "This plan can no longer be cancelled" })
    } finally {
      setBusy(false)
    }
  }

  // « En file » trop longtemps : aucun worker n'a pris le plan (typiquement, Inngest ne tourne pas en local).
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    setStuck(false)
    if (status !== "queued") return
    const timer = window.setTimeout(() => setStuck(true), 20000)
    return () => window.clearTimeout(timer)
  }, [status])

  if (status === "loading") return null
  const editable = status === "pending_approval"
  const active = ACTIVE.includes(status)
  const done = results.filter((r) => r.status === "completed").length

  // Présenté comme la réflexion de l'agent : un bloc discret et repliable, étapes en ligne de temps.
  // Ouvert tant qu'il y a quelque chose à décider ou à suivre, replié une fois terminé.
  const showBody = open ?? (editable || active)


  const headline = editable
    ? "A préparé un plan"
    : active
      ? status === "queued" ? "Plan en file d'attente" : "Exécute le plan en arrière-plan"
      : status === "completed" ? "Plan terminé" : status === "failed" ? "Plan interrompu" : "Plan annulé"

  return (
    <section className="text-sm">
      <button
        type="button"
        onClick={() => setOpen(!showBody)}
        aria-expanded={showBody}
        className="group flex w-full items-center gap-2 text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        {active ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <Brain className="size-3.5 shrink-0" />}
        <span className={cn("min-w-0 truncate", active && "animate-pulse")}>
          {headline}
          <span className="text-foreground/80"> · {plan.title}</span>
          {(active || status === "completed") && plan.steps.length > 0 && (
            <span className="tabular-nums"> ({done}/{plan.steps.length})</span>
          )}
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", showBody && "rotate-180")} />
      </button>

      {showBody && (
        <div className="mt-2.5 ml-[7px] space-y-3 border-l pl-4">
          {editable ? (
            <Input
              aria-label="Titre du plan"
              value={plan.title}
              maxLength={120}
              disabled={busy}
              onChange={(e) => setPlan((p) => ({ ...p, title: e.target.value }))}
              className="h-8 border-dashed bg-transparent text-sm font-medium shadow-none"
            />
          ) : null}
          <p className="text-xs leading-5 text-muted-foreground">{plan.goal}</p>

          <ol className="space-y-3">
            {plan.steps.map((step, index) => {
              const result = results.find((r) => r.index === index)
              const isCurrent = status === "running" && !result && results.length === index
              return (
                <li key={index} className="relative">
                  <div className="flex items-start gap-2.5">
                    <StepIcon result={result} current={isCurrent} number={index + 1} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {editable ? (
                        <div className="flex items-center gap-2">
                          <Input
                            aria-label={`Titre de l'étape ${index + 1}`}
                            value={step.title}
                            maxLength={120}
                            disabled={busy}
                            onChange={(e) => updateStep(index, { title: e.target.value })}
                            className="h-8 border-dashed bg-transparent shadow-none"
                          />
                          {plan.steps.length > 1 && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-8 shrink-0"
                              aria-label={`Supprimer l'étape ${index + 1}`}
                              disabled={busy}
                              onClick={() => setPlan((p) => ({ ...p, steps: p.steps.filter((_, i) => i !== index) }))}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      ) : (
                        <p className={cn("leading-5", result || isCurrent ? "text-foreground" : "text-muted-foreground")}>{step.title}</p>
                      )}

                      {editable ? (
                        <Textarea
                          aria-label={`Instructions de l'étape ${index + 1}`}
                          value={step.instructions}
                          maxLength={4000}
                          disabled={busy}
                          onChange={(e) => updateStep(index, { instructions: e.target.value })}
                          className="min-h-20 resize-y border-dashed bg-transparent text-xs leading-5 shadow-none"
                        />
                      ) : (
                        <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">{step.instructions}</p>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {editable ? (
                          <>
                            <Chip on={step.usesWebSearch} disabled={busy} onClick={() => updateStep(index, { usesWebSearch: !step.usesWebSearch })}>
                              <Globe className="size-3" /> Recherche web
                            </Chip>
                            {(catalog.length > 0
                              ? catalog
                              : step.toolSlugs.map((slug) => ({ slug, name: slug, isConnected: true }))
                            ).map((tool) => (
                              <Chip key={tool.slug} on={step.toolSlugs.includes(tool.slug)} disabled={busy} onClick={() => toggleTool(index, tool.slug)}>
                                {tool.name}
                                {step.toolSlugs.includes(tool.slug) && !tool.isConnected && catalog.length > 0 && (
                                  <span title="Pas encore connecté" className="text-amber-600">•</span>
                                )}
                              </Chip>
                            ))}
                          </>
                        ) : (
                          <>
                            {step.usesWebSearch && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                <Globe className="size-3" /> Recherche web
                              </span>
                            )}
                            {step.toolSlugs.map((slug) => (
                              <span key={slug} className="text-[11px] text-muted-foreground">{slug}</span>
                            ))}
                          </>
                        )}
                      </div>

                      {result?.webSearch && result.webSearch.sources.length > 0 && (
                        <WebSearchCard info={result.webSearch} />
                      )}

                      {result?.status === "failed" && result.error && (
                        <p className="text-xs leading-5 text-destructive">{result.error}</p>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>

          {stuck && status === "queued" && (
            <p className="text-xs leading-5 text-amber-600">
              Le plan attend d&apos;être pris en charge. En local, lancez le serveur Inngest dans un autre terminal :{" "}
              <code className="rounded bg-muted px-1 py-0.5">npm run inngest:dev</code>, puis arrêtez et relancez le plan.
            </p>
          )}

          {editable && (
            <p className="text-[11px] leading-4 text-muted-foreground">
              Rien ne démarre avant votre accord. Le plan travaille ensuite en arrière-plan avec les seuls outils listés
              à chaque étape (• = pas encore connecté) et poste le résultat ici. Il compte pour l&apos;un de vos plans du jour.
            </p>
          )}
          {status === "failed" && error && (
            <p className="text-xs leading-5 text-destructive">
              {error}
              {/connect|connexion/i.test(error) && (
                <>
                  {" "}
                  <a href="/workspace/connections" className="font-medium underline underline-offset-2">Ouvrir Connexions</a>
                </>
              )}
            </p>
          )}
          {status === "completed" && summary && (
            <p className="text-[11px] text-muted-foreground">Le résultat est posté dans la conversation.</p>
          )}

          {(editable || active) && (
            <div className="flex items-center gap-2">
              {active ? (
                <Button disabled={busy} onClick={cancel} size="sm" variant="ghost" className="-ml-2 text-muted-foreground">Arrêter le plan</Button>
              ) : (
                <>
                  <Button
                    disabled={busy || plan.steps.length === 0 || !plan.title.trim() || plan.steps.some((s) => !s.title.trim() || !s.instructions.trim())}
                    onClick={approve}
                    size="sm"
                    className="rounded-full px-4"
                  >
                    {busy && <Loader2 className="animate-spin" />}
                    Lancer le plan
                  </Button>
                  <Button disabled={busy} onClick={cancel} size="sm" variant="ghost" className="text-muted-foreground">Annuler</Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function StepIcon({ result, current, number }: { result?: StepResult; current: boolean; number: number }) {
  const base = "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-medium"
  if (result?.status === "completed") return <span className={cn(base, "bg-emerald-500/15 text-emerald-600")}><Check className="size-2.5" /></span>
  if (result?.status === "failed") return <span className={cn(base, "bg-destructive/15 text-destructive")}><X className="size-3" /></span>
  if (current) return <span className={cn(base, "bg-muted")}><Loader2 className="size-3 animate-spin" /></span>
  return <span className={cn(base, "bg-muted text-muted-foreground")}>{result ? <CircleDashed className="size-3" /> : number}</span>
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
        on ? "border-foreground/40 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  )
}

function buildResultResponse(title: string, data: { status: PlanStatus; stepResults?: StepResult[]; summary?: string | null; error?: string | null }) {
  const message =
    data.status === "completed"
      ? `**${title}** is done.\n\n${data.summary ?? ""}`
      : `**${title}** stopped.\n\n${data.error ?? ""}`
  return {
    type: "message" as const,
    intent: "immediate_action" as const,
    message,
    questions: [],
    suggestedTools: [],
    routine: null,
    confirmation: null,
    teamProposal: null,
    plan: null,
    webSearch: mergeSources((data.stepResults ?? []).map((r) => r.webSearch)),
    attachments: (data.stepResults ?? []).flatMap((r) => r.attachments ?? []),
  }
}

function mergeSources(infos: Array<WebSearchInfoData | null | undefined>): WebSearchInfoData | null {
  const present = infos.filter((i): i is WebSearchInfoData => Boolean(i && i.sources.length > 0))
  if (present.length === 0) return null
  const sources = new Map<string, WebSearchInfoData["sources"][number]>()
  present.forEach((info) => info.sources.forEach((source) => sources.set(source.url, source)))
  return {
    queries: present.flatMap((i) => i.queries),
    sources: [...sources.values()].slice(0, 30),
    quota: present[present.length - 1].quota,
    quotaReached: present.some((i) => i.quotaReached),
  }
}

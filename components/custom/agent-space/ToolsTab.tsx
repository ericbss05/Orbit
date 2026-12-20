"use client"

import type { ToolSuggestionCardData } from "@/type/Message"
import axios from "axios"
import { Loader2 } from "lucide-react"
import { useContext, useEffect, useState } from "react"
import { Switch } from "@/components/ui/switch"
import { AgentConfigContext } from "@/context/AgentConfigContext"
import { ActionPermissions } from "./ActionPermissions"
import { ToolSuggestionCard } from "./ToolSuggestionCard"

export function ToolsTab() {
  // L'agent vient du contexte (et non de l'URL) : ces réglages servent aussi dans un groupe.
  const agentId: string | undefined = useContext(AgentConfigContext)?.agentConfig?.agentId
  const [tools, setTools] = useState<ToolSuggestionCardData[]>([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    if (!agentId) return

    let isMounted = true
    axios
      .get<{ tools: ToolSuggestionCardData[] }>("/api/tools/status", {
        params: { agentId },
      })
      .then(({ data }) => {
        if (isMounted) setTools(data.tools)
      })
      .catch(() => {
        if (isMounted) setTools([])
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [agentId])

  const updateConnection = (slug: string, isConnected: boolean) => {
    setTools((current) => {
      if (isConnected) return current

      return current.filter((tool) => tool.slug.toLowerCase() !== slug.toLowerCase())
    })
  }

  const connectedTools = tools.filter((tool) => tool.isConnected)

  // Liste blanche : null = tous les outils connectés ; sinon seuls ceux cochés.
  // Enregistrée avec le bouton Save de la fenêtre de configuration.
  const { agentConfig, setAgentConfig } = useContext(AgentConfigContext) ?? {}
  const allowlist: string[] | null = Array.isArray(agentConfig?.toolAllowlist) ? agentConfig.toolAllowlist : null
  const setAllowlist = (next: string[] | null) =>
    setAgentConfig?.((current: any) => ({ ...current, toolAllowlist: next }))
  const isAllowed = (slug: string) => !allowlist || allowlist.some((s) => s.toLowerCase() === slug.toLowerCase())
  const toggleAllowed = (slug: string) =>
    setAllowlist(
      isAllowed(slug)
        ? (allowlist ?? connectedTools.map((t) => t.slug)).filter((s) => s.toLowerCase() !== slug.toLowerCase())
        : [...(allowlist ?? []), slug]
    )

  return (
    <div>
      <div className="mb-5">
        <h3 className="font-semibold">Outils connectés</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Vos comptes connectés sont disponibles pour cet agent. Gérez-les dans Connexions.
        </p>
      </div>

      {!isLoading && connectedTools.length > 0 && agentConfig && (
        <div className="mb-5 rounded-xl border p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Limiter les outils de cet agent</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Désactivé : il peut utiliser tous les outils connectés. Activé : seulement ceux cochés ci-dessous (pensez à enregistrer).
              </p>
            </div>
            <Switch
              checked={allowlist !== null}
              onCheckedChange={(on) => setAllowlist(on ? connectedTools.map((t) => t.slug) : null)}
              aria-label="Limiter les outils"
            />
          </div>
          {allowlist !== null && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {connectedTools.map((tool) => (
                <button
                  key={tool.slug}
                  type="button"
                  aria-pressed={isAllowed(tool.slug)}
                  onClick={() => toggleAllowed(tool.slug)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                    isAllowed(tool.slug) ? "border-foreground/40 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {tool.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center rounded-xl border p-8 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : connectedTools.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
          Aucun outil connecté pour le moment. Ajoutez-en depuis la page Connexions.
        </div>
      ) : (
        <div className="space-y-2.5">
          {connectedTools.map((tool) => (
            <div key={tool.slug} className="space-y-2">
              <ToolSuggestionCard
                agentId={agentId ?? ""}
                tool={tool}
                onConnectionChange={updateConnection}
              />
              <ActionPermissions toolSlug={tool.slug} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

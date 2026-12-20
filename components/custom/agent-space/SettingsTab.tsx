import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useContext } from "react"
import { AgentConfigContext } from "@/context/AgentConfigContext"

const MAX_DESCRIPTION = 4000

export function SettingsTab() {
  const { agentConfig, setAgentConfig } = useContext(AgentConfigContext)
  const length = (agentConfig?.description ?? "").length

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="agent-instructions" className="text-base">Instructions</Label>
        <span className="text-xs tabular-nums text-muted-foreground">
          {length.toLocaleString("fr-FR")} / {MAX_DESCRIPTION.toLocaleString("fr-FR")}
        </span>
      </div>
      <Textarea
        id="agent-instructions"
        className="min-h-44 resize-y rounded-xl bg-background px-4 py-3 leading-6"
        maxLength={MAX_DESCRIPTION}
        value={agentConfig?.description ?? ""}
        placeholder="Décrivez ce que cet agent doit faire..."
        onChange={(event) => setAgentConfig((prev: any) => ({ ...prev, description: event.target.value }))}
      />
      <p className="text-xs leading-5 text-muted-foreground">
        Son rôle, son ton et ses préférences de réponse. N&apos;oubliez pas d&apos;enregistrer.
      </p>
    </div>
  )
}

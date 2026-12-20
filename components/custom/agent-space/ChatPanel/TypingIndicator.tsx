import { AgentOrb } from "@/components/custom/AgentOrb"
import { agentColor } from "@/lib/avatar"

export type TypingAgent = { agentId?: string; name?: string; agentImage?: string | null }

/** Avatar rond de l'agent : son orbe, teintée de sa couleur. */
export function AgentAvatar({ agent }: { agent?: TypingAgent | null }) {
  return <AgentOrb agent={{ agentId: agent?.agentId, name: agent?.name, agentImage: agent?.agentImage }} size={28} />
}

/**
 * L'agent est en train d'écrire : son avatar et trois petits points qui rebondissent.
 * Les points prennent la couleur de l'agent, ce qui permet de reconnaître qui répond dans un channel.
 */
export function TypingIndicator({ agent }: { agent?: TypingAgent | null }) {
  const color = agentColor({ agentId: agent?.agentId, agentImage: agent?.agentImage })

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={agent?.name ? `${agent.name} is typing` : "The agent is typing"}
      className="flex items-center gap-2.5 animate-in fade-in-0 duration-300"
    >
      <style>{`
        @keyframes typing-dot { 0%, 60%, 100% { transform: translateY(0); opacity: .45 } 30% { transform: translateY(-4px); opacity: 1 } }
        @media (prefers-reduced-motion: reduce) { .typing-dot { animation: none !important; opacity: .8 } }
      `}</style>

      <AgentAvatar agent={agent} />

      <span className="flex items-center gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="typing-dot block size-1.5 rounded-full"
            style={{ backgroundColor: color, animation: `typing-dot 1.2s ease-in-out ${i * 0.16}s infinite` }}
          />
        ))}
      </span>
    </div>
  )
}

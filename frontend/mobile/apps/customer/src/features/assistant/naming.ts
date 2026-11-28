// Ported from frontend/apps/customer/features/assistant/launcher-bridge.ts (assistantName, assistantTabLabel)

/** Who answers, as the server reports it on the conversation. `null` until one has been read. */
export type AssistantMode = "ai" | "guided" | null;

/** "AI" is said only when the AI is answering; until the server has said so, it is not. */
export function assistantName(mode: AssistantMode): string {
  return mode === "ai" ? "V Solve Hub AI" : "V Solve Hub Assistant";
}

export function assistantTabLabel(mode: AssistantMode): string {
  return mode === "ai" ? "Ask AI" : "Chat";
}

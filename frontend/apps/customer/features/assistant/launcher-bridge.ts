"use client";

import { useSyncExternalStore } from "react";

export const ASSISTANT_HIDDEN_PREFIXES = [
  "/cart",
  "/checkout",
  "/login",
  "/signup",
  "/book/",
  "/bookings/",
] as const;

/**
 * Where the chat's launcher may show. There is no build-time switch: the chat is always on, and
 * the server's one setting (`AI_ASSISTANT_ENABLED`) only decides who answers it.
 */
export function isAssistantRouteAvailable(pathname: string): boolean {
  return !ASSISTANT_HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** Who answers, as the server reports it on the conversation. `null` until one has been read. */
export type AssistantMode = "ai" | "guided" | null;

/** "AI" is said only when the AI is answering; until the server has said so, it is not. */
export function assistantName(mode: AssistantMode): string {
  return mode === "ai" ? "V Solve Hub AI" : "V Solve Hub Assistant";
}

export function assistantTabLabel(mode: AssistantMode): string {
  return mode === "ai" ? "Ask AI" : "Chat";
}

export interface AssistantLauncherSnapshot {
  open: boolean;
  unreadCount: number;
  mode: AssistantMode;
}

let snapshot: AssistantLauncherSnapshot = { open: false, unreadCount: 0, mode: null };
const stateListeners = new Set<() => void>();
const openListeners = new Set<() => void>();

function emitState() {
  for (const listener of stateListeners) listener();
}

function subscribeState(listener: () => void) {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function getSnapshot(): AssistantLauncherSnapshot {
  return snapshot;
}

/** Reactive launcher open/unread state so mobile BottomNav stays in sync with AssistantWidget. */
export function useAssistantLauncherState(): AssistantLauncherSnapshot {
  return useSyncExternalStore(subscribeState, getSnapshot, getSnapshot);
}

export function updateAssistantLauncherState(next: AssistantLauncherSnapshot): void {
  if (
    snapshot.open === next.open &&
    snapshot.unreadCount === next.unreadCount &&
    snapshot.mode === next.mode
  ) {
    return;
  }
  snapshot = next;
  emitState();
}

export function requestOpenAssistant(): void {
  for (const listener of openListeners) listener();
}

export function subscribeOpenAssistant(listener: () => void): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

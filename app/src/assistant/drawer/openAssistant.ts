// Lets any page (the home showcase) open the assistant drawer without importing it. The launcher, which
// exists only in a build with VITE_ASSISTANT_ENABLED=true, listens for this event. With the flag off nothing
// listens, so callers should check assistantEnabled() (./flag) before showing an "Ask" button.
export const OPEN_ASSISTANT_EVENT = 'otp:open-assistant'

export interface OpenAssistantDetail {
  /** Optional question to place in the input (not sent automatically). */
  question?: string
}

export function openAssistant(question?: string): void {
  window.dispatchEvent(new CustomEvent<OpenAssistantDetail>(OPEN_ASSISTANT_EVENT, { detail: { question } }))
}

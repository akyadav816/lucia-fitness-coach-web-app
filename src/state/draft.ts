/**
 * Small hand-overs between screens:
 * - the onboarding call leaves the profile draft Lucia heard here, and the
 *   onboarding screens pick it up when they come back into focus;
 * - after a call the chat is marked stale, so it reloads and shows the call summary.
 */
let draft: Record<string, unknown> | null = null;
let chatStale = false;

export const putDraft = (d: Record<string, unknown> | null) => {
  draft = d;
};

export const takeDraft = () => {
  const d = draft;
  draft = null;
  return d;
};

export const markChatStale = () => {
  chatStale = true;
};

export const takeChatStale = () => {
  const s = chatStale;
  chatStale = false;
  return s;
};

import type { AssistantChatMessage } from "@/lib/assistant/store";
import type { ConfirmationProposal } from "@/lib/assistant/types";

/** The changes an answer asks a yes for, and how each stands. Apart from Slip.tsx, so the frame can ask without loading what carries them out. */
export const slipsOf = (m: AssistantChatMessage): ConfirmationProposal[] => (m.who !== "kairos" ? [] : m.confirmations?.length ? m.confirmations : m.confirmation ? [m.confirmation] : []);
export const stateOf = (m: AssistantChatMessage, id: string) => m.confirmationStatuses?.[id] ?? m.confirmationStatus ?? "pending";

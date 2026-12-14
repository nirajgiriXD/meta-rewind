// Shapes shared by the chat simulator's server code and the web app.

/** How one person texts, measured from their real messages (no AI involved). */
export interface PersonStyle {
  name: string;
  messages: number; // their text messages in this chat
  share: number; // 0-1, their part of all text messages
  avgWords: number;
  shortShare: number; // 0-1, messages of 3 words or fewer
  burst: number; // messages they usually send in a row
  emojiShare: number; // 0-1, messages with at least one emoji
  topEmojis: string[];
  laughs: string[]; // how they laugh: "haha", "😂", "lol"…
  words: string[]; // words they use more than the others in the chat
  phrases: string[]; // two-word phrases they repeat
  lowercaseShare: number; // 0-1, messages with no capital letters
  questionShare: number; // 0-1, messages with a question mark
  scripts: { latin: number; devanagari: number; other: number }; // 0-1 each
  samples: string[]; // real messages, spread over time, newer ones favored
}

/** What the simulator knows about one chat. */
export interface ChatProfile {
  threadId: string;
  title: string;
  owner: string; // you
  isGroup: boolean;
  textMessages: number;
  people: PersonStyle[]; // everyone except you, most active first
  you: PersonStyle | null;
  /** Notes the local AI wrote after reading the chat, per person. Empty until "understand" has run. */
  notes: Record<string, string>;
  /** True when the notes were written for this exact chat (same messages). */
  notesFresh: boolean;
}

/** One message in a simulated conversation. Never stored in the export. */
export interface SimMessage {
  sender: string;
  text: string;
  time: number;
}

export interface SimStatus {
  ok: boolean;
  provider: string; // "LM Studio", "Ollama", "Echo (no AI)"…
  baseUrl?: string;
  model?: string;
  error?: string;
}

/** A real message an answer about the chat was based on: excerpt [n] points at it. */
export interface AskSource {
  n: number;
  index: number; // where it is in the chat, to jump to it
  sender: string;
  time: number;
  text: string;
}

/** A question asked earlier in the same panel, sent along so a follow-up makes sense. */
export interface AskTurn {
  question: string;
  answer: string;
}

/** Events the reply, understand and ask routes stream to the browser. */
export type SimEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'progress'; person: string; done: number; total: number }
  | { type: 'sources'; sources: AskSource[] }
  | { type: 'done'; messages?: SimMessage[]; notes?: Record<string, string>; answer?: string }
  | { type: 'error'; error: string };

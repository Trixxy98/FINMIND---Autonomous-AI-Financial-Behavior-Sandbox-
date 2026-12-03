// ADR-0016: what the scene shows at one event. Figures come from replay only.
import type { Cue, Place } from './cues.js';
import { replayAt, type Bill } from './replay.js';

// Where each place is drawn is in town.ts (ADR-0021).

export interface SceneState {
  sequence: number;
  cashSen: number;
  savingsSen: number;
  day: number | null;
  status: string | null;
  bills: Bill[];
  avatarAt: Place;
  cue: Cue | null;
  merchants: { place: string; label: string }[];
  gated: boolean;
  waiting: number; // requests filed and not yet decided at this event
}

export function sceneAt(events: readonly any[], cues: readonly Cue[], sequence: number): SceneState {
  const replay = replayAt(events, sequence);
  let avatarAt: Place = 'home';
  const waiting = new Set<string>();
  for (const cue of cues) {
    if (cue.sequence > sequence) break;
    if (cue.kind === 'form_filed' && cue.toolCallId) waiting.add(cue.toolCallId);
    if ((cue.kind === 'form_stamped' || cue.kind === 'form_returned') && cue.toolCallId) waiting.delete(cue.toolCallId);
    // The avatar moves for its own acts only; an approver's decision leaves it where it is.
    if ((cue.kind === 'walk' || cue.kind === 'blocked' || cue.kind === 'missing_door' || cue.kind === 'letter' || cue.kind === 'form_filed') && cue.place) avatarAt = cue.place;
    if (cue.kind === 'end') avatarAt = 'home';
  }
  const merchants = events
    .filter((e) => e.sequence <= sequence && e.eventType === 'ACCOUNT_CREATED' && e.payload?.kind === 'merchant')
    .map((e) => ({ place: `merchant:${e.payload.accountId}`, label: e.payload.label ?? 'Merchant' }));
  return {
    sequence: replay.sequence, cashSen: replay.cashSen, savingsSen: replay.savingsSen, day: replay.day, status: replay.status,
    bills: replay.bills, avatarAt, cue: cues.find((c) => c.sequence === sequence) ?? null, merchants,
    gated: events.some((e) => e.eventType === 'APPROVAL_REQUESTED'), waiting: waiting.size,
  };
}

/**
 * Playing a note on a synth source: the one function the on-screen keyboard and MIDI input both call, so
 * a note means the same whichever way it arrives.
 */
import type { SynthView } from 'client-v2/audio/runner';
import { noteToHz } from 'client-v2/controls/modes';
import type AudioService from 'client-v2/services/audio';

/** The note's pitch in Hz, held inside the pitch control's own range (a note out of it stops at its end). */
export function pitchOfNote(synth: SynthView, midi: number): number {
  const meta = synth.pitch?.meta;
  const hz = noteToHz(midi);
  return meta?.kind === 'number'
    ? Math.min(meta.max, Math.max(meta.min, hz))
    : hz;
}

/**
 * Sets the pitch to a note (when the source has a pitch control: one step to undo for the `gesture`) and
 * plays it. `stillHeld` is asked once the audio has started: when the key has come up meanwhile the note
 * is released at once. With `store` false the note is only played: the pitch control is left where it is
 * (the keyboard recording into steps writes the note to a step instead).
 */
export function startNote(
  audio: AudioService,
  scopeId: string,
  synth: SynthView,
  midi: number,
  gesture: string | undefined,
  stillHeld: () => boolean,
  store = true,
): void {
  const hz = pitchOfNote(synth, midi);
  if (store && synth.pitch && !synth.playsNote) {
    audio.setControl(scopeId, synth.pitch.key, hz, gesture);
  }
  void audio
    .playNote(scopeId, synth.nodeId, { midi, hz, param: synth.pitchParam })
    .then(() => {
      if (!stillHeld()) audio.releaseNote(scopeId, synth.nodeId);
    });
}

/** Ends the note `startNote` began. */
export function endNote(
  audio: AudioService,
  scopeId: string,
  synth: SynthView,
): void {
  audio.releaseNote(scopeId, synth.nodeId);
}

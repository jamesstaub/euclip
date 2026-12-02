/**
 * The track presets of the "Routing" and "Multi-sequencer" groups (see presets.ts): several samplers in
 * one track, meeting in a bus of the track's own. They use the built-in sounds only and no project bus.
 *
 * A bus made in a track's script (`__.bus('drums')`) belongs to that track: no other track can reach
 * it. It must be made before a chain is sent to it by name. Its output goes to `main` (past the
 * channel strip) unless the script says `.to('channel')`, so each preset ends its buses there, and the
 * strip's level, pan, mute and solo then apply to everything the track makes, parallel effects
 * included.
 *
 * The scripts stay in the shapes the Chain pane reads: `__.bus('name').insert({...}).to('channel');`,
 * `__().node({...}).to('bus');` and `__('#id').chain().node({...}).to('channel');` for a branch. (A
 * parallel effect written `__.bus('drums').send().reverb()...` is the same sound, but the pane cannot
 * read `send()`: it shows the whole script as read-only. A branch off the bus's last insert is read.)
 */
import { scriptTrack, withSetup } from 'client-v2/project/preset-build';
import type { TrackDocument } from 'client-v2/project/schema';

// --- Drum bus -------------------------------------------------------------------------------------

export const DRUM_BUS_SCRIPT = `// Chain: three drums meet in a bus of this track. A bus made here is this track's own
__.bus('drums')
  .compressor({ id: 'glue', threshold: -22, ratio: 4 })
  .to('channel');
__().sampler({ id: 'kick' }).to('drums');
__().sampler({ id: 'snare' }).to('drums');
__().sampler({ id: 'hat' }).to('drums');

// A reverb in parallel: a branch takes a copy of the bus after its compressor, and ends at the channel too
__('#glue').chain().reverb({ id: 'room', seconds: 1.2, mix: 1 }).gain({ id: 'wet', gain: 0.25 }).to('channel');

// Sequences: a pattern for each drum
__.transport.sequence('kicks', { steps: 16, step: '1/16' }, (ev) => { if (ev.value) __('#kick').trigger(); });
__.transport.sequence('snares', { steps: 16, step: '1/16' }, (ev) => { if (ev.value) __('#snare').trigger(); });
__.transport.sequence('hats', { steps: 16, step: '1/16' }, (ev) => { if (ev.value) __('#hat').trigger(); });

// Controls: the bus has a level of its own, and the compressor works on all three drums at once
stepGrid('kicks');
stepGrid('snares');
stepGrid('hats');
waveform('#kick');
waveform('#snare');
waveform('#hat');
slider(__.bus('drums'), 'gain', { label: 'drums level' });
slider('#glue', 'threshold');
slider('#glue', 'ratio');
knob('#wet', 'gain', { label: 'reverb' });
`;

export const DRUM_BUS_PATTERNS = {
  kicks: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  snares: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
  hats: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
} as const;

export function drumBusTrack(name: string): TrackDocument {
  return withSetup(scriptTrack(name, DRUM_BUS_SCRIPT), {
    patterns: DRUM_BUS_PATTERNS,
    sounds: { '#kick': 'kick', '#snare': 'snare', '#hat': 'hat' },
  });
}

// --- Kit through one chain ------------------------------------------------------------------------

export const KIT_CHAIN_SCRIPT = `// Chain: four samplers, one chain. The bus 'kit' has the effects as its inserts, in order
__.bus('kit')
  .lowpass({ id: 'filter', frequency: 5000, q: 1 })
  .overdrive({ id: 'dirt', drive: 0.3 })
  .delay({ id: 'echo', time: '1/8d', feedback: 0.3, mix: 0.2 })
  .to('channel');
__().sampler({ id: 'kick' }).to('kit');
__().sampler({ id: 'snare' }).to('kit');
__().sampler({ id: 'hat' }).to('kit');
__().sampler({ id: 'clap' }).to('kit');

// Sequences: four, each with its own length (16, 12, 5, 7 steps; the clap's steps are longer), so they
// line up only now and then
__.transport.sequence('kicks', { steps: 16, step: '1/16' }, (ev) => { if (ev.value) __('#kick').trigger(); });
__.transport.sequence('snares', { steps: 12, step: '1/16' }, (ev) => { if (ev.value) __('#snare').trigger(); });
__.transport.sequence('hats', { steps: 5, step: '1/16' }, (ev) => { if (ev.value) __('#hat').trigger(); });
__.transport.sequence('claps', { steps: 7, step: '1/8' }, (ev) => { if (ev.value) __('#clap').trigger(); });

// Controls: whatever these four make goes through the same filter, drive and echo
stepGrid('kicks');
stepGrid('snares');
stepGrid('hats');
stepGrid('claps');
waveform('#kick');
waveform('#snare');
waveform('#hat');
waveform('#clap');
slider('#filter', 'frequency', { label: 'cutoff' });
slider('#dirt', 'drive');
slider('#echo', 'mix', { label: 'echo mix' });
slider('#echo', 'feedback');
`;

export const KIT_CHAIN_PATTERNS = {
  kicks: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  snares: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
  hats: [1, 1, 0, 1, 1],
  claps: [0, 0, 1, 0, 0, 1, 0],
} as const;

export function kitChainTrack(name: string): TrackDocument {
  return withSetup(scriptTrack(name, KIT_CHAIN_SCRIPT), {
    patterns: KIT_CHAIN_PATTERNS,
    sounds: {
      '#kick': 'kick',
      '#snare': 'snare',
      '#hat': 'hat',
      '#clap': 'clap',
    },
  });
}

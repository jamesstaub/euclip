import { mapping } from 'client-v2/controls/modes';

/** The channel strip's level fader: decibels, from silence to a little above unity. */
export const LEVEL = mapping('decibels', { min: 0, max: 1.5 });
/** The channel strip's pan: left to right. */
export const PAN = mapping('linear', { min: -1, max: 1 });

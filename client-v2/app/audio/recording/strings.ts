/** Every word the recording feature shows or says, in one place. */

export const RECORD_LABEL = 'Record';
export const RECORD_TIME_LABEL = 'Recording time';
export const NEW_RECORDING_LABEL = 'New recording';

/** The shelf group the takes go to. */
export const RECORDINGS_GROUP = 'Recordings';

/** Why Record is not available. */
export const NO_WORKLET =
  'Recording needs AudioWorklet, which this browser does not have.';
export const TAP_FAILED =
  'Recording could not be set up in this browser, so it is not available.';

export const ROW_RENAME = 'Rename…';
export const ROW_DOWNLOAD = 'Download .wav';
export const ROW_DELETE = 'Delete…';
export const ROW_DISCARD = 'Discard';
export const ROW_SAVE_AGAIN = 'Save again';
export const ROW_NOT_SAVED = 'not saved';
export const DELETE_CONFIRM = 'Delete it';
export const DELETE_CANCEL = 'Cancel';
export const RENAME_LABEL = 'Name of the recording';

export const deleteQuestion = (name: string, used: boolean): string =>
  used
    ? `‘${name}’ is used by this project. Deleting it cannot be undone: the samplers that play it will have no sound.`
    : `Delete ‘${name}’? This cannot be undone.`;

export const storageLine = (
  mine: string,
  usage?: string,
  quota?: string,
): string =>
  usage !== undefined && quota !== undefined
    ? `My sounds use ${mine} · this browser holds ${usage} of ${quota}`
    : `My sounds use ${mine}`;

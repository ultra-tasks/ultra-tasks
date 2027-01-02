// Mirrors --ani-*-timing in src/styles/_css-variables.scss.
export const ANI_STANDARD_TIMING_ = 'cubic-bezier(.25, .8, .25, 1)';
export const ANI_ENTER_TIMING_ = 'cubic-bezier(.16, 1, .3, 1)';
export const ANI_LEAVE_TIMING_ = 'cubic-bezier(.4, 0, .9, .5)';

export const TRANSITION_DURATION_S = '130ms';
// If this grows past ~400ms, revisit ACTION_ROW_REVEAL_PIN_MS in
// main-header.component.ts: the header's reveal pin must outlive the right
// panel's width animation (ANI_ENTER_TIMING), which is built from this.
export const TRANSITION_DURATION_M = '190ms';
export const TRANSITION_DURATION_L = '320ms';

export const TRANSITION_DURATION_ENTER = TRANSITION_DURATION_M;
// What the user sends away goes faster than what they asked for arrives.
export const TRANSITION_DURATION_LEAVE = TRANSITION_DURATION_S;

export const ANI_STANDARD_TIMING = `${TRANSITION_DURATION_M} ${ANI_STANDARD_TIMING_}`;
export const ANI_LONG_TIMING = `${TRANSITION_DURATION_L} ${ANI_STANDARD_TIMING_}`;
export const ANI_ENTER_TIMING = `${TRANSITION_DURATION_ENTER} ${ANI_ENTER_TIMING_}`;
export const ANI_LEAVE_TIMING = `${TRANSITION_DURATION_LEAVE} ${ANI_LEAVE_TIMING_}`;

/**
 * A surface that crosses a large part of the screen (drawer, bottom sheet). Longer
 * than content, on the same curve: most of the way is covered in the first 100ms and
 * the rest is a soft stop. The sheet's CSS is in _overwrite-material.scss.
 */
export const ANI_SURFACE_TIMING = `${TRANSITION_DURATION_L} ${ANI_ENTER_TIMING_}`;

/** How far content travels when it settles into place. */
export const ANI_SETTLE_DISTANCE = '8px';

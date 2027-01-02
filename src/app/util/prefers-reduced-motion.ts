import { Signal, signal } from '@angular/core';
import { BodyClass } from '../app.constants';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const createPrefersReducedMotion = (): Signal<boolean> => {
  const mediaQueryList =
    typeof window !== 'undefined' ? window.matchMedia?.(REDUCED_MOTION_QUERY) : undefined;
  const prefersReducedMotion = signal(!!mediaQueryList?.matches);
  mediaQueryList?.addEventListener?.('change', (ev) =>
    prefersReducedMotion.set(ev.matches),
  );
  return prefersReducedMotion.asReadonly();
};

/** The OS "reduce motion" setting, kept current while the app runs. */
export const PREFERS_REDUCED_MOTION: Signal<boolean> = createPrefersReducedMotion();

/**
 * Whether app animations are off: the in-app "Disable all animations" setting
 * or the OS "reduce motion" setting. Every switch for Angular, Material and CSS
 * animations reads this, so the two settings behave the same. Reactive when
 * read in a signal context.
 */
export const isAnimationDisabled = (
  misc: { isDisableAnimations?: boolean } | null | undefined,
  prefersReducedMotion: Signal<boolean> = PREFERS_REDUCED_MOTION,
): boolean => !!misc?.isDisableAnimations || prefersReducedMotion();

/**
 * The same answer for code without injection (gesture handlers, scrolling), read
 * at the moment of the motion. The body class carries both settings.
 */
export const isMotionOff = (): boolean =>
  document.body.classList.contains(BodyClass.isDisableAnimations) ||
  !!globalThis.matchMedia?.(REDUCED_MOTION_QUERY)?.matches;

/** `behavior` for `scrollTo()` and `scrollIntoView()`: glides only when motion is on. */
export const getScrollBehavior = (): ScrollBehavior =>
  isMotionOff() ? 'auto' : 'smooth';

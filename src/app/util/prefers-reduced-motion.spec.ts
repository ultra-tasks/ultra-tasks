import { signal } from '@angular/core';
import { BodyClass } from '../app.constants';
import {
  getScrollBehavior,
  isAnimationDisabled,
  isMotionOff,
} from './prefers-reduced-motion';

describe('isAnimationDisabled', () => {
  it('should be false when neither the setting nor the OS asks for it', () => {
    expect(isAnimationDisabled({ isDisableAnimations: false }, signal(false))).toBe(
      false,
    );
    expect(isAnimationDisabled(undefined, signal(false))).toBe(false);
  });

  it('should follow the in-app "Disable all animations" setting', () => {
    expect(isAnimationDisabled({ isDisableAnimations: true }, signal(false))).toBe(true);
  });

  it('should follow the OS "reduce motion" setting with the in-app setting off', () => {
    expect(isAnimationDisabled({ isDisableAnimations: false }, signal(true))).toBe(true);
    expect(isAnimationDisabled(null, signal(true))).toBe(true);
  });
});

describe('isMotionOff()', () => {
  const setOs = (matches: boolean): void => {
    spyOn(window, 'matchMedia').and.returnValue({ matches } as MediaQueryList);
  };

  afterEach(() => document.body.classList.remove(BodyClass.isDisableAnimations));

  it('follows the in-app setting', () => {
    setOs(false);
    expect(isMotionOff()).toBe(false);
    expect(getScrollBehavior()).toBe('smooth');
    document.body.classList.add(BodyClass.isDisableAnimations);
    expect(isMotionOff()).toBe(true);
    expect(getScrollBehavior()).toBe('auto');
  });

  it('follows the OS setting', () => {
    setOs(true);
    expect(isMotionOff()).toBe(true);
  });
});

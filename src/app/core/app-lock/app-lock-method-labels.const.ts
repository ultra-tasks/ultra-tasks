import type { AppLockMethod } from '../../../../electron/shared-with-frontend/app-lock.model';
import { T } from '../../t.const';

export const APP_LOCK_METHOD_LABELS: Record<AppLockMethod, string> = {
  touchId: T.APP_LOCK.WITH_TOUCH_ID,
  faceId: T.APP_LOCK.WITH_FACE_ID,
  windowsHello: T.APP_LOCK.WITH_WINDOWS_HELLO,
  biometrics: T.APP_LOCK.WITH_BIOMETRICS,
};

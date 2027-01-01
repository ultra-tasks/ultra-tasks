import { inject, Injectable } from '@angular/core';
import { createEffect } from '@ngrx/effects';
import { combineLatest, Observable, of } from 'rxjs';
import { distinctUntilChanged, filter, map, switchMap, tap } from 'rxjs/operators';
import { IS_ANDROID_WEB_VIEW } from '../../../util/is-android-web-view';
import { androidInterface } from '../android-interface';
import { SyncProviderManager } from '../../../op-log/sync-providers/provider-manager.service';
import { SyncProviderId } from '../../../op-log/sync-providers/provider.const';
import {
  SUPER_SYNC_DEFAULT_BASE_URL,
  SuperSyncPrivateCfg,
} from '@sp/sync-providers/super-sync';
import { skipWhileApplyingRemoteOps } from '../../../util/skip-during-sync.operator';
import { DroidLog } from '../../../core/log';
import { CurrentProviderPrivateCfg } from '../../../op-log/core/types/sync.types';
import { isShallowEqual } from '../../../util/is-shallow-equal';
import { GlobalConfigService } from '../../config/global-config.service';
import { CaptureKeyConfig, ReminderConfig } from '../../config/global-config.model';
import { DataInitStateService } from '../../../core/data-init/data-init-state.service';

const isNonNull = <T>(value: T | null): value is T => value !== null;

export type SuperSyncCredentialBridgeCommand =
  | {
      type: 'set';
      baseUrl: string;
      accessToken: string;
      /** E2EE password for decrypting op payloads natively; '' clears it */
      encryptionPassword: string;
    }
  | {
      type: 'clear';
      reason: 'no-token' | 'not-supersync' | 'sync-disabled';
    };

export const getSuperSyncCredentialBridgeCommand = (
  cfg: CurrentProviderPrivateCfg,
): SuperSyncCredentialBridgeCommand => {
  if (cfg.providerId === SyncProviderId.SuperSync && cfg.privateCfg) {
    const privateCfg = cfg.privateCfg as SuperSyncPrivateCfg;
    if (privateCfg.accessToken) {
      return {
        type: 'set',
        baseUrl: privateCfg.baseUrl || SUPER_SYNC_DEFAULT_BASE_URL,
        accessToken: privateCfg.accessToken,
        encryptionPassword: privateCfg.encryptKey || '',
      };
    }
    return { type: 'clear', reason: 'no-token' };
  }
  return { type: 'clear', reason: 'not-supersync' };
};

/**
 * Two commands are equal when replaying the second would be a no-op on the
 * native side — comparing commands (not configs) means credential-irrelevant
 * config changes and repeated clears are suppressed automatically.
 */
export const bridgeCommandEqual = (
  a: SuperSyncCredentialBridgeCommand | null,
  b: SuperSyncCredentialBridgeCommand | null,
): boolean => (a === null || b === null ? a === b : isShallowEqual(a, b));

export type BackgroundReminderSettings = {
  isDisabled: boolean;
  useAlarmStyle: boolean;
};

/**
 * The reminder settings the native SyncReminderWorker needs to schedule alarms
 * like the app would (see capacitor-reminder.service.ts). Defaults match the
 * worker's behavior before settings were mirrored.
 */
export const getBackgroundReminderSettings = (
  cfg: ReminderConfig | undefined,
): BackgroundReminderSettings => ({
  isDisabled: !!cfg?.disableReminders,
  useAlarmStyle: !!cfg?.useAlarmStyleReminders,
});

/**
 * The capture public key native code seals Android shares to, or '' when
 * shares must stay on the device: no SuperSync login, capture off, or a key
 * from a newer client whose format this version cannot know.
 */
export const getCapturePublicKeyForNative = (
  key: CaptureKeyConfig | null | undefined,
  hasSuperSyncCredentials: boolean,
): string =>
  hasSuperSyncCredentials && key?.v === 1 && key.publicKeySpki ? key.publicKeySpki : '';

/**
 * Mirrors SuperSync credentials to native SharedPreferences so the
 * background SyncReminderWorker can authenticate against the server
 * without needing the WebView.
 */
@Injectable()
export class AndroidSyncBridgeEffects {
  private _providerManager = inject(SyncProviderManager);
  private _globalConfigService = inject(GlobalConfigService);
  private _dataInitStateService = inject(DataInitStateService);

  // Created here, in the injection context: the operator injects on creation
  private readonly _skipWhileApplyingRemoteOps =
    skipWhileApplyingRemoteOps<CurrentProviderPrivateCfg | null>();

  /**
   * Turning sync off only makes the provider manager emit a null cfg, which
   * also happens transiently mid-switch, so it is read from the sync config:
   * otherwise the background worker keeps polling with the old login. Gated on
   * the data load so the pre-hydration default (sync off) never clears it.
   */
  private readonly _bridgeCommand$: Observable<SuperSyncCredentialBridgeCommand | null> =
    this._dataInitStateService.isAllDataLoadedInitially$.pipe(
      switchMap(() => this._globalConfigService.sync$),
      map((syncCfg) => !!syncCfg.isEnabled),
      distinctUntilChanged(),
      switchMap((isSyncEnabled) =>
        isSyncEnabled
          ? this._providerManager.currentProviderPrivateCfg$.pipe(
              this._skipWhileApplyingRemoteOps,
              map((cfg) => (cfg ? getSuperSyncCredentialBridgeCommand(cfg) : null)),
            )
          : of<SuperSyncCredentialBridgeCommand>({
              type: 'clear',
              reason: 'sync-disabled',
            }),
      ),
      distinctUntilChanged(bridgeCommandEqual),
    );

  syncSuperSyncCredentialsToNative$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        this._bridgeCommand$.pipe(
          filter(isNonNull),
          tap((command) => {
            if (command.type === 'set') {
              DroidLog.log('AndroidSyncBridgeEffects: Setting SuperSync credentials');
              androidInterface.setSuperSyncCredentials?.(
                command.baseUrl,
                command.accessToken,
              );
              // Optional chaining: old APKs don't have this method yet.
              // The password itself must never be logged.
              androidInterface.setSuperSyncEncryptionPassword?.(
                command.encryptionPassword,
              );
            } else {
              DroidLog.log('AndroidSyncBridgeEffects: Clearing credentials', {
                reason: command.reason,
              });
              androidInterface.clearSuperSyncCredentials?.();
            }
          }),
        ),
      { dispatch: false },
    );

  /**
   * Mirrors the reminder settings so the background worker does not schedule
   * alarms while reminders are disabled and uses alarm style when enabled.
   *
   * SYNC-SAFE without skipWhileApplyingRemoteOps: dispatch:false and an
   * idempotent native call only. A setting changed on another device must
   * reach the worker too, so remote config updates are deliberately mirrored.
   */
  syncReminderSettingsToNative$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        this._globalConfigService.cfg$.pipe(
          map((cfg) => getBackgroundReminderSettings(cfg?.reminder)),
          distinctUntilChanged(
            (a, b) =>
              a.isDisabled === b.isDisabled && a.useAlarmStyle === b.useAlarmStyle,
          ),
          tap(({ isDisabled, useAlarmStyle }) => {
            // Optional chaining: old APKs don't have this method yet.
            androidInterface.setBackgroundReminderSettings?.(isDisabled, useAlarmStyle);
          }),
        ),
      { dispatch: false },
    );

  /**
   * Mirrors the SuperSync capture public key, so a share made while the app is
   * closed uploads sealed to it (ShareUploader.kt). Native only uploads while
   * SuperSync credentials are mirrored too; clearing them clears the key.
   *
   * SYNC-SAFE without skipWhileApplyingRemoteOps, like the reminder settings:
   * dispatch:false and an idempotent native call. Capture switched on or off
   * on another device must reach native, or shares would never upload, or
   * would keep sealing to a dropped key.
   */
  syncCapturePublicKeyToNative$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        combineLatest([
          this._globalConfigService.cfg$,
          this._providerManager.currentProviderPrivateCfg$.pipe(
            map(
              (cfg) => !!cfg && getSuperSyncCredentialBridgeCommand(cfg).type === 'set',
            ),
          ),
        ]).pipe(
          map(([cfg, hasCredentials]) =>
            getCapturePublicKeyForNative(cfg?.sync?.captureKey, hasCredentials),
          ),
          distinctUntilChanged(),
          tap((publicKeySpki) => {
            // Optional chaining: old APKs don't have this method yet.
            androidInterface.setCapturePublicKey?.(publicKeySpki);
          }),
        ),
      { dispatch: false },
    );
}

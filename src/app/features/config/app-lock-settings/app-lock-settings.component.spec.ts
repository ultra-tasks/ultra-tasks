import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import type { AppLockSupport } from '../../../../../electron/shared-with-frontend/app-lock.model';
import { AppLockService } from '../../../core/app-lock/app-lock.service';
import { AppLockSettingsComponent } from './app-lock-settings.component';

describe('AppLockSettingsComponent', () => {
  let fixture: ComponentFixture<AppLockSettingsComponent>;
  let support: WritableSignal<AppLockSupport | null>;
  let isEnabled: WritableSignal<boolean>;
  let enable: jasmine.Spy;
  let disable: jasmine.Spy;

  beforeEach(() => {
    support = signal<AppLockSupport | null>({ method: 'faceId', isReady: true });
    isEnabled = signal(false);
    enable = jasmine.createSpy('enable').and.resolveTo();
    disable = jasmine.createSpy('disable');
    TestBed.configureTestingModule({
      imports: [AppLockSettingsComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: AppLockService,
          useValue: { support, isEnabled, enable, disable, refreshSupport: () => {} },
        },
      ],
    });
    fixture = TestBed.createComponent(AppLockSettingsComponent);
    fixture.detectChanges();
  });
  const toggle = (): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector('[role="switch"]');

  it('shows nothing where the device has no such lock', () => {
    support.set(null);
    fixture.detectChanges();
    expect(toggle()).toBeNull();
  });

  it('cannot be turned on before a fingerprint, face or PIN is set up', () => {
    support.set({ method: 'faceId', isReady: false });
    fixture.detectChanges();
    expect(toggle()!.disabled).toBeTrue();
  });

  it('can always be turned off', () => {
    support.set({ method: 'faceId', isReady: false });
    isEnabled.set(true);
    fixture.detectChanges();
    expect(toggle()!.disabled).toBeFalse();
    toggle()!.click();
    expect(disable).toHaveBeenCalled();
  });

  it('goes back to off when the person was not confirmed', async () => {
    toggle()!.click();
    expect(enable).toHaveBeenCalled();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
  });
});

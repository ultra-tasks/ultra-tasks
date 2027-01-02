import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { IS_TAURI_ACCOUNT_SYNC_TOKEN } from '../../../app.constants';
import { SnackService } from '../../../core/snack/snack.service';
import { AccountDataSummaryService } from '../account-data-summary.service';
import { TauriProfileSwitchComponent } from './tauri-profile-switch.component';
import { TauriProfileSwitchService } from './tauri-profile-switch.service';

describe('TauriProfileSwitchComponent', () => {
  let profiles: jasmine.SpyObj<TauriProfileSwitchService>;
  let snack: jasmine.SpyObj<SnackService>;
  let fixture: ComponentFixture<TauriProfileSwitchComponent>;

  const create = async (isAccount: boolean, hasUserData: boolean): Promise<void> => {
    profiles = jasmine.createSpyObj('TauriProfileSwitchService', [
      'openAccountProfile',
      'openLocalProfile',
    ]);
    profiles.openAccountProfile.and.resolveTo();
    profiles.openLocalProfile.and.resolveTo();
    snack = jasmine.createSpyObj('SnackService', ['open']);
    TestBed.configureTestingModule({
      imports: [TauriProfileSwitchComponent, TranslateModule.forRoot()],
      providers: [
        { provide: TauriProfileSwitchService, useValue: profiles },
        { provide: SnackService, useValue: snack },
        { provide: IS_TAURI_ACCOUNT_SYNC_TOKEN, useValue: isAccount },
        {
          provide: AccountDataSummaryService,
          useValue: { local: async () => ({ hasUserData }) },
        },
      ],
    });
    fixture = TestBed.createComponent(TauriProfileSwitchComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const element = <E extends HTMLElement>(selector: string): E | null =>
    (fixture.nativeElement as HTMLElement).querySelector<E>(selector);

  it('offers to bring tasks along only when there are any', async () => {
    await create(false, false);
    expect(element('mat-checkbox')).toBeNull();
    element<HTMLButtonElement>('button[mat-flat-button]')!.click();
    expect(profiles.openAccountProfile).toHaveBeenCalledOnceWith(false);
  });

  it('brings the tasks along unless the person unticks it', async () => {
    await create(false, true);
    await fixture.componentInstance.openAccount();
    expect(profiles.openAccountProfile).toHaveBeenCalledWith(true);

    element<HTMLInputElement>('mat-checkbox input')!.click();
    await fixture.componentInstance.openAccount();
    expect(profiles.openAccountProfile).toHaveBeenCalledWith(false);
  });

  it('offers the other ways to sync until one of them is set up', async () => {
    await create(false, false);
    const requested = jasmine.createSpy('setupRequested');
    fixture.componentInstance.setupRequested.subscribe(requested);
    element<HTMLButtonElement>('[aria-labelledby="tauri-profile-other"]')!.click();
    expect(requested).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('hasProvider', true);
    fixture.detectChanges();
    expect(element('[aria-labelledby="tauri-profile-other"]')).toBeNull();
    expect(element('.callout')).toBeNull();
  });

  it('leads back to the local profile from the account one', async () => {
    await create(true, true);
    element<HTMLButtonElement>('button')!.click();
    expect(profiles.openLocalProfile).toHaveBeenCalledTimes(1);
  });

  it('can be tried again when the app could not switch', async () => {
    await create(false, false);
    profiles.openAccountProfile.and.rejectWith(new Error());
    await fixture.componentInstance.openAccount();
    expect(snack.open).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.isSwitching()).toBe(false);
  });
});

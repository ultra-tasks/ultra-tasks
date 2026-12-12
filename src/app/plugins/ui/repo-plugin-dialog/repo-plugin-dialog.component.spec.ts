import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import { PluginManifest } from '../../plugin-api.model';
import {
  RepoPluginError,
  RepoPluginPreview,
  RepoPluginService,
} from '../../repo-plugin.service';
import {
  RepoPluginDialogComponent,
  RepoPluginDialogData,
} from './repo-plugin-dialog.component';
import { T } from '../../../t.const';

const current: PluginManifest = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  version: '0.2.0',
  manifestVersion: 1,
  minSupVersion: '1.0.0',
  permissions: ['getTasks', 'http'],
  allowedHosts: ['previous.example.com'],
  hooks: [],
};
const candidate: RepoPluginPreview = {
  manifest: {
    ...current,
    version: '0.3.0',
    permissions: ['getTasks', 'http', 'createTask'],
    allowedHosts: ['previous.example.com', 'reports.example.com'],
  },
  release: {
    repositoryId: 1,
    ownerId: 2,
    owner: 'studio-tools',
    repository: 'focus-snapshot',
    repositoryUrl: 'https://github.com/studio-tools/focus-snapshot',
    releaseId: 3,
    assetId: 4,
    tag: 'v0.3.0',
    notes: 'Adds optional export.',
    sha256: 'a'.repeat(64),
    size: 500,
  },
};

describe('RepoPluginDialogComponent', () => {
  let fixture: ComponentFixture<RepoPluginDialogComponent>;
  let close: jasmine.Spy;
  let service: jasmine.SpyObj<RepoPluginService>;

  const create = (data: RepoPluginDialogData): RepoPluginDialogComponent => {
    close = jasmine.createSpy('close');
    service = jasmine.createSpyObj('RepoPluginService', [
      'preview',
      'install',
      'applyUpdate',
    ]);
    TestBed.configureTestingModule({
      imports: [RepoPluginDialogComponent, TranslateModule.forRoot()],
      providers: [
        { provide: RepoPluginService, useValue: service },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { id: 'repo-dialog', close } },
      ],
    });
    fixture = TestBed.createComponent(RepoPluginDialogComponent);
    return fixture.componentInstance;
  };

  it('previews the selected repository and installs only after explicit approval', async () => {
    const component = create({ kind: 'link', openZipPicker: jasmine.createSpy() });
    service.preview.and.resolveTo(candidate);
    const installed = { manifest: candidate.manifest, loaded: false, isEnabled: false };
    service.install.and.resolveTo(installed);
    component.url.set(candidate.release.repositoryUrl);

    await component.findRelease(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    expect(service.preview).toHaveBeenCalledOnceWith(
      candidate.release.repositoryUrl,
      jasmine.any(AbortSignal),
    );
    expect(service.install).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(T.PLUGINS.REPO.INSTALL_DISABLED);

    await component.approve();

    expect(service.install).toHaveBeenCalledOnceWith(candidate);
    expect(close).toHaveBeenCalledOnceWith(installed);
  });

  it('shows new declared permissions and hosts and keeps the old build on dismiss', () => {
    const component = create({ kind: 'update', current, enabled: true, candidate });
    fixture.detectChanges();

    expect(component.access().other).toEqual(['createTask']);
    expect(component.access().newHosts).toEqual(['reports.example.com']);
    expect(fixture.nativeElement.textContent).toContain('v0.2.0');
    expect(fixture.nativeElement.textContent).toContain('v0.3.0');
    expect(fixture.nativeElement.textContent).toContain(
      T.PLUGINS.REPO.UPDATE_HELP_ENABLED,
    );
    component.cancel();

    expect(service.applyUpdate).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnceWith();
  });

  it('moves focus to the preview heading and restores it to the URL when going back', async () => {
    const component = create({ kind: 'link', openZipPicker: jasmine.createSpy() });
    service.preview.and.resolveTo(candidate);
    fixture.detectChanges();
    component.url.set(candidate.release.repositoryUrl);

    await component.findRelease(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('h2'));

    component.editUrl();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('input'));
  });

  it('uses the existing ZIP picker when the repository is unavailable', async () => {
    const openZipPicker = jasmine.createSpy('openZipPicker');
    const component = create({ kind: 'link', openZipPicker });
    service.preview.and.rejectWith(new RepoPluginError('unavailable'));

    await component.findRelease(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      T.PLUGINS.REPO.ERRORS.UNAVAILABLE,
    );
    component.openZipPicker();
    expect(openZipPicker).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledOnceWith();
    expect(service.install).not.toHaveBeenCalled();
  });
});

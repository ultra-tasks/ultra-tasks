import { MAX_PLUGIN_ZIP_SIZE } from './plugin.const';
import {
  RepoPluginRelease,
  RepoPluginReleaseError,
  RepoPluginReleaseFailure,
  RepoPluginReleaseService,
} from './repo-plugin-release.service';

const REPO_URL = 'https://github.com/studio-tools/focus-snapshot';
const API_REPO_URL = 'https://api.github.com/repos/studio-tools/focus-snapshot';
const ARCHIVE_URL = REPO_URL + '/releases/download/v1.2.3/plugin.zip';
const ARCHIVE_BYTES = new Uint8Array([1, 2, 3, 4]);
const SHA256 = '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a';
const ARCHIVE = {
  id: 46,
  name: 'plugin.zip',
  size: ARCHIVE_BYTES.length,
  state: 'uploaded',
  digest: 'sha256:' + SHA256,
  browser_download_url: ARCHIVE_URL,
};
const RELEASE = {
  id: 45,
  tag_name: 'v1.2.3',
  draft: false,
  prerelease: false,
  body: 'New export format',
  assets: [ARCHIVE],
};
const PUBLIC_REPO = {
  id: 30,
  name: 'focus-snapshot',
  private: false,
  owner: { login: 'studio-tools', id: 25 },
};
const RESOLVED: RepoPluginRelease = {
  repositoryId: 30,
  ownerId: 25,
  owner: 'studio-tools',
  repository: 'focus-snapshot',
  repositoryUrl: REPO_URL,
  releaseId: 45,
  assetId: 46,
  tag: 'v1.2.3',
  notes: 'New export format',
  sha256: SHA256,
  size: ARCHIVE_BYTES.length,
};

const archiveResponse = (body: BodyInit, url = ARCHIVE_URL): Response => {
  const response = new Response(body);
  Object.defineProperty(response, 'url', { value: url });
  return response;
};

describe('RepoPluginReleaseService', () => {
  let service: RepoPluginReleaseService;
  let fetchSpy: jasmine.Spy<typeof fetch>;

  beforeEach(() => {
    service = new RepoPluginReleaseService();
    fetchSpy = spyOn(window, 'fetch');
  });

  const mockRelease = (release: typeof RELEASE): void => {
    fetchSpy.and.returnValues(
      Promise.resolve(Response.json(PUBLIC_REPO)),
      Promise.resolve(Response.json(release)),
    );
  };

  const expectFailure = async (
    result: Promise<unknown>,
    reason: RepoPluginReleaseFailure,
  ): Promise<void> => {
    await expectAsync(result).toBeRejectedWith(new RepoPluginReleaseError(reason));
  };

  it('resolves the latest stable release and returns canonical repository and asset identities', async () => {
    mockRelease(RELEASE);
    expect(await service.resolve('  ' + REPO_URL.toUpperCase() + '/  ')).toEqual(
      RESOLVED,
    );
    expect(fetchSpy.calls.allArgs().map(([url]) => url)).toEqual([
      'https://api.github.com/repos/STUDIO-TOOLS/FOCUS-SNAPSHOT',
      API_REPO_URL + '/releases/latest',
    ]);
    expect(fetchSpy.calls.first().args[1]).toEqual(
      jasmine.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
  });

  it('resolves an explicit release tag instead of latest', async () => {
    mockRelease(RELEASE);
    expect(await service.resolve(REPO_URL + '/releases/tag/v1.2.3')).toEqual(RESOLVED);
    expect(fetchSpy.calls.mostRecent().args[0]).toBe(
      API_REPO_URL + '/releases/tags/v1.2.3',
    );
  });

  it('rejects unsupported sources and URLs before requesting metadata', async () => {
    for (const url of [
      'http://github.com/studio-tools/focus-snapshot',
      'https://github.com.invalid/studio-tools/focus-snapshot',
      'https://github.com@localhost/studio-tools/focus-snapshot',
      'https://name:password@github.com/studio-tools/focus-snapshot',
      REPO_URL + '/tree/main',
      REPO_URL + '/releases/tag/%zz',
      REPO_URL + '?token=local-example',
    ]) {
      await expectFailure(service.resolve(url), 'invalidUrl');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('distinguishes an inaccessible repository from one without a stable release', async () => {
    fetchSpy.and.resolveTo(new Response(null, { status: 404 }));
    await expectFailure(service.resolve(REPO_URL), 'unavailable');
    fetchSpy.and.returnValues(
      Promise.resolve(Response.json(PUBLIC_REPO)),
      Promise.resolve(new Response(null, { status: 404 })),
    );
    await expectFailure(service.resolve(REPO_URL), 'missingRelease');
  });

  it('does not preview a release whose response is a draft, prerelease, or wrong tag', async () => {
    for (const release of [
      { ...RELEASE, draft: true },
      { ...RELEASE, prerelease: true },
      { ...RELEASE, tag_name: 'v2.0.0' },
    ]) {
      mockRelease(release);
      await expectFailure(
        service.resolve(REPO_URL + '/releases/tag/v1.2.3'),
        'missingRelease',
      );
    }
  });

  it('requires a single uploaded plugin.zip within the supported size', async () => {
    mockRelease({ ...RELEASE, assets: [{ ...ARCHIVE, name: 'other.zip' }] });
    await expectFailure(service.resolve(REPO_URL), 'missingArchive');
    mockRelease({ ...RELEASE, assets: [ARCHIVE, ARCHIVE] });
    await expectFailure(service.resolve(REPO_URL), 'missingArchive');
    mockRelease({
      ...RELEASE,
      assets: [{ ...ARCHIVE, size: MAX_PLUGIN_ZIP_SIZE + 1 }],
    });
    await expectFailure(service.resolve(REPO_URL), 'tooLarge');
  });

  it('requires an advertised checksum and the archive URL of the resolved release', async () => {
    mockRelease({ ...RELEASE, assets: [{ ...ARCHIVE, digest: '' }] });
    await expectFailure(service.resolve(REPO_URL), 'verification');
    mockRelease({
      ...RELEASE,
      assets: [
        {
          ...ARCHIVE,
          browser_download_url: ARCHIVE_URL.replace('studio-tools', 'other-owner'),
        },
      ],
    });
    await expectFailure(service.resolve(REPO_URL), 'verification');
  });

  it('verifies and returns the downloaded bytes from the GitHub release CDN', async () => {
    fetchSpy.and.resolveTo(
      archiveResponse(
        ARCHIVE_BYTES,
        'https://release-assets.githubusercontent.com/sample',
      ),
    );
    const file = await service.download(RESOLVED);
    expect(file.name).toBe('plugin.zip');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(ARCHIVE_BYTES);
    expect(fetchSpy).toHaveBeenCalledOnceWith(
      ARCHIVE_URL,
      jasmine.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    );
  });

  it('rejects redirected downloads outside GitHub release origins', async () => {
    fetchSpy.and.resolveTo(
      archiveResponse(ARCHIVE_BYTES, 'https://example.com/plugin.zip'),
    );
    await expectFailure(service.download(RESOLVED), 'verification');
  });

  it('checks the stream size without a Content-Length and rejects changed bytes', async () => {
    fetchSpy.and.resolveTo(archiveResponse(new Uint8Array([0, 0, 0, 0, 0])));
    await expectFailure(service.download(RESOLVED), 'tooLarge');
    fetchSpy.and.resolveTo(archiveResponse(new Uint8Array([0, 0, 0, 0])));
    await expectFailure(service.download(RESOLVED), 'verification');
  });
});

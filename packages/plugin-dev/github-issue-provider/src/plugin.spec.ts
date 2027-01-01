import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IssueProviderPluginDefinition,
  PluginHttp,
} from '@super-productivity/plugin-api';

let definition: IssueProviderPluginDefinition;
const getOAuthToken = vi.fn();
const getSecret = vi.fn();
beforeAll(async () => {
  (globalThis as unknown as { PluginAPI: unknown }).PluginAPI = {
    registerIssueProvider: (value: IssueProviderPluginDefinition) => {
      definition = value;
    },
    translate: (key: string) => key,
    getOAuthToken,
    getSecret,
  };
  await import('./plugin');
});
beforeEach(() => {
  getOAuthToken.mockReset().mockResolvedValue(null);
  getSecret.mockReset().mockResolvedValue(null);
});
const issue = {
  number: 42,
  title: 'Private issue',
  body: 'Notes',
  state: 'open',
  comments: 0,
  html_url: 'https://github.com/team/repo/issues/42',
  updated_at: '2026-11-15T10:00:00Z',
  labels: [{ name: 'bug' }],
};

describe('GitHub connection boundaries', () => {
  it('assigns existing repository labels without creating labels remotely', async () => {
    const get = vi.fn().mockResolvedValue([{ name: 'bug' }]);
    const patch = vi.fn();
    const post = vi.fn();
    await definition.updateIssue!('42', { labels: ['bug'] }, { repo: 'team/repo' }, {
      get,
      patch,
      post,
    } as unknown as PluginHttp);
    expect(patch).toHaveBeenCalledWith(
      'https://api.github.com/repos/team/repo/issues/42',
      { labels: ['bug'] },
    );
    await expect(
      definition.updateIssue!(
        '42',
        { labels: ['new-remote-label'] },
        { repo: 'team/repo' },
        { get, patch, post } as unknown as PluginHttp,
      ),
    ).rejects.toThrow();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  });
  it('uses the connection-specific OAuth grant for private repositories', async () => {
    getOAuthToken.mockResolvedValue('connection-access');
    const headers = await definition.getHeaders({
      repo: 'team/repo',
      __spOAuthTokenKey: 'connection-a',
    });
    expect(getOAuthToken).toHaveBeenCalledWith('connection-a');
    expect(headers.Authorization).toBe('token connection-access');
  });
  it('loads a newly pasted token from the local connection store', async () => {
    getSecret.mockResolvedValue('local-token');
    const headers = await definition.getHeaders({
      repo: 'team/repo',
      token: null,
      __spOAuthTokenKey: 'connection-a',
    });
    expect(getSecret).toHaveBeenCalledWith(
      'connection__connection-a__token__https%3A%2F%2Fapi.github.com',
    );
    expect(headers.Authorization).toBe('token local-token');
  });
  it('does not send the github.com OAuth grant to a custom API host', async () => {
    const headers = await definition.getHeaders({
      repo: 'team/repo',
      token: 'enterprise-token',
      apiBaseUrl: 'https://github.example.test/api/v3',
      __spOAuthTokenKey: 'connection-a',
    });
    expect(getOAuthToken).not.toHaveBeenCalled();
    expect(headers.Authorization).toBe('token enterprise-token');
  });
  it('does not reuse a local public-host credential after changing API origin', async () => {
    getSecret.mockImplementation(async (key: string) =>
      key === 'connection__connection-a__token__https%3A%2F%2Fapi.github.com'
        ? 'github-only-token'
        : null,
    );
    const headers = await definition.getHeaders({
      repo: 'team/repo',
      apiBaseUrl: 'https://github.example.test/api/v3',
      __spOAuthTokenKey: 'connection-a',
    });
    expect(headers.Authorization).toBeUndefined();
    expect(getSecret).toHaveBeenCalledWith(
      'connection__connection-a__token__https%3A%2F%2Fgithub.example.test',
    );
  });
  it('keeps issue requests repository-qualified while retaining released-client numeric ids', async () => {
    const get = vi.fn().mockResolvedValue(issue);
    const first = await definition.getById('42', { repo: 'team/first' }, {
      get,
    } as unknown as PluginHttp);
    await definition.getById('42', { repo: 'team/second' }, {
      get,
    } as unknown as PluginHttp);
    expect(get.mock.calls.map((call) => call[0])).toEqual([
      'https://api.github.com/repos/team/first/issues/42',
      'https://api.github.com/repos/team/second/issues/42',
    ]);
    expect(first.id).toBe('42');
  });
  it('excludes pull requests unless explicitly selected', async () => {
    const get = vi.fn().mockResolvedValue({ items: [] });
    await definition.searchIssues('term', { repo: 'team/repo' }, {
      get,
    } as unknown as PluginHttp);
    expect(new URL(get.mock.calls[0][0]).searchParams.get('q')).toContain('is:issue');
    await definition.searchIssues(
      'term',
      { repo: 'team/repo', includePullRequests: true },
      { get } as unknown as PluginHttp,
    );
    expect(new URL(get.mock.calls[1][0]).searchParams.get('q')).not.toContain('is:issue');
  });
  it('offers explicit label/tag mapping with no writes enabled by default', () => {
    const mapping = definition.fieldMappings?.find(
      (value) => value.taskField === 'tagIds',
    );
    expect(mapping?.issueField).toBe('labels');
    expect(mapping?.defaultDirection).toBe('off');
    expect(mapping?.toIssueValue(['bug'], { issueId: '42' })).toEqual(['bug']);
  });
  it('reports revoked write permission and never creates as a fallback', async () => {
    const patch = vi.fn().mockRejectedValue({ status: 403 });
    const post = vi.fn();
    await expect(
      definition.updateIssue!('42', { title: 'New' }, { repo: 'team/repo' }, {
        patch,
        post,
      } as unknown as PluginHttp),
    ).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
});

import type {
  IssueProviderPluginDefinition,
  PluginHttp,
} from '@super-productivity/plugin-api';

let definition: IssueProviderPluginDefinition;

beforeAll(async () => {
  (globalThis as unknown as { PluginAPI: unknown }).PluginAPI = {
    registerIssueProvider: vi.fn((def: IssueProviderPluginDefinition) => {
      definition = def;
    }),
    translate: (key: string) => key,
  };
  await import('./plugin');
});

interface GithubIssueFixture {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  url: string;
  state: string;
  locked: boolean;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  comments: number;
  user: null;
  assignee: { login: string; avatar_url: string; html_url: string } | null;
  labels: [];
  milestone: null;
}

const makeIssue = (n: number): GithubIssueFixture => ({
  id: n,
  number: n,
  title: `Issue ${n}`,
  body: null,
  html_url: `https://github.com/org/repo/issues/${n}`,
  url: `https://api.github.com/repos/org/repo/issues/${n}`,
  state: 'open',
  locked: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  closed_at: null,
  comments: 0,
  user: null,
  assignee: null,
  labels: [],
  milestone: null,
});

const makeRange = (start: number, count: number): GithubIssueFixture[] =>
  Array.from({ length: count }, (_, i) => makeIssue(start + i));

const makeSearchHttp = (
  pages: GithubIssueFixture[][],
  totalCount?: number,
): { http: PluginHttp; urls: string[] } => {
  const urls: string[] = [];
  const total = totalCount ?? pages.reduce((sum, p) => sum + p.length, 0);
  const http = {
    get: vi.fn(async (url: string) => {
      urls.push(url);
      const match = /[?&]page=(\d+)/.exec(url);
      const pageIdx = match ? Number(match[1]) - 1 : 0;
      return {
        total_count: total,
        items: pages[pageIdx] ?? [],
      };
    }),
  } as unknown as PluginHttp;
  return { http, urls };
};

const cfg = { repo: 'org/repo', token: 'tkn' };

describe('GitHub Plugin - getNewIssuesForBacklog pagination', () => {
  it('fetches a single page when fewer than 100 items are returned', async () => {
    const { http, urls } = makeSearchHttp([makeRange(1, 25)]);

    const result = await definition.getNewIssuesForBacklog!(cfg, http);

    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('per_page=100');
    expect(urls[0]).toContain('page=1');
    expect(result).toHaveLength(25);
    expect(result[0].id).toBe('1');
    expect(result[24].id).toBe('25');
  });

  it('stops after a full page when total_count is reached', async () => {
    const { http, urls } = makeSearchHttp([makeRange(1, 100)], 100);

    const result = await definition.getNewIssuesForBacklog!(cfg, http);

    expect(urls).toHaveLength(1);
    expect(result).toHaveLength(100);
  });

  it('paginates across multiple full pages until total_count is reached', async () => {
    const { http, urls } = makeSearchHttp([makeRange(1, 100), makeRange(101, 100)], 200);

    const result = await definition.getNewIssuesForBacklog!(cfg, http);

    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('page=1');
    expect(urls[1]).toContain('page=2');
    expect(result).toHaveLength(200);
    expect(result[0].title).toBe('#1 Issue 1');
    expect(result[199].title).toBe('#200 Issue 200');
  });

  it('paginates across multiple pages and stops on a short final page', async () => {
    const { http, urls } = makeSearchHttp(
      [makeRange(1, 100), makeRange(101, 100), makeRange(201, 35)],
      235,
    );

    const result = await definition.getNewIssuesForBacklog!(cfg, http);

    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain('page=3');
    expect(result).toHaveLength(235);
    expect(result[234].id).toBe('235');
  });

  it('caps pagination at GitHub search API 1,000-result limit (10 pages)', async () => {
    const pages = Array.from({ length: 12 }, (_, i) => makeRange(i * 100 + 1, 100));
    const { http, urls } = makeSearchHttp(pages, 1500);

    const result = await definition.getNewIssuesForBacklog!(cfg, http);

    expect(urls).toHaveLength(10);
    expect(urls[9]).toContain('page=10');
    expect(result).toHaveLength(1000);
    expect(result[999].id).toBe('1000');
  });
});

describe('GitHub Plugin - searchIssues', () => {
  it('fetches only the first 100 search results', async () => {
    const { http, urls } = makeSearchHttp([makeRange(1, 100), makeRange(101, 40)], 140);

    const result = await definition.searchIssues('bug', cfg, http);

    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('per_page=100');
    expect(urls[0]).toContain('page=1');
    expect(result).toHaveLength(100);
    expect(result[99].title).toBe('#100 Issue 100');
  });
});

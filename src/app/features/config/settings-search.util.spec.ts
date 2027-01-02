import { searchSettings, SettingsSearchTab } from './settings-search.util';

// Translation keys are namespaced paths; the fake strips the namespace so the
// assertions read like the English strings users actually type.
const translate = (key: string): string => key.split('.').pop() as string;

const TABS: SettingsSearchTab[] = (
  [
    {
      labelKey: 'PS.TABS.General',
      sections: [
        {
          title: 'GCF.IDLE.Idle handling',
          key: 'idle',
          help: 'GCF.IDLE.Pauses tracking when you step away',
          items: [
            { key: 'minIdleTime', templateOptions: { label: 'GCF.IDLE.Min idle time' } },
            {
              key: 'isOnlyOpenIdleWhenCurrentTask',
              props: { label: 'GCF.IDLE.Only when tracking' },
            },
          ],
        },
      ],
    },
    {
      labelKey: 'PS.TABS.Sync & Backup',
      sections: [
        {
          title: 'GCF.SYNC.Synchronisation',
          key: 'sync',
          items: [
            {
              key: 'webdav',
              fieldGroup: [
                { key: 'baseUrl', templateOptions: { label: 'GCF.SYNC.Server URL' } },
              ],
            },
          ],
        },
      ],
    },
    ...Array.from({ length: 7 }, (_, index) => ({
      labelKey: 'PS.TABS.Empty ' + index,
      sections: [],
    })),
  ] as Omit<SettingsSearchTab, 'tabIndex'>[]
).map((tab, tabIndex) => ({ ...tab, tabIndex }));

describe('searchSettings', () => {
  it('should return nothing for an empty query', () => {
    expect(searchSettings(TABS, '   ', translate)).toEqual([]);
  });

  it('should match a section title, case-insensitively, and point at its tab', () => {
    expect(searchSettings(TABS, 'IDLE HAND', translate)).toEqual([
      {
        labelKey: 'GCF.IDLE.Idle handling',
        tabLabelKey: 'PS.TABS.General',
        tabIndex: 0,
        scrollSelector: '.section-idle',
        sectionKey: 'idle',
      },
    ]);
  });

  it('should match the section help text', () => {
    expect(searchSettings(TABS, 'step away', translate).length).toBe(1);
  });

  it('should name the section a matching field is in', () => {
    const [hit] = searchSettings(TABS, 'min idle', translate);
    expect(hit.matchedLabelKey).toBe('GCF.IDLE.Idle handling');
  });

  it('should match a label declared via the modern `props` API', () => {
    const [hit] = searchSettings(TABS, 'only when tracking', translate);
    expect(hit.matchedLabelKey).toBe('GCF.IDLE.Idle handling');
  });

  it('should match a label nested inside a fieldGroup', () => {
    const [hit] = searchSettings(TABS, 'server url', translate);
    expect(hit.sectionKey).toBe('sync');
    expect(hit.tabIndex).toBe(1);
  });

  it('should return every section of a tab when the tab name matches', () => {
    const hits = searchSettings(TABS, 'sync & backup', translate);
    const sectionHits = hits.filter((h) => h.sectionKey);
    expect(sectionHits.map((h) => h.sectionKey)).toEqual(['sync']);
    // ...and without a field-level hint, since the tab itself is the match
    expect(sectionHits[0].matchedLabelKey).toBeUndefined();
  });

  it('should find non-formly settings via the hand-written targets', () => {
    const [hit] = searchSettings(TABS, 'title', translate);
    expect(hit.scrollSelector).toBe('.theme-select');
    expect(hit.tabIndex).toBe(6);
  });

  it('should find the Appearance group heading, which is not a config-section', () => {
    const [hit] = searchSettings(TABS, 'appearance', translate);
    expect(hit.scrollSelector).toBe('.appearance-section');
    expect(hit.tabIndex).toBe(6);
  });

  it('should find the Todoist and TickTick importers and expand Import/Export', () => {
    // Pad to the real tab count: the importer targets live on Sync & Backup (index 5).
    const allTabs: SettingsSearchTab[] = [0, 1, 2, 3, 4, 5].map((i) => ({
      tabIndex: i,
      labelKey: `PS.TABS.Tab ${i}`,
      sections: [],
    }));
    for (const query of ['todoist', 'TickTick']) {
      const [hit] = searchSettings(allTabs, query, translate);
      expect(hit.tabIndex).toBe(5);
      expect(hit.sectionKey).toBe('IMEX_YEAH');
      expect(hit.scrollSelector).toBe('.section-IMEX_YEAH');
    }
  });

  it('should find the Glass appearance setting', () => {
    const [hit] = searchSettings(TABS, 'glass', translate);
    expect(hit.scrollSelector).toBe('.st-glass-setting');
    expect(hit.tabIndex).toBe(6);
  });

  it('should land the background image search on the Glass switch', () => {
    const hit = searchSettings(TABS, 'bg_image', translate).find(
      (result) => result.labelKey === 'F.ULTRA_TASKS.BG_IMAGE',
    );
    expect(hit?.scrollSelector).toBe('.st-glass-setting');
  });

  it('should find every Sound option under the dedicated Sound tab', () => {
    for (const query of [
      'volume',
      'done_sound',
      'pitch',
      'break_reminder',
      'track_time',
    ]) {
      const hits = searchSettings(TABS, query, translate);
      expect(hits.length).withContext(query).toBe(1);
      expect(hits[0].scrollSelector).withContext(query).toBe('.sound-section');
      expect(hits[0].tabIndex).withContext(query).toBe(8);
      expect(hits[0].tabLabelKey).withContext(query).toBe('PS.REGROUP.NOTIFICATIONS');
    }
  });

  it('should find a button of a section, and name the part of a split section', () => {
    const [hit] = searchSettings(
      [
        {
          tabIndex: 5,
          labelKey: 'PS.TABS.Data',
          sections: [
            {
              title: 'X.Recovery',
              key: 'misc',
              id: 'part',
              actions: [{ label: 'X.Browse copies', onClick: () => undefined }],
            },
          ],
        },
      ],
      'browse',
      translate,
    );
    expect(hit.labelKey).toBe('X.Browse copies');
    expect(hit.sectionKey).toBe('part');
    expect(hit.scrollSelector).toBe('.section-part');
  });

  it('should return an empty array when nothing matches', () => {
    expect(searchSettings(TABS, 'zzz', translate)).toEqual([]);
  });
});

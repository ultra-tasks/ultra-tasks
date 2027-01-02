// Cycles list -> board -> today -> planner -> list with the 0.5.0 rule, reloading between phases.
(() => {
  const P = [
    ['list', '#ff0000', 'project/INBOX_PROJECT/tasks', 'list'],
    ['board', '#00ff00', 'project/INBOX_PROJECT/tasks', 'board'],
    ['today', '#0000ff', 'tag/TODAY/tasks', 'list'],
    ['planner', '#ffff00', 'planner', 'list'],
    ['old-list', '#ff00ff', 'project/INBOX_PROJECT/tasks', 'list'],
  ];
  const ls = localStorage;
  ['SUP_ONBOARDING_PRESET_DONE', 'SUP_ONBOARDING_HINTS_DONE', 'SUP_IS_SHOW_TOUR'].forEach(
    (k) => ls.setItem(k, 'true'),
  );
  ls.setItem('DARK_MODE', 'dark');
  const seeded = ls.getItem('AP_SEED') === '1';
  const n = Number(ls.getItem('AP_N') || 0) % P.length;
  const [name, color, route, layout] = P[n];
  ls.setItem('SUP_PROJECT_LAYOUT:INBOX_PROJECT', JSON.stringify({ layout }));
  if (seeded) location.hash = '#/' + route;
  const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) =>
    /reduced-transparency/.test(q) ? mm('(min-width: 99999px)') : mm(q);
  const wait = (f, cb) => {
    const t = setInterval(() => {
      if (f()) {
        clearInterval(t);
        cb();
      }
    }, 300);
  };
  const dropReduced = (list, owner) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (r.media && /reduced-transparency/.test(r.media.mediaText)) owner.deleteRule(i);
    }
  };
  wait(
    () =>
      window.__e2eTestHelpers &&
      document.querySelector('.route-wrapper > router-outlet + *'),
    () => {
      if (!seeded) {
        setTimeout(async () => {
          const day = new Date().toLocaleDateString('sv');
          for (let i = 0; i < 30; i++) {
            const id = 'seedtask' + i;
            window.__e2eTestHelpers.store.dispatch({
              type: '[Task Shared] addTask',
              task: {
                id,
                subTaskIds: [],
                timeSpentOnDay: {},
                timeSpent: 0,
                timeEstimate: 0,
                isDone: false,
                title: 'Sample task ' + i,
                tagIds: [],
                created: Date.now(),
                attachments: [],
                projectId: 'INBOX_PROJECT',
                dueDay: day,
              },
              workContextId: 'INBOX_PROJECT',
              workContextType: 'PROJECT',
              isAddToBacklog: false,
              isAddToBottom: true,
              meta: {
                isPersistent: true,
                entityType: 'TASK',
                entityId: id,
                opType: 'CRT',
              },
            });
          }
          await window.__e2eTestHelpers.flushPendingWrites();
          setTimeout(() => {
            ls.setItem('AP_SEED', '1');
            location.reload();
          }, 2500);
        }, 2000);
        return;
      }
      setTimeout(() => {
        for (const s of document.styleSheets) {
          try {
            dropReduced(s.cssRules, s);
          } catch {}
        }
        if (name === 'old-list') {
          const s = document.createElement('style');
          s.textContent =
            'body.ultra-tasks.st-glass .route-wrapper{background:var(--glass-canvas-bg)!important}body.ultra-tasks.st-glass .route-wrapper::before{display:none!important}';
          document.head.append(s);
        }
        const m = document.createElement('div');
        m.style.cssText =
          'position:fixed;left:50%;top:50%;width:24px;height:24px;z-index:99999;background:' +
          color;
        document.body.append(m);
        setTimeout(() => {
          ls.setItem('AP_N', String(n + 1));
          location.reload();
        }, 9000);
      }, 2000);
    },
  );
})();

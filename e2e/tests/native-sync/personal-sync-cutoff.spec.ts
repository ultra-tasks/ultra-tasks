import { expect, test, type Page } from '@playwright/test';
import { expectExactTaskTime, recordTaskTimeDelta } from '../../utils/supersync-helpers';
import {
  addLocalTask,
  closeDevices,
  connectFirstDevice,
  engineCall,
  engineView,
  newDevice,
  signIn,
  taskTitles,
} from './native-account-helpers';

const DAY = '2026-11-18';
const MINUTE = 60_000;

// Inject a real pair of timer actions after a durable queue or frontier read, while
// the native snapshot's op-log lock is held. No task or sync state is mocked.
const recordAtNativeCutoff = async (
  page: Page,
  title: string,
  readKey: 'getUnsynced' | 'assertSafeTabFrontier',
): Promise<void> => {
  await page.evaluate(
    ({ name, day, delta, read }) => {
      type Task = { id: string; title: string };
      type State = { tasks: { entities: Record<string, Task> } };
      type Store = {
        subscribe: (next: (state: State) => void) => { unsubscribe: () => void };
        dispatch: (action: unknown) => void;
      };
      type Bridge = {
        apply: () => Promise<void>;
        opStore: { getUnsynced: (...args: unknown[]) => Promise<unknown> };
        assertSafeTabFrontier: (...args: unknown[]) => Promise<unknown>;
      };
      const { __e2eNativeSync: native, __e2eTestHelpers: helpers } =
        window as unknown as {
          __e2eNativeSync: { bridge: Bridge };
          __e2eTestHelpers: { store: Store };
        };
      const { bridge } = native;
      const { store } = helpers;
      const originalApply = bridge.apply;
      const target = (read === 'getUnsynced'
        ? bridge.opStore
        : bridge) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
      const originalRead = target[read];
      let injected = false;
      bridge.apply = async () => {
        target[read] = async (...args) => {
          const initial = await originalRead.apply(target, args);
          if (!injected) {
            injected = true;
            let state!: State;
            store.subscribe((next) => (state = next)).unsubscribe();
            const task = Object.values(state.tasks.entities).find(
              (item) => item.title === name,
            );
            if (!task) throw new Error('Synthetic cutoff task not found');
            store.dispatch({
              type: '[TimeTracking] Add time spent',
              task,
              date: day,
              duration: delta,
              isFromTrackingReminder: false,
            });
            store.dispatch({
              type: '[TimeTracking] Sync time spent',
              taskId: task.id,
              date: day,
              duration: delta,
              meta: {
                isPersistent: true,
                entityType: 'TASK',
                entityId: task.id,
                opType: 'UPD',
              },
            });
            document.documentElement.dataset['nativeCutoffDeltaRecorded'] = 'true';
          }
          return initial;
        };
        try {
          await originalApply.call(bridge);
        } finally {
          target[read] = originalRead;
          bridge.apply = originalApply;
        }
      };
    },
    { name: title, day: DAY, delta: 5 * MINUTE, read: readKey },
  );
};

for (const read of ['getUnsynced', 'assertSafeTabFrontier'] as const) {
  test(`@ultra preserves timer writes landing during the native snapshot ${read === 'getUnsynced' ? 'initial queue read' : 'frontier read'}`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const title = `Synthetic native cutoff tracked time ${read}`;
    const account =
      read === 'getUnsynced' ? 'personalcutoffqueue' : 'personalcutofffrontier';
    const owner = await newDevice(browser, 'Cutoff owner');
    const timer = await newDevice(browser, 'Cutoff timer');
    try {
      await addLocalTask(owner, title);
      await recordTaskTimeDelta(owner, title, DAY, 10 * MINUTE);
      await connectFirstDevice(owner, account);
      await signIn(timer.page, account);
      await expect
        .poll(() => taskTitles(timer.page), { timeout: 30_000 })
        .toContain(title);
      await expectExactTaskTime(timer, title, 10 * MINUTE);
      await engineCall(timer.page, 'syncNow');
      await recordAtNativeCutoff(timer.page, title, read);
      await engineCall(timer.page, 'syncNow');
      await expect
        .poll(() =>
          timer.page.locator('html').getAttribute('data-native-cutoff-delta-recorded'),
        )
        .toBe('true');
      await expectExactTaskTime(timer, title, 15 * MINUTE);
      await engineCall(timer.page, 'syncNow');
      await engineCall(owner.page, 'syncNow');
      await expectExactTaskTime(owner, title, 15 * MINUTE);
      await timer.page.reload();
      await timer.page.waitForFunction(() => '__e2eTestHelpers' in window);
      // The browser vault can be locked on reload. Verify local persistence
      // before unlocking, then confirm the recovered account's synced time.
      await expectExactTaskTime(timer, title, 15 * MINUTE);
      await signIn(timer.page, account);
      await expect
        .poll(() => engineView(timer.page), { timeout: 60_000 })
        .toMatchObject({ linked: true, error: '' });
      await expectExactTaskTime(timer, title, 15 * MINUTE);
    } finally {
      await closeDevices(owner, timer);
    }
  });
}

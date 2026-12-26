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

// Inject a real pair of timer actions after the first durable queue read, while
// the native snapshot's op-log lock is held. No task or sync state is mocked.
const recordAtNativeCutoff = async (page: Page, title: string): Promise<void> => {
  await page.evaluate(
    ({ name, day, delta }) => {
      type Task = { id: string; title: string };
      type State = { tasks: { entities: Record<string, Task> } };
      type Store = {
        subscribe: (next: (state: State) => void) => { unsubscribe: () => void };
        dispatch: (action: unknown) => void;
      };
      type Bridge = {
        apply: () => Promise<void>;
        opStore: { getUnsynced: (...args: unknown[]) => Promise<unknown> };
      };
      const { __e2eNativeSync: native, __e2eTestHelpers: helpers } =
        window as unknown as {
          __e2eNativeSync: { bridge: Bridge };
          __e2eTestHelpers: { store: Store };
        };
      const { bridge } = native;
      const { store } = helpers;
      const originalApply = bridge.apply;
      const originalRead = bridge.opStore.getUnsynced;
      let injected = false;
      bridge.apply = async () => {
        bridge.opStore.getUnsynced = async (...args) => {
          const initial = await originalRead.apply(bridge.opStore, args);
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
          bridge.opStore.getUnsynced = originalRead;
          bridge.apply = originalApply;
        }
      };
    },
    { name: title, day: DAY, delta: 5 * MINUTE },
  );
};

test('@ultra preserves timer writes landing during the native snapshot initial queue read', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const title = 'Synthetic native cutoff tracked time';
  const owner = await newDevice(browser, 'Cutoff owner');
  const timer = await newDevice(browser, 'Cutoff timer');
  try {
    await addLocalTask(owner, title);
    await recordTaskTimeDelta(owner, title, DAY, 10 * MINUTE);
    await connectFirstDevice(owner, 'personaleditarchive');
    await signIn(timer.page, 'personaleditarchive');
    await expect.poll(() => taskTitles(timer.page), { timeout: 30_000 }).toContain(title);
    await expectExactTaskTime(timer, title, 10 * MINUTE);
    await engineCall(timer.page, 'syncNow');
    await recordAtNativeCutoff(timer.page, title);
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
    await signIn(timer.page, 'personaleditarchive');
    await expect
      .poll(() => engineView(timer.page), { timeout: 60_000 })
      .toMatchObject({ linked: true, error: '' });
    await expectExactTaskTime(timer, title, 15 * MINUTE);
  } finally {
    await closeDevices(owner, timer);
  }
});

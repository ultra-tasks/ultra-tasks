import { PluginAPI as PluginApiType, Project } from '@super-productivity/plugin-api';
import { parseGraphData, ParseStrings, RawGraphData } from '../parse/from-graph';
import { MsTodoImportModel, MsTodoRepeatSchedule } from '../parse/normalized-model';
import {
  buildProjectTitles,
  groupTasksByProject,
  ImportPlan,
  planImport,
} from '../map/plan-import';
import { runImport, ImportResult } from '../map/run-import';
import { buildLossyNotes, LossNote } from './build-lossy-notes';
import { loadTranslations, t } from './i18n';
import { icon, IconName } from './icons';

interface ImporterApi extends PluginApiType {
  loadMsTodoImportData?: () => Promise<RawGraphData>;
  addTaskRepeatCfg(taskId: string, schedule: MsTodoRepeatSchedule): Promise<string>;
}

declare global {
  interface Window {
    PluginAPI: ImporterApi;
  }
}

const api = (): ImporterApi => window.PluginAPI;

// Public copy of the privacy statement; also the Entra registration's privacy URL
const PRIVACY_URL =
  'https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.27-Import-from-Microsoft-To-Do.md#privacy';

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { text?: string } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  const { text, ...rest } = props;
  Object.assign(node, rest);
  if (text !== undefined) {
    node.textContent = text;
  }
  for (const child of children) {
    node.append(child);
  }
  return node;
};

const app = (): HTMLElement => document.getElementById('app') as HTMLElement;

/** One card per step. Focus follows the step, so it is announced and never lost. */
const render = (...children: HTMLElement[]): void => {
  const root = app();
  const hadFocus = root.contains(document.activeElement);
  root.replaceChildren(el('section', { className: 'card-step' }, children));
  if (hadFocus) {
    root.querySelector('h1')?.focus();
  }
};

const stepHead = (intro: string): HTMLElement =>
  el('div', { className: 'head' }, [
    el('span', { className: 'tile' }, [icon('task_alt')]),
    el('div', { className: 'text' }, [
      el('h1', { text: t('TITLE.IMPORT'), tabIndex: -1 }),
      el('p', { className: 'quiet', text: intro }),
    ]),
  ]);

type Tone = 'neutral' | 'success' | 'warning' | 'danger';
const TONE_ICON: Record<Tone, IconName> = {
  neutral: 'playlist_add',
  success: 'check_circle',
  warning: 'warning',
  danger: 'error',
};

/** The state of the step and, at its end, the one filled button that moves it on. */
const band = (tone: Tone, children: Node[], action?: HTMLElement): HTMLElement =>
  el('div', { className: `band band--${tone}` }, [
    icon(TONE_ICON[tone]),
    el('div', { className: 'text' }, children),
    ...(action ? [action] : []),
  ]);

const noteBand = (tone: 'warning' | 'danger', text: string): HTMLElement => {
  const node = band(tone, [el('p', { text })]);
  node.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
  return node;
};

const rowText = (title: string, help: string, warning?: string): HTMLElement =>
  el('span', { className: 'text' }, [
    el('span', { className: 'title', text: title }),
    el('span', { className: 'meta quiet', text: help }),
    ...(warning ? [el('span', { className: 'meta warn', text: warning })] : []),
  ]);

const lossBlock = (list: HTMLElement): HTMLElement =>
  el('div', { className: 'block ruled' }, [el('h2', { text: t('LOSS.HEADING') }), list]);

const lossItems = (notes: LossNote[]): HTMLElement[] =>
  notes.map((note) => el('li', { text: t(note.key, note.params) }));

const parseStrings = (): ParseStrings => ({
  untitledList: t('PARSE.UNTITLED_LIST'),
  untitledTask: t('PARSE.UNTITLED_TASK'),
  repeats: (rule) => t('PARSE.REPEATS', { rule }),
});

// ---------------------------------------------------------------------------
// Step 1 — Microsoft sign-in
// ---------------------------------------------------------------------------

const loadModelWithSignIn = async (): Promise<MsTodoImportModel> => {
  const load = api().loadMsTodoImportData;
  if (!load) throw new Error(t('SIGN_IN.NOT_CONFIGURED'));
  return parseGraphData(await load(), parseStrings());
};

const renderSignInStep = (errorMsg?: string): void => {
  if (!api().loadMsTodoImportData) {
    render(stepHead(t('SIGN_IN.INTRO')), noteBand('danger', t('SIGN_IN.NOT_CONFIGURED')));
    return;
  }
  const signInBtn = el('button', {
    className: 'btn-primary',
    text: t('BUTTON.SIGN_IN'),
  });

  const submit = async (): Promise<void> => {
    render(
      stepHead(t('SIGN_IN.INTRO')),
      el('p', { text: t('SIGN_IN.LOADING'), role: 'status', ariaLive: 'polite' }),
      el('progress', { ariaLabel: t('SIGN_IN.LOADING') }),
    );
    try {
      const model = await loadModelWithSignIn();
      if (!model.projects.length) {
        renderSignInStep(t('SIGN_IN.NO_LISTS'));
        return;
      }
      renderPreviewStep(model, await api().getAllProjects());
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      renderSignInStep(t('ERROR.LOAD_FAILED', { error: msg }));
    }
  };
  signInBtn.addEventListener('click', () => void submit());

  render(
    stepHead(t('SIGN_IN.INTRO')),
    ...(errorMsg ? [noteBand('danger', errorMsg)] : []),
    el('p', { text: t('SIGN_IN.HELP') }),
    el('div', { className: 'actions' }, [signInBtn]),
    // Microsoft's API terms want the privacy statement and the no-warranty
    // notice reachable in the app before the user consents
    el('p', { className: 'meta quiet ruled' }, [
      `${t('SIGN_IN.LEGAL')} `,
      el('a', {
        href: PRIVACY_URL,
        target: '_blank',
        rel: 'noopener',
        text: t('SIGN_IN.PRIVACY_LINK'),
      }),
    ]),
  );
};

// ---------------------------------------------------------------------------
// Step 2 — preview with per-project selection
// ---------------------------------------------------------------------------

const renderPreviewStep = (
  model: MsTodoImportModel,
  existingProjects: Project[],
): void => {
  const existingTitles = new Set(existingProjects.map((p) => p.title.toLowerCase()));
  // the exact titles the import will create (default-list rename, `(2)`
  // suffixes) — preview and collision check must match
  const titleByExtId = buildProjectTitles(model);
  const tasksByProject = groupTasksByProject(model);
  const checkboxByExtId = new Map<string, HTMLInputElement>();
  const lossyList = el('ul');
  // calm default: no tag unless the user asks for one
  const tagImportantBox = el('input', { type: 'checkbox', checked: false });
  const selectedIds = (): Set<string> => {
    const ids = new Set<string>();
    checkboxByExtId.forEach((box, extId) => {
      if (box.checked) {
        ids.add(extId);
      }
    });
    return ids;
  };

  const countsOf = (extIds: Iterable<string>): string => {
    const tasks = [...extIds].flatMap((extId) => tasksByProject.get(extId) || []);
    const steps = tasks.filter((task) => task.parentExtId).length;
    return [
      t('PREVIEW.TASKS', { count: tasks.length - steps }),
      ...(steps ? [t('PREVIEW.STEPS', { count: steps })] : []),
    ].join(' · ');
  };

  const selectionLine = el('p', { className: 'quiet' });
  const refreshSelection = (): void => {
    const selected = selectedIds();
    selectionLine.textContent = [
      t('PREVIEW.LISTS', { count: selected.size }),
      countsOf(selected),
    ].join(' · ');
    lossyList.replaceChildren(...lossItems(buildLossyNotes(model, selected)));
  };

  const projectRows = model.projects.map((project) => {
    const title = titleByExtId.get(project.extId) as string;
    const collides = existingTitles.has(title.toLowerCase());
    // flagged emails are mail follow-ups, not tasks the user wrote — opt in
    const checkbox = el('input', {
      type: 'checkbox',
      checked: !collides && !project.isFlaggedEmails,
    });
    checkbox.addEventListener('change', refreshSelection);
    checkboxByExtId.set(project.extId, checkbox);
    return el('label', { className: 'row' }, [
      checkbox,
      rowText(
        title,
        countsOf([project.extId]),
        collides ? t('PREVIEW.ALREADY_EXISTS') : undefined,
      ),
    ]);
  });

  const importBtn = el('button', {
    className: 'btn-primary',
    text: t('BUTTON.IMPORT'),
  });
  const backBtn = el('button', { text: t('BUTTON.BACK') });
  backBtn.addEventListener('click', () => renderSignInStep());
  importBtn.addEventListener('click', () => {
    const selected = selectedIds();
    if (!selected.size) {
      api().showSnack({ msg: t('PREVIEW.SELECT_PROJECT'), type: 'WARNING' });
      return;
    }
    const plan = planImport(model, {
      isTagImportant: tagImportantBox.checked,
      selectedProjectExtIds: selected,
    });
    void executeImport(plan, buildLossyNotes(model, selected));
  });

  refreshSelection();
  const listRows = el('div', { className: 'rows', role: 'group' }, projectRows);
  listRows.setAttribute('aria-labelledby', 'choose-lists');
  render(
    stepHead(t('PREVIEW.INTRO')),
    band('neutral', [el('h2', { text: t('TITLE.PREVIEW') }), selectionLine], importBtn),
    el('div', { className: 'block' }, [
      el('h2', { id: 'choose-lists', text: t('PREVIEW.CHOOSE_PROJECTS') }),
      listRows,
    ]),
    el('div', { className: 'rows' }, [
      el('label', { className: 'row' }, [
        tagImportantBox,
        rowText(t('PREVIEW.TAG_IMPORTANT'), t('PREVIEW.TAG_IMPORTANT_HELP')),
      ]),
    ]),
    lossBlock(lossyList),
    el('div', { className: 'actions' }, [backBtn]),
  );
};

// ---------------------------------------------------------------------------
// Step 3 + 4 — import progress and summary
// ---------------------------------------------------------------------------

const executeImport = async (plan: ImportPlan, lossyNotes: LossNote[]): Promise<void> => {
  const progressLine = el('p', {
    className: 'quiet',
    text: t('IMPORT.STARTING'),
    role: 'status',
    ariaLive: 'polite',
  });
  const progressBar = el('progress', { max: 1, ariaLabel: t('TITLE.IMPORTING') });
  render(
    stepHead(t('PREVIEW.INTRO')),
    band('neutral', [el('h2', { text: t('TITLE.IMPORTING') }), progressLine]),
    progressBar,
  );

  const result = await runImport(api(), plan, (progress) => {
    const detail =
      progress.phase === 'details' && progress.detailTotal
        ? t('IMPORT.PHASE_DETAILS', {
            current: Math.min((progress.detailIndex ?? 0) + 1, progress.detailTotal),
            total: progress.detailTotal,
          })
        : t(progress.phase === 'project' ? 'IMPORT.PHASE_PROJECT' : 'IMPORT.PHASE_TASKS');
    const done = progress.detailTotal
      ? (progress.detailIndex ?? 0) / progress.detailTotal
      : 0;
    progressBar.value = (progress.projectIndex + done) / progress.totalProjects;
    progressLine.textContent = t('IMPORT.PROGRESS', {
      current: progress.projectIndex + 1,
      total: progress.totalProjects,
      title: progress.projectTitle,
      detail,
    });
  });
  renderSummaryStep(result, lossyNotes);
};

const projectSummaryRow = (p: ImportResult['imported'][number]): HTMLElement => {
  const isShortfall =
    p.landedTaskCount < p.plannedTaskCount ||
    p.landedSubTaskCount < p.plannedSubTaskCount;
  const counts = [
    t('SUMMARY.TASKS', { landed: p.landedTaskCount, planned: p.plannedTaskCount }),
    ...(p.plannedSubTaskCount
      ? [
          t('SUMMARY.STEPS', {
            landed: p.landedSubTaskCount,
            planned: p.plannedSubTaskCount,
          }),
        ]
      : []),
  ].join(' · ');
  return el('li', { className: 'row' }, [
    el('span', { className: 'tile' }, [icon('list_alt')]),
    rowText(p.title, counts, isShortfall ? t('SUMMARY.SHORTFALL') : undefined),
  ]);
};

const renderSummaryStep = (result: ImportResult, lossyNotes: LossNote[]): void => {
  const failure =
    result.errorMessage &&
    (result.failedProjectTitle
      ? t('ERROR.IMPORT_STOPPED', {
          project: result.failedProjectTitle,
          error: result.errorMessage,
        })
      : t('ERROR.IMPORT_FAILED', { error: result.errorMessage }));

  // hand the user straight to what landed instead of leaving them on this page
  const landing = result.imported[0];
  let openBtn: HTMLElement | undefined;
  if (landing && api().openProject) {
    openBtn = el('button', {
      className: 'btn-primary',
      text: t('SUMMARY.OPEN_PROJECT', { title: landing.title }),
    });
    openBtn.addEventListener('click', () => {
      api()
        .openProject?.(landing.projectId)
        .catch((e: unknown) =>
          api().showSnack({
            msg: e instanceof Error ? e.message : String(e),
            type: 'ERROR',
          }),
        );
    });
  }

  if (!result.errorMessage) {
    api().showSnack({ msg: t('SUMMARY.SNACK_FINISHED'), type: 'SUCCESS' });
  }
  const status = band(
    failure ? 'danger' : 'success',
    [
      el('h2', { text: t(failure ? 'TITLE.INCOMPLETE' : 'TITLE.FINISHED') }),
      ...(failure ? [el('p', { text: failure })] : []),
    ],
    openBtn,
  );
  if (failure) {
    status.setAttribute('role', 'alert');
  }
  render(
    stepHead(t('SUMMARY.UNDO')),
    status,
    ...(result.isCountUnverified ? [noteBand('warning', t('SUMMARY.UNVERIFIED'))] : []),
    ...(result.failedRepeatCount
      ? [
          noteBand(
            'warning',
            t('SUMMARY.REPEATS_FAILED', { count: result.failedRepeatCount }),
          ),
        ]
      : []),
    ...(result.imported.length
      ? [
          el('div', { className: 'block' }, [
            el('h2', { text: t('SUMMARY.PROJECTS') }),
            el('ul', { className: 'rows' }, result.imported.map(projectSummaryRow)),
          ]),
        ]
      : []),
    ...(result.createdTagTitles.length
      ? [
          el('p', {
            className: 'quiet',
            text: t('SUMMARY.CREATED_TAGS', {
              tags: result.createdTagTitles.join(', '),
            }),
          }),
        ]
      : []),
    ...(lossyNotes.length ? [lossBlock(el('ul', {}, lossItems(lossyNotes)))] : []),
  );
};

// The host injects the PluginAPI bridge script at the end of <body>; wait for
// DOM readiness so it is guaranteed to be defined before first use.
const start = async (): Promise<void> => {
  await loadTranslations(api());
  renderSignInStep();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void start());
} else {
  void start();
}

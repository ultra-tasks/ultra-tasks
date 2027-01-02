(() => {
  const definition = __FOCUS_SNAPSHOT_DEFINITION__;
  const minutes = (milliseconds) => Math.round(milliseconds / 60_000) + ' min';

  PluginAPI.registerMenuEntry({
    label: definition.heading + ' (personal demo)',
    icon: 'summarize',
    onClick: async () => {
      const task = await PluginAPI.getSelectedTask();
      if (!task) {
        await PluginAPI.openDialog({
          title: definition.heading,
          content: 'Open a task’s details, then run the report again.',
          okBtnLabel: 'Close',
        });
        return;
      }

      const fields = {
        title: task.title,
        estimate: 'Estimate: ' + minutes(task.timeEstimate),
        tracked: 'Tracked: ' + minutes(task.timeSpent),
      };
      await PluginAPI.openDialog({
        title: definition.heading,
        content: definition.sections[0].columns
          .map((column) => fields[column])
          .join('\n'),
        okBtnLabel: 'Close',
      });
    },
  });
})();

import { PluginState } from '../../plugins/plugin-state.model';
import { IssueProviderKey, isValidIssueProviderKey } from '../issue/issue.model';

export const integrationPluginProviders = (
  states: ReadonlyMap<string, PluginState>,
): IntegrationPluginProvider[] =>
  [...states.values()].flatMap(({ manifest, type }) => {
    const config = manifest.issueProvider;
    const key = config?.issueProviderKey ?? `plugin:${manifest.id}`;
    return manifest.type === 'issueProvider' && isValidIssueProviderKey(key)
      ? [
          {
            key,
            pluginId: manifest.id,
            name: manifest.name,
            isCalendar: config?.useAgendaView ?? false,
            isBundled: type === 'built-in',
          },
        ]
      : [];
  });

export interface IntegrationProviderChoice {
  key: IssueProviderKey;
  name: string;
  isCalendar: boolean;
  pluginId?: string;
}

interface IntegrationPluginProvider extends IntegrationProviderChoice {
  pluginId: string;
  isBundled: boolean;
}

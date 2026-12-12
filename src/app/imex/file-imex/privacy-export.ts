import { dirtyDeepCopy } from '../../util/dirtyDeepCopy';

let i: number = 0;

const KEY_TO_REPLACE = [
  'username',
  'userName',
  'loginName',
  'password',
  'token',
  'apiKey',
  'unsplashApiKey',
  'secret',
  'authorization',
  'notes',
  'authCode',
  'accessToken',
  'host',
  'altPublicLinkHost',
  'gitlabBaseUrl',
  'nextcloudBaseUrl',
  'apiBaseUrl',
  'serverUrl',
  'icalUrl',
  'organization',
  'syncFilePath',
  'syncFolderPath',
  'title',
  'originalImgPath',
  'imgUrl',
  'backgroundImageDark',
  'backgroundImageLight',
  'path',
  'content',

  'repo',
  'repoFullname',
  'filterUserName',
  'filterUsername',
  'searchJqlQuery',
  'autoAddBacklogJqlQuery',
  'userToAssignOnDone',
  'caldavUrl',
  'calendarId',
  'writeCalendarId',
  'timeBlockCalendarId',
  'workSessionCalendarId',
  'api_key',

  // Issue #6020: Additional PII fields
  'resourceName',
  'name',
  'description',
  'location',
  'calProviderId',
  'summary',

  // Calendar regex filter patterns may contain user-specific title fragments
  'filterIncludeRegex',
  'filterExcludeRegex',

  // Agent capture private key (sync.captureKey)
  'privateKeyPkcs8',
];

const maskString = (key: string, val: string, counter: number): string => {
  if (KEY_TO_REPLACE.includes(key) && val.length > 0) {
    return `${key}__${counter}`;
  } else {
    return val;
  }
};

const recurse = (obj: unknown): void => {
  if (typeof obj !== 'object' || obj === null) return;

  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const record = obj as Record<string, unknown>;
      const val = record[key];
      if (Array.isArray(val)) {
        val.forEach((arrVal, index) => {
          if (key === 'readCalendarIds' && typeof arrVal === 'string' && arrVal.length) {
            val[index] = `${key}__${i++}`;
          } else if (typeof arrVal === 'object' && arrVal !== null) {
            recurse(arrVal);
          }
        });
      } else if (typeof val === 'object' && val !== null) {
        recurse(val);
      } else if (typeof val === 'string') {
        // CalDAV links include calendar and event paths; other providers keep their IDs.
        record[key] =
          key === 'issueId' &&
          record['issueType'] === 'plugin:caldav-calendar-provider' &&
          val
            ? `${key}__${i}`
            : maskString(key, val, i);
      }
    }
    i++;
  }
};

export const privacyExport = (d: unknown): string => {
  const cpy = dirtyDeepCopy(d);
  recurse(cpy);
  return JSON.stringify(cpy);
};

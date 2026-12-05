#!/usr/bin/env node
'use strict';

const { createHash, sign } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');

const APP_ID = '6835702550';
const NOTES_FILE = 'fastlane/appstore_metadata/en-US/release_notes.txt';
const REVIEW_STATES = new Set([
  'WAITING_FOR_BETA_REVIEW',
  'IN_BETA_REVIEW',
  'IN_BETA_TESTING',
]);
const digest = (id) => createHash('sha256').update(id).digest('hex');
const linkage = (type, id) => ({ data: { type, id } });

function appleClient(env) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'ES256', kid: env.ASC_KEY_ID, typ: 'JWT' });
  const claims = encode({
    iss: env.ASC_ISSUER_ID,
    aud: 'appstoreconnect-v1',
    iat: now,
    exp: now + 300,
  });
  const input = `${header}.${claims}`;
  const proof = sign('sha256', Buffer.from(input), {
    key: env.ASC_KEY_CONTENT,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return async (method, endpoint, query, body) => {
    const url = new URL(`https://api.appstoreconnect.apple.com/v1/${endpoint}`);
    url.search = new URLSearchParams(query);
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${input}.${proof}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) {
      const codes = (result.errors || []).map((error) => error.code).join(', ');
      throw new Error(
        `Apple API ${method} ${endpoint}: HTTP ${response.status} ${codes}`,
      );
    }
    return result;
  };
}

async function distribute(
  apple,
  { groupId, testerDigest, buildNumber, notes, wait = delay },
) {
  if (
    !/^[\da-f-]{36}$/i.test(groupId) ||
    !/^[\da-f]{64}$/.test(testerDigest) ||
    !/^\d{12}$/.test(buildNumber)
  ) {
    throw new Error(
      'Expected the private TestFlight group, approved tester digest and exact iOS build number',
    );
  }

  const groups = await apple('GET', `apps/${APP_ID}/betaGroups`, { limit: '200' });
  const group = groups.data.find(({ id }) => id === groupId);
  if (
    group?.attributes.isInternalGroup !== false ||
    group.attributes.publicLinkEnabled !== false ||
    group.attributes.hasAccessToAllBuilds === true
  ) {
    throw new Error(
      'The configured group must be a private external group for Ultra Tasks',
    );
  }
  const testers = await apple('GET', `betaGroups/${groupId}/relationships/betaTesters`, {
    limit: '2',
  });
  if (
    testers.links?.next ||
    testers.data.length !== 1 ||
    digest(testers.data[0].id) !== testerDigest
  ) {
    throw new Error(
      'The private TestFlight group must contain exactly the authorized tester',
    );
  }

  const readBuild = () =>
    apple('GET', 'builds', {
      'filter[app]': APP_ID,
      'filter[version]': buildNumber,
      include: 'preReleaseVersion,betaGroups,individualTesters',
    });
  const result = await readBuild();
  const build = result.data[0];
  if (
    result.data.length !== 1 ||
    build.attributes.version !== buildNumber ||
    build.attributes.processingState !== 'VALID' ||
    build.attributes.expired ||
    !result.included.some(
      (entry) =>
        entry.type === 'preReleaseVersions' && entry.attributes.platform === 'IOS',
    )
  ) {
    throw new Error(`Apple did not return the processed iOS build ${buildNumber}`);
  }
  const buildPath = `builds/${build.id}`;
  const buildGroups = build.relationships.betaGroups;
  const individuals = build.relationships.individualTesters;
  const hasOtherExternalGroup = result.included.some(
    (entry) =>
      entry.type === 'betaGroups' &&
      !entry.attributes.isInternalGroup &&
      entry.id !== groupId,
  );
  if (
    hasOtherExternalGroup ||
    individuals.data.some(({ id }) => digest(id) !== testerDigest) ||
    buildGroups.meta?.paging?.total > buildGroups.data.length ||
    individuals.meta?.paging?.total > individuals.data.length
  ) {
    throw new Error('This build already has another external audience');
  }

  const detailPath = `${buildPath}/buildBetaDetail`;
  const { data: detail } = await apple('GET', detailPath);
  if (detail.attributes.externalBuildState === 'READY_FOR_BETA_SUBMISSION') {
    const { data: localizations } = await apple(
      'GET',
      `${buildPath}/betaBuildLocalizations`,
    );
    const en = localizations.find((entry) => entry.attributes.locale === 'en-US');
    const whatsNew = notes.trim() || 'Test the latest changes in Ultra Tasks.';
    if (!en) {
      await apple(
        'POST',
        'betaBuildLocalizations',
        {},
        {
          data: {
            type: 'betaBuildLocalizations',
            attributes: { locale: 'en-US', whatsNew },
            relationships: { build: linkage('builds', build.id) },
          },
        },
      );
    } else if (!en.attributes.whatsNew?.trim()) {
      await apple(
        'PATCH',
        `betaBuildLocalizations/${en.id}`,
        {},
        {
          data: {
            type: 'betaBuildLocalizations',
            id: en.id,
            attributes: { whatsNew },
          },
        },
      );
    }
    if (!detail.attributes.autoNotifyEnabled) {
      await apple(
        'PATCH',
        `buildBetaDetails/${detail.id}`,
        {},
        {
          data: {
            type: 'buildBetaDetails',
            id: detail.id,
            attributes: { autoNotifyEnabled: true },
          },
        },
      );
    }
  }

  if (!buildGroups.data.some(({ id }) => id === groupId)) {
    await apple(
      'POST',
      `betaGroups/${groupId}/relationships/builds`,
      {},
      {
        data: [{ type: 'builds', id: build.id }],
      },
    );
  }
  const readState = async () =>
    (await apple('GET', detailPath)).data.attributes.externalBuildState;
  const state = await readState();
  if (state === 'READY_FOR_BETA_SUBMISSION') {
    await apple(
      'POST',
      'betaAppReviewSubmissions',
      {},
      {
        data: {
          type: 'betaAppReviewSubmissions',
          relationships: { build: linkage('builds', build.id) },
        },
      },
    );
  } else if (state === 'READY_FOR_BETA_TESTING') {
    await apple(
      'POST',
      'buildBetaNotifications',
      {},
      {
        data: {
          type: 'buildBetaNotifications',
          relationships: { build: linkage('builds', build.id) },
        },
      },
    );
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const [current, verification] = await Promise.all([readState(), readBuild()]);
    const verifiedBuild = verification.data.find(({ id }) => id === build.id);
    const assigned = verifiedBuild?.relationships.betaGroups.data;
    if (REVIEW_STATES.has(current) && assigned?.some(({ id }) => id === groupId)) {
      return current;
    }
    if (attempt === 5)
      throw new Error(
        `Apple did not confirm TestFlight distribution for ${buildNumber}. State: ${current}`,
      );
    await wait(3000);
  }
}

if (require.main === module) {
  Promise.resolve()
    .then(async () => {
      const env = process.env;
      const [buildNumber, notesPath = NOTES_FILE] = process.argv.slice(2);
      const state = await distribute(appleClient(env), {
        groupId: env.PRIVATE_IOS_BETA_GROUP_ID,
        testerDigest: env.PRIVATE_IOS_BETA_TESTER_DIGEST,
        buildNumber,
        notes: readFileSync(notesPath, 'utf8'),
      });
      console.log(
        `TestFlight ${buildNumber} assigned to the private beta group. Apple status: ${state}`,
      );
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { distribute };


#!/usr/bin/env node
'use strict';
// Reads or fills the draft App Store listing with the App Store Connect API.
// It can't submit for review, release a version or delete anything, and it
// never prints contact details, because this repository's logs are public.
const { createHash, sign } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = '6835702550';
const ALLOWED = [
  /^PATCH apps\/6835702550$/,
  /^PATCH (appInfos|appInfoLocalizations|appStoreVersions|appStoreVersionLocalizations|ageRatingDeclarations|appStoreReviewDetails)\/[\w-]+$/,
  /^PATCH appStoreVersions\/[\w-]+\/relationships\/build$/,
  /^POST (appInfoLocalizations|appStoreVersions|appStoreVersionLocalizations|appStoreReviewDetails|appPriceSchedules)$/,
];
const HIDDEN = /^(contact|demoAccount(Name|Password))/;

const token = (env) => {
  const enc = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const input = `${enc({ alg: 'ES256', kid: env.ASC_KEY_ID, typ: 'JWT' })}.${enc({
    iss: env.ASC_ISSUER_ID,
    aud: 'appstoreconnect-v1',
    iat: now,
    exp: now + 900,
  })}`;
  const proof = sign('sha256', Buffer.from(input), {
    key: env.ASC_KEY_CONTENT,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${input}.${proof}`;
};

const client = (jwt) => async (method, endpoint, body) => {
  const res = await fetch(`https://api.appstoreconnect.apple.com/v1/${endpoint}`, {
    method,
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 204) return { data: null };
  const json = await res.json();
  if (!res.ok) {
    const why = (json.errors || [])
      .map((e) => `${e.code} ${e.detail} ${e.source?.pointer || ''}`)
      .join(' | ');
    throw new Error(`${method} ${endpoint.split('?')[0]}: HTTP ${res.status} ${why}`);
  }
  return json;
};

const show = (e) => {
  const attributes = Object.fromEntries(
    Object.entries(e.attributes || {}).map(([k, v]) => [
      k,
      HIDDEN.test(k) && typeof v !== 'boolean' ? (v ? '(set)' : '(empty)') : v,
    ]),
  );
  const links = Object.fromEntries(
    Object.entries(e.relationships || {})
      .filter(([, r]) => r.data && (!Array.isArray(r.data) || r.data.length))
      .map(([k, r]) => [k, [].concat(r.data).map((d) => d.id)]),
  );
  console.log(JSON.stringify({ type: e.type, id: e.id, attributes, links }));
};

const report = async (apple) => {
  const get = async (endpoint) => {
    console.log(`\n== ${endpoint}`);
    try {
      const r = await apple('GET', endpoint);
      [].concat(r.data || []).forEach(show);
      (r.included || []).forEach(show);
      return r;
    } catch (error) {
      console.log(error.message);
      return { data: [] };
    }
  };
  await get(`apps/${APP_ID}`);
  const infos = await get(
    `apps/${APP_ID}/appInfos?include=appInfoLocalizations,primaryCategory,secondaryCategory`,
  );
  for (const i of [].concat(infos.data))
    await get(`appInfos/${i.id}/ageRatingDeclaration`);
  const versions = await get(
    `apps/${APP_ID}/appStoreVersions?include=build,appStoreVersionLocalizations`,
  );
  for (const v of [].concat(versions.data)) {
    await get(`appStoreVersions/${v.id}/appStoreReviewDetail`);
  }
  for (const l of (versions.included || []).filter(
    (e) => e.type === 'appStoreVersionLocalizations',
  )) {
    await get(
      `appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots`,
    );
  }
  await get(`apps/${APP_ID}/appPriceSchedule?include=baseTerritory,manualPrices`);
  await get(`apps/${APP_ID}/appAvailabilityV2`);
  await get(`reviewSubmissions?filter[app]=${APP_ID}`);
  await get(`builds?filter[app]=${APP_ID}&limit=5&sort=-uploadedDate`);
};

const apply = async (apple, requests) => {
  for (const { method, endpoint } of requests) {
    if (!ALLOWED.some((r) => r.test(`${method} ${endpoint}`))) {
      throw new Error(`Not allowed: ${method} ${endpoint}`);
    }
  }
  for (const { method, endpoint, body } of requests) {
    console.log(`\n== ${method} ${endpoint}`);
    const r = await apple(method, endpoint, body);
    [].concat(r.data || []).forEach(show);
  }
};

// Adds pictures only to an empty set, so hand-picked ones are never replaced.
const screenshots = async (apple, localizationId, dir) => {
  const sets = await apple(
    'GET',
    `appStoreVersionLocalizations/${localizationId}/appScreenshotSets?include=appScreenshots`,
  );
  for (const [folder, displayType] of [
    ['iphone-6.9', 'APP_IPHONE_67'],
    ['ipad-13', 'APP_IPAD_PRO_3GEN_129'],
  ]) {
    let set = sets.data.find((s) => s.attributes.screenshotDisplayType === displayType);
    if (set?.relationships.appScreenshots?.data?.length) {
      console.log(`${displayType}: already has pictures, left alone`);
      continue;
    }
    set ||= (
      await apple('POST', 'appScreenshotSets', {
        data: {
          type: 'appScreenshotSets',
          attributes: { screenshotDisplayType: displayType },
          relationships: {
            appStoreVersionLocalization: {
              data: { type: 'appStoreVersionLocalizations', id: localizationId },
            },
          },
        },
      })
    ).data;
    for (const fileName of fs.readdirSync(path.join(dir, folder)).sort()) {
      const bytes = fs.readFileSync(path.join(dir, folder, fileName));
      const { data: shot } = await apple('POST', 'appScreenshots', {
        data: {
          type: 'appScreenshots',
          attributes: { fileName, fileSize: bytes.length },
          relationships: {
            appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } },
          },
        },
      });
      for (const op of shot.attributes.uploadOperations) {
        const res = await fetch(op.url, {
          method: op.method,
          headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])),
          body: bytes.subarray(op.offset, op.offset + op.length),
        });
        if (!res.ok) throw new Error(`Upload of ${fileName}: HTTP ${res.status}`);
      }
      await apple('PATCH', `appScreenshots/${shot.id}`, {
        data: {
          type: 'appScreenshots',
          id: shot.id,
          attributes: {
            uploaded: true,
            sourceFileChecksum: createHash('md5').update(bytes).digest('hex'),
          },
        },
      });
      console.log(`${displayType}: ${fileName}`);
    }
  }
};

(async () => {
  const { LISTING_MODE: mode, LISTING_DATA: data } = process.env;
  const apple = client(token(process.env));
  if (mode === 'report') return report(apple);
  if (mode === 'apply') return apply(apple, JSON.parse(data));
  if (mode === 'screenshots') {
    if (!/^[\w-]+$/.test(data)) throw new Error('Expected a localization id');
    return screenshots(apple, data, path.join(__dirname, '../app-store-screenshots'));
  }
  throw new Error(`Unknown mode: ${mode}`);
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

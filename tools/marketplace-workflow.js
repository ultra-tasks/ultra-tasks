const { readFileSync } = require('node:fs');
const { updateCatalog } = require('./marketplace-catalog-publication');
const {
  DIGEST,
  GitHubError,
  MarketplaceError,
  REPOSITORY,
  STATUS_MARKER,
  encodeMarker,
  githubApi,
  isId,
  matches,
  parseMarker,
  parseSubmission,
  sha256,
  verifySourceRelease,
} = require('./marketplace-release');

const API = '/repos/' + REPOSITORY;
const BOT_NAME = 'github-actions[bot]';
const BOT_ID = 41898282;
const STATES = new Set([
  'checking',
  'review',
  'changes',
  'approved',
  'publishing',
  'published',
]);
const bindingOf = (submission) => sha256(JSON.stringify(submission));
const issueUri = (number) => API + '/issues/' + number;
const GENERIC_FAILURE =
  'GitHub or the catalog could not be reached. Retry the publication request.';
const literalBlock = (value) =>
  value
    .split(/\r\n?|\n/)
    .map((line) => '    ' + line)
    .join('\n');

function officialStatuses(comments) {
  return comments
    .filter(
      (comment) =>
        comment?.user?.login === BOT_NAME &&
        comment.user.type === 'Bot' &&
        comment.user.id === BOT_ID &&
        isId(comment.id),
    )
    .sort((left, right) => left.id - right.id)
    .map((comment) => parseMarker(comment.body, STATUS_MARKER))
    .filter((status) => matches(DIGEST, status?.binding) && STATES.has(status.phase));
}

function statusHistory(comments, submission) {
  const binding = bindingOf(submission);
  return officialStatuses(comments).filter((status) => status.binding === binding);
}

async function issueComments(github, number) {
  const comments = [];
  for (let page = 1; page <= 20; page += 1) {
    const batch = await github(issueUri(number) + '/comments?per_page=100&page=' + page);
    if (!Array.isArray(batch))
      throw new Error('GitHub returned an invalid issue conversation');
    comments.push(...batch);
    if (batch.length < 100) return comments;
  }
  throw new MarketplaceError(
    'The issue conversation is too large for automated publication.',
  );
}

async function postStatus(
  github,
  issueNumber,
  submission,
  phase,
  humanText,
  details = {},
) {
  const status = {
    ...details,
    binding: bindingOf(submission),
    nonce: submission.nonce,
    pluginId: submission.pluginId,
    version: submission.version,
    sha256: submission.sha256,
    sourceCommit: submission.sourceCommit,
    repositoryId: submission.repositoryId,
    ownerId: submission.ownerId,
    phase,
  };
  await writeStatus(github, issueNumber, humanText, status);
}

async function writeStatus(github, issueNumber, humanText, status) {
  await github(issueUri(issueNumber) + '/comments', {
    method: 'POST',
    body: { body: humanText + '\n\n' + encodeMarker(STATUS_MARKER, status) },
  });
}

function statusDetails(status) {
  return { reviewedAt: status.reviewedAt, reviewer: status.reviewer };
}

function readPublishCommand(body) {
  if (typeof body !== 'string') return null;
  const match = /^\/publish-marketplace ([a-f0-9]{64})$/.exec(body.trim());
  return match?.[1] ?? null;
}

async function assertCurrent(github, issueNumber, submission, authorId) {
  const issue = await github(issueUri(issueNumber));
  const current = parseSubmission(issue?.body);
  if (
    issue?.state !== 'open' ||
    issue?.pull_request ||
    issue?.user?.id !== authorId ||
    !current ||
    bindingOf(current) !== bindingOf(submission)
  ) {
    throw new MarketplaceError(
      'The original open submission changed. Submit a new release for review.',
    );
  }
}

async function checkSubmission(github, issue, submission, verify) {
  const existing = await issueComments(github, issue.number);
  // An opened-issue rerun may retry an interrupted preflight. Reject edits
  // to the original payload by comparing the event and current issue above.
  const last = statusHistory(existing, submission).at(-1);
  if (last && last.phase !== 'checking') return;
  if (!last) {
    await postStatus(
      github,
      issue.number,
      submission,
      'checking',
      'Checking the tagged source and plugin ZIP.',
    );
  }
  try {
    await verify(submission);
    await assertCurrent(github, issue.number, submission, issue.user.id);
    await postStatus(
      github,
      issue.number,
      submission,
      'review',
      'The report files match the exact tagged source. Package, license, and compatibility checks passed. A maintainer will review this release.\n\n' +
        '- Release: ' +
        submission.releaseUrl +
        '\n' +
        '- Source commit: ' +
        submission.sourceCommit +
        '\n' +
        '- ZIP SHA-256: ' +
        submission.sha256 +
        '\n\n' +
        'Steps for the reviewer:\n\n' +
        literalBlock(submission.smokeTest),
    );
  } catch (error) {
    if (
      !(error instanceof MarketplaceError) &&
      !(error instanceof GitHubError && error.status === 404)
    ) {
      throw error;
    }
    const message =
      error instanceof MarketplaceError
        ? error.message
        : 'GitHub could not find the public repository, release, or source commit.';
    await postStatus(
      github,
      issue.number,
      submission,
      'changes',
      'Automated validation needs changes. ' + message,
      { message },
    );
  }
}

// Nobody else can review what the maintainers publish themselves. The release check
// has confirmed with GitHub that this owner holds the repository, and the app
// labels these plugins "By Ultra Tasks" instead of "Reviewed".
const isOfficial = (submission) =>
  submission.owner.toLowerCase() === REPOSITORY.split('/')[0];

async function maintainer(github, event, triggeringActor, issueAuthorId) {
  const sender = event.sender;
  if (
    !matches(/^[a-z0-9-]{1,39}$/i, sender?.login) ||
    !isId(sender.id) ||
    sender.type !== 'User' ||
    sender.login !== triggeringActor ||
    sender.id === issueAuthorId
  ) {
    throw new Error('An independent Marketplace maintainer must record the decision');
  }
  const actor = await github(API + '/collaborators/' + sender.login + '/permission');
  if (
    actor?.user?.id !== sender.id ||
    (actor.permission !== 'admin' && !['admin', 'maintain'].includes(actor.role_name))
  ) {
    throw new Error('Marketplace decisions require repository maintenance permissions');
  }
  return sender.login;
}

function plainFeedback(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 600);
}

async function recordDecision(
  github,
  event,
  issue,
  submission,
  history,
  triggeringActor,
) {
  const inputs = event.inputs;
  const reviewer = await maintainer(
    github,
    event,
    triggeringActor,
    isOfficial(submission) ? undefined : issue.user.id,
  );
  const last = history.at(-1);
  if (inputs.sha256 !== submission.sha256 || !last) {
    throw new Error('The decision must match a checked submission and its ZIP digest');
  }
  if (inputs.decision === 'approve') {
    if (last.phase !== 'review' || inputs.attested !== 'true') {
      throw new Error(
        'Approval requires completed package validation and reviewer attestation',
      );
    }
    await assertCurrent(github, issue.number, submission, issue.user.id);
    await postStatus(
      github,
      issue.number,
      submission,
      'approved',
      'Approved for this exact source commit and ZIP digest. The submitter can publish the release by posting this command:\n\n' +
        '\x60/publish-marketplace ' +
        submission.sha256 +
        '\x60',
      { reviewer, reviewedAt: new Date().toISOString() },
    );
    return;
  }
  const message = plainFeedback(inputs.feedback);
  if (!message) throw new Error('A review decision requires feedback');
  if (inputs.decision === 'changes' && ['review', 'approved'].includes(last.phase)) {
    await assertCurrent(github, issue.number, submission, issue.user.id);
    await postStatus(
      github,
      issue.number,
      submission,
      'changes',
      'The maintainer requested changes.\n\n' + literalBlock(message),
      {
        reviewer,
        message,
      },
    );
    return;
  }
  throw new Error('This review decision is unavailable in the current state');
}

async function revoke(github, event, issue, comments, triggeringActor, catalog) {
  const reviewer = await maintainer(github, event, triggeringActor);
  const message = plainFeedback(event.inputs.feedback);
  const previous = officialStatuses(comments)
    .filter((status) => status.sha256 === event.inputs.sha256)
    .at(-1);
  // Use the attested record even if the author has edited or closed the issue.
  if (
    !message ||
    !matches(DIGEST, previous?.sha256) ||
    !['published', 'publishing'].includes(previous.phase)
  ) {
    throw new Error('Revocation requires a published digest and public feedback');
  }
  await catalog(github, { sha256: previous.sha256 }, { type: 'revoke' });
  await writeStatus(
    github,
    issue.number,
    'The maintainer revoked this ZIP digest from the public Marketplace.\n\n' +
      literalBlock(message),
    {
      ...previous,
      reviewer,
      message,
      phase: 'changes',
    },
  );
}

function isAuthorCommand(comment, issue, submission) {
  return (
    comment?.user?.type === 'User' &&
    comment.user.id === issue.user.id &&
    readPublishCommand(comment.body) === submission.sha256
  );
}

async function publish(github, issue, submission, comment, history, verify, catalog) {
  if (!isAuthorCommand(comment, issue, submission)) return;
  const last = history.at(-1);
  if (
    !last ||
    !['approved', 'publishing'].includes(last.phase) ||
    !last.reviewedAt ||
    !last.reviewer
  )
    return;
  const details = statusDetails(last);
  if (last.phase === 'approved') {
    await postStatus(
      github,
      issue.number,
      submission,
      'publishing',
      'Publishing the approved ZIP to the Marketplace catalog.',
      details,
    );
  }
  try {
    const manifest = await verify(submission);
    await assertCurrent(github, issue.number, submission, issue.user.id);
    const currentCommand = await github(API + '/issues/comments/' + comment.id, {
      allowMissing: true,
    });
    if (!isAuthorCommand(currentCommand, issue, submission)) {
      throw new MarketplaceError(
        'The author removed or edited the publication command. Post the exact command again to publish.',
      );
    }
    await catalog(github, submission, {
      type: 'publish',
      issueNumber: issue.number,
      reviewedAt: details.reviewedAt,
      publishedAt: new Date().toISOString(),
      manifest,
    });
  } catch (error) {
    const message = error instanceof MarketplaceError ? error.message : GENERIC_FAILURE;
    await postStatus(github, issue.number, submission, 'approved', message, {
      ...details,
      message,
    });
    throw error;
  }
  await postStatus(
    github,
    issue.number,
    submission,
    'published',
    'Published to the public Marketplace catalog.',
    details,
  );
}

async function runWorkflow({
  event,
  eventName,
  github,
  verify = verifySourceRelease,
  catalog = updateCatalog,
  triggeringActor,
}) {
  if (event.repository?.full_name !== REPOSITORY) return;
  const isDecision = eventName === 'workflow_dispatch';
  const number = isDecision ? Number(event.inputs?.issue_number) : event.issue?.number;
  if (!isId(number)) return;
  if (isDecision && String(number) !== event.inputs.issue_number) return;
  const originalSubmission =
    eventName === 'issues' ? parseSubmission(event.issue?.body) : null;
  if (eventName === 'issues' && (event.action !== 'opened' || !originalSubmission))
    return;
  if (
    eventName === 'issue_comment' &&
    (event.action !== 'created' || !readPublishCommand(event.comment?.body))
  )
    return;
  if (!isDecision && !['issues', 'issue_comment'].includes(eventName)) return;
  const issue = await github(issueUri(number));
  const submission = parseSubmission(issue?.body);
  const canRevokeClosed = isDecision && event.inputs?.decision === 'revoke';
  if (
    issue?.number !== number ||
    issue.pull_request ||
    (!canRevokeClosed && issue.state !== 'open') ||
    !isId(issue.user?.id) ||
    issue.user.type !== 'User'
  )
    return;
  if (canRevokeClosed) {
    const comments = await issueComments(github, number);
    await revoke(github, event, issue, comments, triggeringActor, catalog);
    return;
  }
  if (!submission) return;
  if (originalSubmission) {
    if (bindingOf(submission) === bindingOf(originalSubmission)) {
      await checkSubmission(github, issue, submission, verify);
    }
    return;
  }
  const comments = await issueComments(github, number);
  const history = statusHistory(comments, submission);
  if (isDecision) {
    await recordDecision(github, event, issue, submission, history, triggeringActor);
  } else {
    // Check the current comment body, not a stale or subsequently edited event.
    const comment = comments.find(({ id }) => id === event.comment?.id);
    if (comment)
      await publish(github, issue, submission, comment, history, verify, catalog);
  }
}

if (require.main === module) {
  const token = process.env.MARKETPLACE_GITHUB_TOKEN;
  if (!token || process.env.GITHUB_REF !== 'refs/heads/main') {
    throw new Error('Marketplace automation needs the protected main workflow');
  }
  runWorkflow({
    event: JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')),
    eventName: process.env.GITHUB_EVENT_NAME,
    triggeringActor: process.env.GITHUB_TRIGGERING_ACTOR,
    github: githubApi(token),
  }).catch((error) => {
    // The workflow only prints controlled error strings, never ZIP data or issue Markdown.
    console.error(
      error instanceof MarketplaceError || error instanceof GitHubError
        ? error.message
        : 'Marketplace workflow failed. Check the actor, transition, and issue review.',
    );
    process.exitCode = 1;
  });
}

module.exports = { readPublishCommand, runWorkflow, statusHistory };

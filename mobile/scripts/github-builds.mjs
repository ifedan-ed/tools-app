// The store builds made on GitHub (the public copy of the app, its workflow
// "Phone apps"), as scripts/safe-update.mjs sees builds.
//
// safe-update.mjs finds the installed builds in EAS's build list. Builds
// made on GitHub are not in it, so each one is recorded where this script
// can read it: the workflow, once a build is uploaded to a store, makes a
// release of the public repository named <platform>-<build number> (or
// <app>-<platform>-<build number> where one repository holds two apps). The
// release's text carries the record as a fenced JSON block:
//
//   { "schema": 1, "platform": "ios", "profile": "production",
//     "channel": "production", "number": "12", "version": "1.3.1",
//     "runtime": "<the fingerprint hash the build was made with>",
//     "commit": "<this repository's commit the copy was made from>",
//     "mirrorCommit": "...", "createdAt": "2026-11-29T22:10:00.000Z",
//     "store": "TestFlight", "run": "<the run's address>" }
//
// and the asset fingerprint.json holds the whole fingerprint (its sources),
// which the "what differs" explanation compares source by source, as it
// does with `eas fingerprint:compare` for an EAS build.
//
// The builds come back in the shape summarizeBuild gives EAS's builds, so
// everything after (one build line per runtime, the match, the refusal,
// the build's own copy of the build-only files read from git at `commit`)
// is the same for both. A record that cannot be read is an error, never a
// build quietly left out: leaving one out could leave phones on it without
// the warning an older build gets.
//
// Plain Node (its own fetch), no dependencies; the public repository is
// read without a token. Unit tests: tests/github-builds.test.cjs.

const API = 'https://api.github.com';
const PER_PAGE = 100; // GitHub's maximum per page; every page is read
const RECORD = /```json\s*\n([\s\S]*?)\n```/;
const FIELDS = ['platform', 'profile', 'channel', 'number', 'runtime', 'commit', 'createdAt'];

/** The record in one release's text, checked; throws with the release's name when it is not one. */
export function recordFromRelease(release) {
  const m = RECORD.exec(release?.body ?? '');
  if (!m) throw new Error(`GitHub release ${release?.tag_name}: no build record (a fenced json block) in its text`);
  let rec;
  try {
    rec = JSON.parse(m[1]);
  } catch (e) {
    throw new Error(`GitHub release ${release.tag_name}: its build record is not JSON (${e.message})`);
  }
  if (rec.schema !== 1) throw new Error(`GitHub release ${release.tag_name}: build record schema ${rec.schema}, this script reads 1`);
  const missing = FIELDS.filter((k) => typeof rec[k] !== 'string' || !rec[k]);
  if (missing.length) throw new Error(`GitHub release ${release.tag_name}: the build record has no ${missing.join(', ')}`);
  if (!['ios', 'android'].includes(rec.platform)) throw new Error(`GitHub release ${release.tag_name}: platform ${rec.platform}`);
  return rec;
}

/** One recorded build in summarizeBuild's shape (safe-update.mjs), with where its fingerprint is. */
export function buildFromRelease(release) {
  const rec = recordFromRelease(release);
  const asset = (release.assets ?? []).find((a) => a.name === 'fingerprint.json');
  return {
    summary: true,
    source: 'github',
    id: `github:${release.tag_name}`,
    platform: rec.platform,
    status: 'FINISHED',
    profile: rec.profile,
    channel: rec.channel,
    number: rec.number,
    runtime: rec.runtime,
    commit: rec.commit,
    createdAt: rec.createdAt,
    simulator: false,
    fingerprintUrl: asset?.browser_download_url ?? null,
    run: rec.run ?? null,
  };
}

/** Whether a release is a build record at all: the workflow names them <platform>-<n> or <app>-<platform>-<n>. */
export function isBuildRelease(release) {
  return /(^|-)(ios|android)-\d+$/.test(release?.tag_name ?? '');
}

async function getJson(url, fetchImpl) {
  const r = await fetchImpl(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'safe-update' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}${r.status === 403 ? ' (GitHub\'s hourly limit for unsigned reads, most likely: try again later)' : ''}`);
  return r.json();
}

/** Every build recorded in the public repository `repo` ("owner/name"), every page of releases. */
export async function listGithubBuilds(repo, { fetchImpl = fetch } = {}) {
  const builds = [];
  for (let page = 1; ; page++) {
    const releases = await getJson(`${API}/repos/${repo}/releases?per_page=${PER_PAGE}&page=${page}`, fetchImpl);
    for (const rel of releases) if (isBuildRelease(rel) && !rel.draft) builds.push(buildFromRelease(rel));
    if (releases.length < PER_PAGE) break;
  }
  return builds;
}

/** The recorded build's fingerprint sources, or null when the build has none recorded or it cannot be fetched. */
export async function githubFingerprintSources(build, { fetchImpl = fetch } = {}) {
  if (!build.fingerprintUrl) return null;
  try {
    const fp = await getJson(build.fingerprintUrl, fetchImpl);
    return fp?.hash === build.runtime ? fp.sources ?? null : null;
  } catch {
    return null;
  }
}

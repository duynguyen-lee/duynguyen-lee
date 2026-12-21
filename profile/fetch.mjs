import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_DIR = path.join(__dirname, 'data');
const OUT_PATH = path.join(DATA_DIR, 'github.json');

const QUERY = `
query ProfileData($login: String!) {
  user(login: $login) {
    login
    name
    followers {
      totalCount
    }
    pullRequests {
      totalCount
    }
    issues {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          firstDay
          contributionDays {
            date
            weekday
            contributionCount
            contributionLevel
          }
        }
      }
    }
    repositories(
      first: 100
      ownerAffiliations: OWNER
      privacy: PUBLIC
      isFork: false
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      totalCount
      nodes {
        name
        description
        url
        stargazerCount
        forkCount
        primaryLanguage {
          name
          color
        }
        repositoryTopics(first: 6) {
          nodes {
            topic {
              name
            }
          }
        }
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

function computeStreaks(weeks) {
  const days = weeks
    .flatMap((w) => w.contributionDays)
    .sort((a, b) => a.date.localeCompare(b.date));

  let longest = { length: 0, start: null, end: null, dates: [] };
  let runLen = 0;
  let runStart = null;
  let runDates = [];

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (runLen === 0) runStart = day.date;
      runLen += 1;
      runDates.push(day.date);
      if (runLen >= longest.length) {
        longest = {
          length: runLen,
          start: runStart,
          end: day.date,
          dates: [...runDates],
        };
      }
    } else {
      runLen = 0;
      runStart = null;
      runDates = [];
    }
  }

  // Current streak: walk backwards from the last day (allow today to have 0 if yesterday was active)
  let current = { length: 0, start: null, end: null };
  if (days.length > 0) {
    let idx = days.length - 1;
    if (days[idx].contributionCount === 0 && idx > 0 && days[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    if (days[idx].contributionCount > 0) {
      const end = days[idx].date;
      let start = end;
      let len = 0;
      while (idx >= 0 && days[idx].contributionCount > 0) {
        start = days[idx].date;
        len += 1;
        idx -= 1;
      }
      current = { length: len, start, end };
    }
  }

  return {
    current,
    longest,
    rangeStart: days[0]?.date ?? null,
    rangeEnd: days[days.length - 1]?.date ?? null,
  };
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('No GITHUB_TOKEN provided. Skipping GitHub API fetch (cards will use sample data if profile/data/github.json is absent).');
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${login}-profile-cards`,
    },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL API returned ${res.status}: ${body}`);
  }

  const payload = await res.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }

  const user = payload.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${login}" not found`);
  }

  const repoNodes = user.repositories?.nodes ?? [];
  const totalStars = repoNodes.reduce((sum, r) => sum + (r.stargazerCount ?? 0), 0);

  const langTotals = new Map();
  for (const repo of repoNodes) {
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = langTotals.get(name) ?? { name, color: edge.node.color ?? null, size: 0 };
      prev.size += edge.size ?? 0;
      langTotals.set(name, prev);
    }
  }

  const languages = [...langTotals.values()].sort((a, b) => b.size - a.size);
  const calendar = user.contributionsCollection.contributionCalendar;
  const streaks = computeStreaks(calendar.weeks);

  const output = {
    fetchedAt: new Date().toISOString(),
    login: user.login,
    stats: {
      commits:
        (user.contributionsCollection.totalCommitContributions ?? 0) +
        (user.contributionsCollection.restrictedContributionsCount ?? 0),
      prs: user.pullRequests?.totalCount ?? 0,
      issues: user.issues?.totalCount ?? 0,
      stars: totalStars,
      repos: user.repositories?.totalCount ?? 0,
      followers: user.followers?.totalCount ?? 0,
    },
    languages,
    calendar: {
      totalContributions: calendar.totalContributions ?? 0,
      weeks: calendar.weeks,
    },
    streaks,
    repositories: repoNodes.map((r) => ({
      name: r.name,
      description: r.description,
      url: r.url,
      stars: r.stargazerCount ?? 0,
      language: r.primaryLanguage?.name ?? null,
      tags: (r.repositoryTopics?.nodes ?? []).map((n) => n.topic?.name).filter(Boolean),
    })),
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data for @${login} to ${path.relative(ROOT, OUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

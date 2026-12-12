This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## AI assistants

Built on Claude (Anthropic API) through one door, `src/lib/ai/client.ts`, which checks the
school's switch, reserves one request from the monthly allowance under a per-school lock
(so parallel requests cannot overshoot it), asks for a structured answer, and records every
request in `AiUsage`. Two model tiers: `AI_MODEL` (default `claude-opus-5-5`) for teacher
tools and background jobs, and `AI_FAST_MODEL` (default `claude-sonnet-5`, 30 s timeout, no
retries) for what children and parents wait for.

| Assistant | Who | Where |
|---|---|---|
| Lesson planner | Teacher | Lesson page, from any range of book pages |
| Quiz and worksheet maker | Teacher | Lesson page; quizzes go to tablets and are marked automatically, worksheets print |
| Read-aloud (English or Arabic) | Students, parents | Book viewer; pages a teacher prepared in the AI studio ("Read-aloud and Reading Buddy") |
| Reading buddy | Students | Book viewer; questions about the page on screen, kept for the teacher |
| Practice | Students | Extra questions at the child's level |
| Parent reports | Teacher, then parents | `/teacher/classes/:id/reports`; drafted monthly, sent only after a teacher reads them |
| Weekly summary | Teacher | Class page; who needs help, and with what |

Setup: set `ANTHROPIC_API_KEY`. For the scheduled runs set `CRON_TOKEN` on the app and
the same value as the `CRON_TOKEN` secret in GitHub; `.github/workflows/ai-schedule.yml`
calls `/api/cron/ai?job=weekly` on Sunday evenings and `?job=monthly` on the 1st (drafts
only). In development, `AI_FAKE=1` returns sample answers so every screen works without a key.

Background work: the scheduler and the teacher's "Draft reports" button only add rows to
`AiJob` and return at once. A worker inside the web server (`src/lib/ai/jobs.ts`, started
from `src/instrumentation.ts`) claims a few rows at a time with `FOR UPDATE SKIP LOCKED`,
one AI call per child or class, retries busy errors with back-off, skips for good when a
school is switched off or out of allowance, and picks up rows left by a server that died
mid-run. Teachers are notified once their class's drafts are all done.

Page text: what the AI reads off a page is stored (`PageText`) and read aloud to every
child, so only teachers and admins can create it, by preparing a book in the AI studio
(or reading a page aloud themselves). Students and parents only ever get prepared pages;
the Reading Buddy may look at a picture of an unprepared page for one answer, never stored.
Page numbers are checked against the book's page count. A teacher can clear a page whose
words came out wrong and have it read again.

Cost control: each plan carries an AI on/off switch and a monthly request allowance
(`src/lib/plans.ts`); students and parents together may use at most 40% of it
(`src/lib/ai/budget.ts`), so teachers always have requests left. Each person is also
limited per minute (20 for staff, 6 for children and parents), a child can have one
Buddy question in flight and 30 a day, and AI request bodies are size-capped before they
are read. The owner sees this month's requests and tokens by assistant on the school page.

Data sent to Anthropic: images and text of book pages, children's questions to the
reading buddy, and per-child progress facts (reading days, books, scores, stickers,
teacher stars and comments) for reports and summaries. Children's names are replaced
with stand-ins ("Child 3", `{{CHILD}}`) before a prompt is sent and put back in the
answer (`src/lib/ai/privacy.ts`); teacher names on stickers are dropped. Never passwords,
emails or parent contact details. A child may still type a name into a Buddy question.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

// The addresses of Engineering at /studio/ (../studio/live.ts). What writes stands under /api/architect, where the operator's AI answers (ai/operator.ts WORKS); reading asks no AI.
import type { Route } from '../routes.ts';
import { archive, restore } from '../studio/archive.ts';
import { choicesOf, choose } from '../studio/choice.ts';
import { deleteForever, deleteLook } from '../projectDelete.ts';
import { answersIn, askIn, decide, proposeIn, saveCanvas, world, doing, leaveIn, talkIn } from '../studio/live.ts';

import { saveDraft, saveWords, turnEdit } from '../studio/save.ts';
import { openSession, pressSession, sessionsOf, sessionView } from '../studio/sessions.ts';
import { pressTest, startTest, testOf, testsOf } from '../studio/tests.ts';
import { keepNote } from '../studio/remember.ts';
import { turnTalk } from '../studio/talk.ts';
import { turnWords, wordsPage } from '../studio/words.ts';
import { diffOf, restoreVersion, saveVersion, versionAt } from '../studio/versions.ts';
import { compareTests, evaluationOf } from '../studio/evaluate.ts';

export const STUDIO_ROUTES: Route[] = [
  { method: 'GET', path: '/api/studio/world', company: true, latestOnly: true, needs: 'engineer.read', handle: (c, r) => world(c, r.user) },
  { method: 'POST', path: '/api/studio/canvas', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => saveCanvas(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/draft', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => saveDraft(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/about', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => saveWords(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/turn', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => turnEdit(c, r.user, r.body) },
  // which project is said by the address itself: a press that puts away or deletes never falls to another one
  { method: 'POST', path: '/api/studio/projects/:project/archive', latestOnly: true, inPath: true, onArchived: true, needs: 'workflow.edit', handle: (c, r) => archive(c, r.user) },
  { method: 'POST', path: '/api/studio/projects/:project/restore', latestOnly: true, inPath: true, onArchived: true, needs: 'workflow.edit', handle: (c, r) => restore(c, r.user) },
  { method: 'POST', path: '/api/studio/projects/:project/thread', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => turnTalk(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/projects/:project/answers', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => answersIn(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/projects/:project/note', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => keepNote(c, r.user, r.body) },
  { method: 'GET', path: '/api/studio/projects/:project/words', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c) => wordsPage(c) },
  { method: 'POST', path: '/api/studio/projects/:project/words', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => turnWords(c, r.user, r.body) },
  // a round of tests of the draft. The presses are among the addresses where the steps may ask the operator's AI (ai/operator.ts STEPS)
  { method: 'GET', path: '/api/studio/projects/:project/tests', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => testsOf(c, r.user, r.query.get('version'), r.query.get('revision')) },
  { method: 'GET', path: '/api/studio/projects/:project/tests/:run', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => testOf(c, r.params.run) },
  { method: 'POST', path: '/api/studio/projects/:project/tests', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => startTest(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/projects/:project/tests/:run', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => pressTest(c, r.user, r.params.run, r.body) },
  // saved versions, what differs between two of them, and one brought back: a proposal, which this same press of a person then applies
  { method: 'GET', path: '/api/studio/projects/:project/versions/:n', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => versionAt(c, r.params.n) },
  { method: 'GET', path: '/api/studio/projects/:project/versions-diff', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => diffOf(c, r.query.get('from') ?? undefined, r.query.get('to') ?? undefined) },
  { method: 'POST', path: '/api/studio/projects/:project/versions', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => saveVersion(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/projects/:project/versions-restore', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => restoreVersion(c, r.user, r.body) },
  { method: 'GET', path: '/api/studio/projects/:project/tests/:run/evaluation', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => evaluationOf(c, r.params.run) },
  { method: 'GET', path: '/api/studio/projects/:project/tests-compare', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => compareTests(c, r.query.get('from') ?? '', r.query.get('to') ?? '') },
  // a test session for somebody's own AI over MCP. The answer to the first POST is the only one that ever holds its key
  { method: 'GET', path: '/api/studio/projects/:project/sessions', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => sessionsOf(c, r.user) },
  { method: 'GET', path: '/api/studio/projects/:project/sessions/:session', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c, r) => sessionView(c, r.params.session) },
  { method: 'POST', path: '/api/studio/projects/:project/sessions', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => openSession(c, r.user, r.body) },
  { method: 'POST', path: '/api/studio/projects/:project/sessions/:session', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => pressSession(c, r.user, r.params.session, r.body) },
  // who answers: read for all projects of a person at once, chosen for one. A question itself names nothing of it
  { method: 'GET', path: '/api/studio/choices', company: true, latestOnly: true, needs: 'engineer.read', handle: (c, r) => choicesOf(c, r.user) },
  { method: 'POST', path: '/api/studio/projects/:project/choice', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => choose(c, r.user, r.body) },
  // the owner's alone, and never an agent's: no agent has an address of the app, and nothing one proposes is more than rows of a draft
  { method: 'GET', path: '/api/studio/projects/:project/delete', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => deleteLook(c, r.user) },
  { method: 'POST', path: '/api/studio/projects/:project/delete', latestOnly: true, inPath: true, onArchived: true, needs: 'workflow.edit', handle: (c, r) => deleteForever(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/propose', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => proposeIn(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/talk', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => talkIn(c, r.user, r.body) },
  { method: 'GET', path: '/api/studio/projects/:project/doing', latestOnly: true, inPath: true, needs: 'engineer.read', handle: (c) => doing(c) },
  { method: 'POST', path: '/api/studio/projects/:project/leave', latestOnly: true, inPath: true, needs: 'workflow.edit', handle: (c, r) => leaveIn(c, r.user) },
  { method: 'POST', path: '/api/architect/ask', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => askIn(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/decide', latestOnly: true, needs: 'workflow.edit', handle: (c, r) => decide(c, r.user, r.body) },
];

// The words of Project Brain, Skills & resources, Knowledge tests and the removal paths. Merged into words.js; a key here wins over the same key there.
export const knowledgeWords = {
  // ---------- the two things said of a run ----------
  'run.execution.running': 'Running', 'run.execution.waiting': 'Waiting', 'run.execution.complete': 'Complete', 'run.execution.incomplete': 'Incomplete', 'run.execution.cancelled': 'Cancelled', 'run.execution.expired': 'Expired', 'run.execution.failed': 'Failed to run',
  'run.execution.running.tip': 'The run is under way.', 'run.execution.waiting.tip': 'The run waits for a client or for a person.', 'run.execution.complete.tip': 'The run went through to its end. The verdict says whether the result is good.', 'run.execution.incomplete.tip': 'The run ended, and something it had to hand in is missing.', 'run.execution.cancelled.tip': 'A person ended the run before it was done.', 'run.execution.expired.tip': 'The access of the run ended before it was done.', 'run.execution.failed.tip': 'A step or the connection failed, so the run could not go on.',
  'run.verdict.pass': 'Pass', 'run.verdict.fail': 'Fail', 'run.verdict.blocked': 'Blocked', 'run.verdict.open': 'Not judged',
  'run.verdict.pass.tip': 'The result is what the case expects.', 'run.verdict.fail.tip': 'The result is not what the case expects.', 'run.verdict.blocked.tip': 'The result cannot be judged: something needed for it is missing.', 'run.verdict.open.tip': 'Nobody and nothing has judged this run.',
  'xt.v.open': 'Not judged',

  // ---------- taking something away ----------
  'rm.do.delete': 'Delete', 'rm.do.archive': 'Archive', 'rm.do.retire': 'Retire', 'rm.do.disable': 'Disable', 'rm.do.detach': 'Detach',
  'rm.ask': '{do} “{name}”?',
  'rm.free': 'Nothing refers to it.', 'rm.used': 'Referred to in:',
  'rm.then.delete': 'It is taken out for good. Undo brings it back while this page is open.', 'rm.then.delete.case': 'It leaves the newest version of the test set. Older versions of the set stay as they are.',
  'rm.then.archive': 'It stays readable and can be brought back. From now on no step, test or agent may use it; steps that hold it will say so.',
  'rm.then.retire.skill': 'It stays readable and can be brought back. From now on no step or test may use it; steps that hold it will say so.',
  'rm.then.retire.case': 'The test set gets a new version without it. The runs and the older versions stay as they are, and the case can be brought back.',
  'rm.then.retire.question': 'It is not run again. Its runs stay as they are, and it can be brought back.',
  'rm.then.disable': 'It gets a new version that checks nothing. New tests leave it out; runs that used it keep their result.',
  'rm.then.detach': 'New tests cannot choose it, and its cases use the next file set that fits. Runs that used it keep their copy.',
  'rm.kind.graphs': 'Workflow steps', 'rm.kind.agents': 'Agents', 'rm.kind.notes': 'Notes', 'rm.kind.skills': 'Skills', 'rm.kind.threads': 'Threads', 'rm.kind.tests': 'Tests', 'rm.kind.runs': 'Runs', 'rm.kind.files': 'Project files', 'rm.more': 'and {n} more', 'rm.other': '{name} (another project)',
  'rm.no.role': 'Only an owner or editor of this project can do this.', 'rm.no.record': 'A run is a record. It stays.', 'rm.no.changed': 'Something changed meanwhile. Look again.',
  'rm.record': 'A run is a record: it is never deleted.', 'rm.done.delete': '“{name}” is deleted.', 'rm.back': 'Bring back', 'rm.enable': 'Enable', 'rm.attach': 'Attach again',
  'act.rm.delete': 'Deleted “{name}”', 'act.rm.detach': 'Detached the test files “{name}”', 'act.rm.retire': 'Retired the test question {id}', 'act.rm.evaluator': 'Evaluator {name} v{v}: {what}', 'act.br.unlinked': 'Took a link out of “{name}”',
  'undo.rm.delete': 'delete “{name}”', 'undo.rm.detach': 'detach “{name}”', 'undo.rm.attach': 'attach “{name}”', 'undo.rm.retire': 'retire {id}', 'undo.rm.back': 'bring {name} back', 'undo.br.unlinked': 'take a link out of “{name}”',
  'cs.ch.retired': '{id} retired', 'cs.ch.removed': '{id} removed', 'cs.ch.back': '{id} brought back', 'ev2.ch.off': 'Disabled', 'ev2.ch.on': 'Enabled',
  'rm.done.case': '{name} left the test set. It is version {v} now.', 'rm.done.evaluator': '{name} is disabled from version {v} on.', 'rm.done.back': '{name} is back, in version {v}.',

  // ---------- Project Brain ----------
  'br.all.type': 'Type', 'br.all.tag': 'Tag', 'br.all.state': 'State',
  'br.askThis': 'Ask about this note', 'br.noMatchWhy': 'Change the search or the filters at the left.', 'br.f.approval': 'Approved', 'br.approvedBy': 'Version {v}, by {who}', 'br.unlink': 'Take out the link to {name}', 'br.unlinkTip': 'Take out this link. The words stay in the text.',
  'br.first.approved': 'A note is used only after a person approves it. Every approved version is kept.', 'br.type.knowledge': 'Workspace knowledge', 'br.company': 'workspace', 'br.ro.company': 'Workspace knowledge. Only {who} may change it.', 'res.scope.company': 'The workspace {name}', 'res.scope.platform': 'Every workspace (Agent Lab)',

  // said by the live app, where the server has its own rules
  'br.notSaved': 'Not saved yet', 'br.somebody': 'Somebody', 'br.clash': 'Not saved: {who} changed this draft after this page read it. Your words stay here until you choose.', 'br.mine': 'Save mine instead', 'br.theirs': 'From what {who} saved, to your words',
  'br.approveWhy': 'What did you change, and why?', 'br.ro.rule': 'A rule of the company. The admin decides on it.', 'br.ro.owner': 'Only the owner, {who}, approves the notes of this project.', 'sk.no.retire': 'The server cannot put a Skill away yet.',

  // ---------- Skills & resources ----------
  'sk.c.name': 'Skill and purpose', 'sk.c.state': 'Approval', 'sk.c.scope': 'Scope and owner', 'sk.level.company': 'The workspace', 'sk.sections': 'Go to section', 'sk.files': 'Inputs and files', 'sk.files.none': 'It names no input file.',

  // ---------- Runs ----------
  'rl.kind.knowledge': 'Knowledge test', 'rl.kind.brain': 'Question to the notes', 'rl.c.execution': 'Execution', 'rl.c.verdict': 'Verdict', 'rl.anyExecution': 'Any execution', 'rl.anyVerdict': 'Any verdict', 'rl.find': 'Find a run, case, question or client',
  'rec.back': 'Back to Runs', 'rec.words': 'Words that were looked for', 'rec.read': 'What was read', 'rec.found': 'What was found', 'rec.judged': 'Expected and found',

  // ---------- Testing ----------
  'ts.knowledge': 'Knowledge tests', 'rn.f.result': 'Verdict', 'rl.c.result': 'Verdict',
  'kt.h': 'Knowledge tests ({n})', 'kt.what': 'A question the approved notes must answer, with the note and the words it should lead to. Every run is a record in Runs.',
  'kt.runAll': 'Run all', 'kt.run': 'Run', 'kt.add': 'Add question', 'kt.save': 'Save question', 'kt.none': 'No knowledge tests yet', 'kt.noneWhy': 'Add a question, choose the note it should lead to, and run it after every change of the notes.',
  'kt.c.q': 'Question', 'kt.c.expected': 'Expected', 'kt.c.found': 'Found', 'kt.c.result': 'Last verdict',
  'kt.f.q': 'Question', 'kt.f.source': 'Expected source', 'kt.f.sourceHelp': 'The version approved now is the one expected.', 'kt.f.answer': 'Expected answer', 'kt.f.answerHelp': 'Optional. These words must stand in the passage that is found.', 'kt.f.by': 'Written by',
  'kt.need.q': 'Write the question.', 'kt.need.to': 'Choose what it should lead to.', 'kt.noAnswer': 'No words asked for', 'kt.last': 'Last run', 'kt.noRuns': 'Not run yet.', 'kt.gone': 'Retired questions ({n})', 'kt.retiredOn': 'Retired by {who}, {when}. Its runs stay.', 'kt.stale': 'A note changed after this run. Run it again.',
  'kt.why.asExpected': 'Found as expected.', 'kt.why.different': 'Something else was found than expected.', 'kt.why.other-version': 'The right note, in version {found} and not in version {expected}.', 'kt.why.not-first': 'The right note was found, but another one came first.', 'kt.why.answer': 'The right note was found, but the expected words do not stand in the passage.', 'kt.why.conflict': 'Two notes contradict each other. A person has to settle it first.', 'kt.why.notApproved': 'The expected note has no approved version now, so there is nothing to compare with.',
  'undo.kt.changed': 'change {id}',
  'cs.retired': 'Retired cases ({n})', 'cs.gone': 'Retired: new tests leave it out. Its runs stay.', 'tf.h': 'Test files', 'tf.c.name': 'File set', 'tf.c.files': 'Files', 'tf.c.used': 'Used by', 'tf.c.do': 'Remove', 'tf.off': 'Detached', 'tf.run': '{n} run', 'tf.runs': '{n} runs',
  'ev2.off': 'Disabled', 'ev2.offWhy': 'Disabled: new tests leave it out. Runs that used it keep their result.',
  'xt.revoke.h': 'Revoke the access of {run}?', 'xt.revoke.ask': 'The client cannot connect or hand in anything more with this token. The run and all it received stay readable, and a new token can be made.',
};

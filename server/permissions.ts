// Who may do what. The server checks this on every request; hiding a button is never the protection.
export type Role = 'user' | 'builder' | 'admin' | 'owner';

export type Action =
  | 'job.create'      // send a customer message to be drafted
  | 'job.readOwn'     // see your own jobs and decide on them
  | 'job.readAll'     // see every job, its trace and its SQL rows
  | 'job.answer'      // answer the questions back on your own job
  | 'job.send'        // mark your own approved job as sent
  | 'job.retry'       // put a job that was set aside (AI did not answer) back in line
  | 'wish.create'     // "อยากให้ทำได้มากกว่านี้": tell the engineers what you wish the app could do
  | 'engineer.read'   // plan, workflow, tests, Brain, versions
  | 'workflow.edit'   // write a new workflow version, add a test case, change the map: builders only, never the admin who releases it
  | 'try.run'         // try a version on a message; nothing is saved
  | 'review.send'     // send a tested version to the admin
  | 'review.second'   // builder, latest app: look at a version another builder of the project asks about, and approve it or send it back
  | 'review.decide'   // admin: answer a sent version (the latest app: approve, never turn on), or send it back with a reason
  | 'eval.run'        // run the test cases
  | 'version.setLive'  // go back to the version that was in use before
  | 'version.deliver'  // set a tested version live oneself: no role has it, only the owner of the project in the latest app (OWNS below)
  | 'brain.read'       // read and search (by code, no AI) the project's Brain
  | 'brain.system'     // read the shared notes on how this app works
  | 'brain.ask'        // ask the AI about Brain, practise, across every project (admin only for now)
  | 'mcp.manage'       // make and cancel keys for an AI outside the app, and see what it read
  | 'ai.manage'        // choose which AI brands the company may use, and the API money limit per day
  | 'db.read'          // owner: look into SQL: which tables, how many rows, the latest rows (read only, no job content)
  | 'owner.read'       // owner: the app's own back office (its routes are under /api/owner/)
  | 'admin.read'       // admin: the company's back office (its routes are under /api/admin/)
  | 'audit.read'       // admin: the company's log of who did what
  | 'people.manage'    // admin: add, close, change the role of, and give a temporary password to people of the company
  | 'project.manage'   // admin: make a project, change its owner, put it away and open it again
  | 'project.createOwn' // builder, latest app: make a project of their own; the admin sees it at once and can pause it
  | 'front.manage'     // admin: what the front page says, which cards are on it and in what order
  | 'quota.manage'     // admin: how much was used, and the limits of the company, a project or a person
  | 'agent.manage'     // owner: the app's own agents: take a version in, measure it, open it to companies, go back, stop it
  | 'local.allow';     // owner: say which scripts of the projects may run on this machine, and clear the folders of jobs that are over

const ALLOWED: Record<Role, Action[]> = {
  user: ['job.create', 'job.readOwn', 'job.answer', 'job.send', 'wish.create'],
  builder: ['job.create', 'job.readOwn', 'job.answer', 'job.send', 'wish.create', 'job.readAll', 'job.retry', 'engineer.read', 'workflow.edit', 'eval.run', 'try.run', 'review.send', 'brain.read', 'brain.system'],
  // no workflow.edit and no eval.run: an admin reads a builder's project, tries it, and decides; the builder changes it
  admin: ['job.create', 'job.readOwn', 'job.answer', 'job.send', 'wish.create', 'job.readAll', 'job.retry', 'engineer.read', 'try.run', 'review.decide', 'version.setLive', 'brain.read', 'brain.system', 'brain.ask', 'mcp.manage', 'ai.manage', 'admin.read', 'audit.read', 'people.manage', 'project.manage', 'front.manage', 'quota.manage'],
  // the owner runs the app: no project, no company, no people or work; only the app's own pages
  owner: ['owner.read', 'db.read', 'local.allow', 'agent.manage'],
};

// What the owner of a project (the workflow owner) may do in it beside their builder's role: they look after it until it is in people's hands.
// Only in the latest app, and only in their own project: access.ts actionsIn decides, nothing else reads this.
export const OWNS: Action[] = ['version.deliver', 'version.setLive'];
// What every builder may do beside the table below, in the latest app only: they have a back office of their own, with ถาม Brain (limited to the
// projects they are in: brainScope.ts askingFor), the versions other builders ask them to look at (reviews.ts), and projects they make themselves (projectAdmin.ts).
export const BUILDER_LATEST: Action[] = ['brain.ask', 'review.second', 'project.createOwn'];

export const ROLE_NAMES: Record<Role, string> = {
  user: 'ผู้ใช้',
  builder: 'ผู้สร้าง',
  admin: 'ผู้ดูแล',
  owner: 'เจ้าของแอป',
};

export function can(role: Role, action: Action): boolean {
  return ALLOWED[role]?.includes(action) ?? false;
}

export function actionsOf(role: Role): Action[] {
  return [...(ALLOWED[role] ?? [])];
}

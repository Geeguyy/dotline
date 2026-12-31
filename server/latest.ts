// Starts dotline: npm start, or double-click "เปิด dotline.command"  (http://127.0.0.1:8983)
// The newest page for each topic, and every function that works in the older app on 8982. What it keeps is its own (config.ts loadLatestConfig).
import path from 'node:path';
import { startApp } from './app.ts';
import { endAll } from './local/lane.ts';
import { seedLatest, loadLatestConfig } from './config.ts';
import { secretFile, setupOpen, setupWords } from './setup.ts';

// only when it is the file that was started: whoever imports it (a test, a tool) starts nothing and makes no folder
if (import.meta.main) {
  const config = loadLatestConfig();
  console.log(`Your projects are in ${config.projectsDir}`); // said before anything is made there
  seedLatest(config);
  const { url, context } = await startApp(config);
  console.log(`dotline is open at ${url}`);
  console.log(`Your data is in ${path.resolve(config.dataDir)}`);
  if (setupOpen(context)) console.log(setupWords(url, secretFile(config)));
  // closed by hand: a script of the machine does not go on without the app; its job does, at the next start
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(name, () => { endAll(); process.exit(0); });
}

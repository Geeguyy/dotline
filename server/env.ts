// The settings a person gives in the environment or in .env: DOTLINE_<name>. The app had another name before, and a setting under that name still counts
// where the new one is not given: what somebody wrote down once goes on working. This is the one place that knows both.
const NOW = 'DOTLINE_', BEFORE = 'TOUCHSTONE_';
export const setting = (name: string): string | undefined => process.env[`${NOW}${name}`] ?? process.env[`${BEFORE}${name}`];
/** what a script of a project is given, under both names: a script that was written before reads the older one */
export const forScript = (name: string, value: string): Record<string, string> => ({ [`${NOW}${name}`]: value, [`${BEFORE}${name}`]: value });

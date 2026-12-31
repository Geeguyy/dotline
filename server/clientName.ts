// Who an AI outside is called: the name it announced itself by and the name of its connection. Nothing is made up: when neither is known, that is what is said.
export const UNKNOWN_CLIENT = 'External AI (unknown client)';
const NAMELESS = /^\s*(?:ไม่บอกชื่อ.*)?\s*$/; // what rows from before P1-B hold for a client that said nothing
/** what a client said of itself, or '' */
export const saidBy = (client: unknown, version: unknown = ''): string => { const c = String(client ?? '').trim(); return NAMELESS.test(c) ? '' : [c, String(version ?? '').trim()].filter(Boolean).join(' '); };
/** connection: the name of the key. A client of the same name is not said twice */
export function clientName(client: unknown, version: unknown, connection: string | null = null): string {
  const said = saidBy(client, version), key = String(connection ?? '').trim(); if (!said) return key || UNKNOWN_CLIENT;
  return key && key !== String(client).trim() && !said.startsWith(key) ? `${key} (${said})` : said;
}
/** a name as an older row holds it, for a page. null stays null: the app itself did it */
export const seenAs = <T extends string | null | undefined>(via: T): T | string => (typeof via === 'string' && NAMELESS.test(via) ? UNKNOWN_CLIENT : via);

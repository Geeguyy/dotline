// Masks customer phone numbers and addresses before a message is stored, shown or sent to an AI: the rule itself is piiRule.js.
import { mask } from './piiRule.js';

export { ADDRESS_MASK, PHONE_MASK } from './piiRule.js';
export const maskPersonalInfo = (text: string): { text: string; count: number } => mask(text);

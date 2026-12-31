// The sample Skill of the live app, for a person who has none at hand. Words only: it names no file and needs no tool, so a workflow made from it can be tested right away.
export const sampleSkillName = 'customer-request-reply/SKILL.md';

export const sampleSkill = `---
name: customer-request-reply
description: Read a customer's request, decide what kind it is, and draft a short, polite reply that promises nothing.
---

# Customer request reply

Use this skill when a customer writes in and a member of the team wants a reply to start from.

## Inputs
- The customer's message.
- The order details, if the customer gave any.

## Rules
- Never promise a refund, a discount or a delivery date.
- Always answer in the language of the customer.
- Do not ask for a password or a card number.
- Keep the reply under 700 characters.
- You must send every reply to a person for approval before it goes to the customer.

## Steps
1. Read the message and say in one word what kind it is: question, complaint or return.
2. Note what is missing to answer it, such as the order number.
3. Draft the reply: thank the customer, answer what can be answered, and ask only for what is missing.
4. Check the reply against the rules.
5. Ask a person to approve the reply.

## Output
The kind of request and the reply, ready to be sent once it is approved.
`;

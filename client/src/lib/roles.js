// What each role is called and may do. The server enforces it (server/src/app.js and utils/roles.js).
export const ROLES = {
  owner: { label: 'Owner', color: 'indigo', can: 'Can do everything, and is the only one who can add, change or remove admins.' },
  admin: { label: 'Admin', color: 'blue', can: 'Sets up bots, knowledge, actions and AI providers. Invites and removes agents. Also answers chats.' },
  agent: { label: 'Agent', color: 'gray', can: "Answers chats in the Inbox, with the AI's help. Can't open bots or AI providers." },
};

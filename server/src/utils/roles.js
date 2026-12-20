// Who may manage whom: people manage only roles below their own.
// The owner manages admins and agents, admins manage agents, and agents manage nobody.
const RANK = { agent: 1, admin: 2, owner: 3 };

export const outranks = (role, otherRole) => RANK[role] > RANK[otherRole];

/** The roles someone can give to other people, e.g. owner → ['admin', 'agent']. */
export const rolesBelow = (role) => ['admin', 'agent'].filter((other) => outranks(role, other));

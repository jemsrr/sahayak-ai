// The people in a workspace: /api/team. Everyone sees who is on the team.
// Owners and admins invite, change and remove people below their own role (utils/roles.js).
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { Conversation } from '../models/Conversation.js';
import { Invite } from '../models/Invite.js';
import { User } from '../models/User.js';
import { endSessions } from '../services/sessions.js';
import { disconnectUser, emitToOrg } from '../sockets/index.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import { outranks, rolesBelow } from '../utils/roles.js';
import { createSignedToken } from '../utils/signedToken.js';
import { validateBody } from '../utils/validate.js';

const router = Router();
const INVITE_DAYS = 7;
const MAX_PEOPLE = 50; // members and open invites together

async function teamResponse({ org, role }) {
  const grants = rolesBelow(role);
  const [members, invites] = await Promise.all([
    User.find({ org }).sort({ createdAt: 1 }).lean(),
    grants.length ? Invite.find({ org, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean() : [],
  ]);
  return {
    members: members.map((m) => ({
      id: String(m._id),
      name: m.name,
      email: m.email,
      role: m.role,
      lastActiveAt: m.lastActiveAt || null,
      canManage: outranks(role, m.role),
    })),
    // Whoever has a link can use it, so admins don't get the links of other admins' invites.
    invites: invites.map((i) => ({
      id: String(i._id),
      email: i.email,
      role: i.role,
      expiresAt: i.expiresAt,
      token: grants.includes(i.role) ? createSignedToken('invite', i._id) : null,
    })),
    grants, // the roles this person can give to others
  };
}

async function sendTeam(req, res, status = 200) {
  emitToOrg(req.user.org, 'team:updated', {});
  res.status(status).json(await teamResponse(req.user));
}

/** Finds a teammate or an invite that this person is allowed to manage. */
async function findManaged(Model, req, label) {
  const { id } = req.params;
  const found = mongoose.isValidObjectId(id) && (await Model.findOne({ _id: id, org: req.user.org }));
  if (!found) throw notFound(`${label} not found.`);
  if (String(found._id) === String(req.user.id)) throw forbidden("You can't change your own role or remove yourself.");
  if (!outranks(req.user.role, found.role)) {
    throw forbidden(found.role === 'owner' ? "The owner can't be changed or removed." : 'Only the owner can manage admins.');
  }
  return found;
}

function assertCanGrant(user, role) {
  if (!outranks(user.role, role)) throw forbidden('Only the owner can make someone an admin.');
}

const roleField = z.enum(['admin', 'agent']);

router.get('/', async (req, res) => {
  res.json(await teamResponse(req.user));
});

router.use(requireRole('owner', 'admin')); // agents can only look

router.post(
  '/invites',
  validateBody(z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email').max(120), role: roleField })),
  async (req, res) => {
    const { email, role } = req.body;
    const { org } = req.user;
    assertCanGrant(req.user, role);

    const account = await User.findOne({ email }).select('org').lean();
    if (account) {
      throw conflict(String(account.org) === String(org) ? 'This person is already on your team.' : 'This email already has its own Sahayak account. Use another email address.');
    }
    const open = await Invite.findOne({ org, email }).lean();
    if (open && !outranks(req.user.role, open.role)) throw forbidden('The owner has already invited this person as an admin.');
    const [members, invites] = await Promise.all([User.countDocuments({ org }), Invite.countDocuments({ org })]);
    if (!open && members + invites >= MAX_PEOPLE) throw badRequest(`A workspace can have up to ${MAX_PEOPLE} people, including open invites.`);

    if (open) await Invite.deleteOne({ _id: open._id }); // inviting someone again replaces the old link
    await Invite.create({ org, email, role, invitedBy: req.user.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000) });
    await sendTeam(req, res, 201);
  },
);

router.delete('/invites/:id', async (req, res) => {
  const invite = await findManaged(Invite, req, 'Invite');
  await invite.deleteOne();
  await sendTeam(req, res);
});

router.patch('/members/:id', validateBody(z.object({ role: roleField })), async (req, res) => {
  const member = await findManaged(User, req, 'Teammate');
  assertCanGrant(req.user, req.body.role);
  if (member.role !== req.body.role) {
    member.role = req.body.role;
    await member.save();
    if (member.role === 'agent') await Invite.deleteMany({ org: member.org, invitedBy: member._id }); // agents can't invite people
    disconnectUser(member._id); // their dashboard reconnects with the new role
  }
  await sendTeam(req, res);
});

// Removing someone deletes their login. Their replies stay in the chats, with their name.
router.delete('/members/:id', async (req, res) => {
  const member = await findManaged(User, req, 'Teammate');
  await member.deleteOne();
  await Promise.all([
    endSessions({ user: member._id }), // signs them out everywhere, right away
    Invite.deleteMany({ org: member.org, invitedBy: member._id }),
    Conversation.updateMany({ org: member.org, assignedTo: member._id }, { $unset: { assignedTo: 1 } }),
  ]);
  await sendTeam(req, res);
});

export default router;

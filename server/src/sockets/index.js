// Real-time layer (Socket.IO).
//  - Default namespace "/":  dashboard users, authenticated with their access token, joined to the rooms
//    org:<orgId>, user:<userId> and session:<sessionId>
//  - Namespace "/widget":    website visitors, authenticated with conversation id + token, joined to conv:<id>
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { authenticate } from '../middleware/auth.js';
import { Conversation } from '../models/Conversation.js';
import { sha256 } from '../utils/crypto.js';

let io = null;

export function initSockets(httpServer) {
  io = new Server(httpServer, { cors: { origin: '*' } });

  io.use(async (socket, next) => {
    socket.data.user = await authenticate(socket.handshake.auth?.token).catch(() => null);
    next(socket.data.user ? undefined : new Error('unauthorized'));
  });
  io.on('connection', (socket) => {
    const { org, id, sessionId } = socket.data.user;
    socket.join([`org:${org}`, `user:${id}`, `session:${sessionId}`]);
  });

  const widget = io.of('/widget');
  widget.use(async (socket, next) => {
    try {
      const { conversationId, token } = socket.handshake.auth || {};
      if (!mongoose.isValidObjectId(conversationId) || !token) return next(new Error('unauthorized'));
      const conversation = await Conversation.findById(conversationId).select('+tokenHash').lean();
      if (!conversation || conversation.tokenHash !== sha256(token)) return next(new Error('unauthorized'));
      socket.data.conversationId = String(conversation._id);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  widget.on('connection', (socket) => socket.join(`conv:${socket.data.conversationId}`));

  return io;
}

export function emitToOrg(orgId, event, payload) {
  io?.to(`org:${orgId}`).emit(event, payload);
}

export function emitToUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}

// After a disconnect the dashboard checks its session again (client/src/lib/socket.js): it signs out if the
// session has ended, and otherwise reconnects with the user's current role.
export const disconnectSession = (sessionId) => io?.in(`session:${sessionId}`).disconnectSockets(true);
export const disconnectUser = (userId) => io?.in(`user:${userId}`).disconnectSockets(true);

export function emitToVisitor(conversationId, event, payload) {
  io?.of('/widget').to(`conv:${conversationId}`).emit(event, payload);
}

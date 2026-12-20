// Real-time layer (Socket.IO).
//  - Default namespace "/":  dashboard users, authenticated with their JWT, joined to room org:<orgId>
//  - Namespace "/widget":    website visitors, authenticated with conversation id + token, joined to conv:<id>
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { sha256 } from '../utils/crypto.js';

let io = null;

export function initSockets(httpServer) {
  io = new Server(httpServer, { cors: { origin: '*' } });

  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token || '', env.jwtSecret);
      const user = await User.findById(payload.sub).select('org role name').lean();
      if (!user) return next(new Error('unauthorized'));
      socket.data.user = { id: String(user._id), org: String(user.org), name: user.name };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => socket.join(`org:${socket.data.user.org}`));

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

export function emitToVisitor(conversationId, event, payload) {
  io?.of('/widget').to(`conv:${conversationId}`).emit(event, payload);
}

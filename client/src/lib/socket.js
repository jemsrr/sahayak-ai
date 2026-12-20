import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { API_URL, getToken, renewSession } from './api.js';

const RETRY_MS = 5000;
let socket = null;

function connect() {
  const s = io(API_URL, {
    // Asked again for every connection, so a tab that was open for hours doesn't reconnect with an old token.
    auth: (send) => getToken().then((token) => send({ token }), () => send({})),
    transports: ['websocket', 'polling'],
  });
  // Socket.IO reconnects by itself after network problems, but not when the server refuses or closes the connection.
  // The server does that when a session ends or a role changes. Renewing the session tells which: it signs this
  // tab out, or brings the new role.
  const resume = () => {
    if (socket !== s) return; // signed out in the meantime
    renewSession().then(
      () => socket === s && s.connect(),
      (err) => err.status !== 401 && setTimeout(resume, RETRY_MS),
    );
  };
  s.on('disconnect', (reason) => reason === 'io server disconnect' && resume());
  s.on('connect_error', () => s.active || setTimeout(resume, RETRY_MS));
  return s;
}

export function getSocket() {
  socket ??= connect();
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

/** Subscribes to a realtime event for the lifetime of the component (latest handler always used). */
export function useSocketEvent(event, handler) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });
  useEffect(() => {
    const s = getSocket();
    const listener = (payload) => handlerRef.current(payload);
    s.on(event, listener);
    return () => s.off(event, listener);
  }, [event]);
}

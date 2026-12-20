import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { API_URL, tokenStore } from './api.js';

let socket = null;

export function getSocket() {
  const token = tokenStore.get();
  if (!token) return null;
  if (!socket) socket = io(API_URL, { auth: { token }, transports: ['websocket', 'polling'] });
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
    if (!s) return undefined;
    const listener = (payload) => handlerRef.current(payload);
    s.on(event, listener);
    return () => s.off(event, listener);
  }, [event]);
}

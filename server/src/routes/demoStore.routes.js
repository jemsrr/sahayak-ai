// A made-up shop API, so AI actions can be tried without having an API of your own.
// Fake data only: every order belongs to demo@example.com.
import { Router } from 'express';

const router = Router();
const DAY = 24 * 60 * 60_000;
const CANCELLED_FOR_MS = 10 * 60_000; // cancelled demo orders reset after 10 minutes, for the next person
const EMAIL = 'demo@example.com';

const ORDERS = {
  1042: { status: 'shipped', items: ['Wireless earbuds'], total: '₹2,499', carrier: 'Demo Express', arrivesInDays: 2 },
  1043: { status: 'processing', items: ['Ceramic mug', 'Notebook'], total: '₹898', arrivesInDays: 5 },
  1044: { status: 'delivered', items: ['Canvas backpack'], total: '₹1,799', carrier: 'Demo Express', arrivesInDays: -3 },
};
const cancelled = new Map(); // order number -> time

const isCancelled = (number) => Date.now() - (cancelled.get(number) || 0) < CANCELLED_FOR_MS;
const dateIn = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

/** The order, but only when the email matches: like a real API, this checks who is asking. */
function findOrder(req, res, email) {
  const number = req.params.number.replace(/^#/, '');
  const order = Object.hasOwn(ORDERS, number) && String(email || '').trim().toLowerCase() === EMAIL ? ORDERS[number] : null;
  if (!order) res.status(404).json({ error: 'No order matches that order number and email address.' });
  return order && { number, ...order };
}

router.get('/orders/:number', (req, res) => {
  const order = findOrder(req, res, req.query.email);
  if (!order) return;
  const { number, arrivesInDays, ...details } = order;
  if (isCancelled(number)) {
    res.json({ order: number, status: 'cancelled', items: details.items, total: details.total });
    return;
  }
  res.json({ order: number, ...details, [arrivesInDays < 0 ? 'deliveredOn' : 'expectedDelivery']: dateIn(arrivesInDays) });
});

router.post('/orders/:number/cancel', (req, res) => {
  const order = findOrder(req, res, req.body?.email);
  if (!order) return;
  if (isCancelled(order.number)) {
    res.status(409).json({ error: `Order ${order.number} is already cancelled.` });
  } else if (order.status !== 'processing') {
    res.status(409).json({ error: `Order ${order.number} is already ${order.status}, so it can no longer be cancelled.` });
  } else {
    cancelled.set(order.number, Date.now());
    res.json({ order: order.number, status: 'cancelled', refund: `${order.total} goes back to the original payment method.` });
  }
});

export default router;

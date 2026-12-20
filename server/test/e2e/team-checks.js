// End-to-end checks for sign-in sessions, team invites, roles and shared chats. Called by run.js.
import http from 'node:http';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';

// The Socket.IO client that the dashboard uses, so live updates are tested the way the dashboard gets them.
const { io } = createRequire(new URL('../../../client/package.json', import.meta.url))('socket.io-client');

const PASSWORD = 'password123';
const post = (body) => ({ method: 'POST', body });

/** Calls check() until it returns something, for at most 3 seconds. */
async function until(check) {
  for (let i = 0; i < 150; i += 1) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return null;
}

/** @param {{ API: string, mongoUri: string, botId: string, owner: { email: string, password: string }, ok: Function, section: Function }} run */
export async function checkTeam({ API, mongoUri, botId, owner, ok, section }) {
  const db = await mongoose.createConnection(mongoUri).asPromise();
  const sockets = [];
  let browsers = 0;

  /** Acts like one person's browser: keeps the session cookie and the access token, and has its own IP address. */
  function openBrowser() {
    browsers += 1;
    const ip = `198.51.100.${browsers}`;
    const browser = { token: '', cookie: '', events: [] };
    browser.call = async (urlPath, { method = 'GET', body, headers } = {}) => {
      const res = await fetch(API + urlPath, {
        method,
        headers: {
          'X-Forwarded-For': ip,
          ...(browser.token && { Authorization: `Bearer ${browser.token}` }),
          ...(browser.cookie && { Cookie: browser.cookie }),
          ...(body && { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body && JSON.stringify(body),
      });
      const data = res.status === 204 ? null : await res.json();
      const [setCookie] = res.headers.getSetCookie();
      if (setCookie) browser.cookie = setCookie.split(';')[0];
      if (data?.user) Object.assign(browser, { token: data.token || browser.token, id: data.user.id });
      return { status: res.status, data, setCookie, cookie: setCookie?.split(';')[0], headers: res.headers };
    };
    browser.signIn = (headers) => browser.call('/auth/login', { ...post(owner), headers });
    browser.refresh = () => browser.call('/auth/refresh', { method: 'POST' });
    /** Opens the live connection and remembers what arrives. */
    browser.goLive = async () => {
      const socket = io(new URL(API).origin, { auth: { token: browser.token }, transports: ['websocket'], forceNew: true });
      sockets.push(socket);
      Object.assign(browser, { events: [], closedBecause: null });
      socket.onAny((event, payload) => browser.events.push({ event, ...payload }));
      socket.on('disconnect', (reason) => (browser.closedBecause = reason));
      await new Promise((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('connect_error', reject);
      });
    };
    return browser;
  }

  try {
    section('sign-in sessions');
    const laptop = openBrowser();
    let r = await laptop.signIn();
    ok(r.status === 200 && r.data.expiresIn === 900, 'signing in gives an access token for 15 minutes');
    ok(
      /HttpOnly/.test(r.setCookie) && /SameSite=Strict/.test(r.setCookie) && /Path=\/api\/auth;/.test(r.setCookie) && !JSON.stringify(r.data).includes(r.cookie.split('=')[1]),
      "the 30-day sign-in is in a cookie that scripts can't read and that only goes to the sign-in endpoints",
    );
    r = await openBrowser().signIn({ 'Sec-Fetch-Site': 'cross-site' });
    ok(/SameSite=None/.test(r.setCookie) && /Secure/.test(r.setCookie) && /Partitioned/.test(r.setCookie), 'a dashboard on another domain gets a cookie that works there');
    r = await openBrowser().refresh();
    ok(r.status === 204, 'opening the dashboard without being signed in is not an error');

    const firstCookie = laptop.cookie;
    const tabs = await Promise.all([laptop.refresh(), laptop.refresh(), laptop.refresh()]);
    ok(tabs.every((t) => t.status === 200 && t.cookie === tabs[0].cookie) && tabs[0].cookie !== firstCookie, 'three tabs renew at the same moment and get the same new cookie');
    ok((await laptop.call('/auth/me')).data.user.email === owner.email, 'the renewed access token works');

    const sessionId = new mongoose.Types.ObjectId(firstCookie.split(/[=.]/)[1]);
    await db.collection('sessions').updateOne({ _id: sessionId }, { $set: { renewedAt: new Date(Date.now() - 120_000) } });
    const thief = openBrowser();
    thief.cookie = firstCookie;
    r = await thief.refresh();
    ok(r.status === 401 && !r.setCookie, `an old copy of the cookie is refused (${r.data.error})`);
    ok((await laptop.call('/auth/me')).status === 401 && (await laptop.refresh()).status === 401, 'and ends that session, since nobody can tell which copy is the real one');

    await laptop.signIn();
    const beforeSignOut = laptop.cookie;
    r = await laptop.call('/auth/logout', { method: 'POST' });
    const afterSignOut = (await laptop.call('/auth/me')).status;
    laptop.cookie = beforeSignOut;
    ok(r.status === 204 && afterSignOut === 401 && (await laptop.refresh()).status === 401, 'signing out ends the access token and the cookie on the server too');

    const phone = openBrowser();
    await Promise.all([laptop.signIn(), phone.signIn()]);
    await phone.goLive();
    r = await laptop.call('/auth/logout-all', { method: 'POST' });
    ok(r.status === 204 && (await phone.call('/auth/me')).status === 401 && (await phone.refresh()).status === 401, '"Sign out on all devices" signs out the other device');
    ok((await until(() => phone.closedBecause)) === 'io server disconnect', 'and closes its live connection');

    section('which websites can sign in');
    r = await openBrowser().signIn({ Origin: 'https://evil.test' });
    ok(r.status === 403 && !r.setCookie && !r.headers.get('access-control-allow-origin'), `other websites can't (${r.data.error})`);
    const preflight = (urlPath, origin) => fetch(API + urlPath, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
    let { headers } = await preflight('/auth/login', 'http://localhost:5173');
    ok(headers.get('access-control-allow-origin') === 'http://localhost:5173' && headers.get('access-control-allow-credentials') === 'true', 'the dashboard can');
    ({ headers } = await preflight(`/widget/bots/${botId}/conversations`, 'https://customer.test'));
    ok(headers.get('access-control-allow-origin') === '*' && !headers.get('access-control-allow-credentials'), 'the chat widget still works on every website');
    const status = await new Promise((resolve, reject) => {
      const hosted = { Host: 'support.example.test', Origin: 'https://support.example.test' };
      http.request(`${API}/auth/refresh`, { method: 'POST', headers: hosted }, (res) => resolve(res.resume().statusCode)).on('error', reject).end();
    });
    ok(status === 204, 'a dashboard served by this server works on any domain name');

    section('team: invite links');
    const boss = openBrowser();
    await boss.signIn();
    r = await boss.call('/team');
    ok(r.data.members.length === 1 && r.data.members[0].role === 'owner' && r.data.invites.length === 0, 'at first the owner is alone');

    const invite = (browser, email, role) => browser.call('/team/invites', post({ email, role }));
    const tokenOf = (response, email) => response.data.invites.find((i) => i.email === email)?.token;
    const lookup = (token) => openBrowser().call('/auth/invites/lookup', post({ token }));
    const accept = (browser, token, name) => browser.call('/auth/invites/accept', post({ token, name, password: PASSWORD }));

    r = await invite(boss, ' Asha@Team.Test ', 'admin');
    const ashaLink = tokenOf(r, 'asha@team.test');
    ok(r.status === 201 && ashaLink, 'the owner invites an admin');
    r = await lookup(ashaLink);
    ok(JSON.stringify(r.data) === JSON.stringify({ orgName: 'Acme Inc', email: 'asha@team.test', role: 'admin', invitedBy: 'Test Owner' }), 'the link shows who invites whom, and nothing else');
    r = await lookup(ashaLink.replace('.0.', '.1.'));
    ok(r.status === 404, `a changed link is refused (${r.data.error})`);
    const asha = openBrowser();
    const attempts = await Promise.all([accept(asha, ashaLink, 'Asha'), accept(openBrowser(), ashaLink, 'Somebody else')]);
    ok(attempts.map((a) => a.status).sort().join() === '201,404', 'used twice at the same moment, the link works once');
    if (attempts[0].status !== 201) throw new Error('The test expects the first request to win.');
    r = await asha.call('/team');
    ok(r.data.members.length === 2 && r.data.invites.length === 0 && r.data.grants.join() === 'agent', 'the new admin is signed in, and may add agents');

    r = await invite(asha, 'mina@team.test', 'admin');
    ok(r.status === 403, `an admin can't create admins (${r.data.error})`);
    const oldLink = tokenOf(await invite(asha, 'mina@team.test', 'agent'), 'mina@team.test');
    const minaLink = tokenOf(await invite(boss, 'mina@team.test', 'agent'), 'mina@team.test');
    ok((await lookup(oldLink)).status === 404 && (await lookup(minaLink)).status === 200, 'inviting someone again replaces the old link');

    const second = (await invite(boss, 'second@team.test', 'admin')).data.invites.find((i) => i.email === 'second@team.test');
    r = await asha.call('/team');
    ok(second.token && r.data.invites.find((i) => i.id === second.id).token === null, "an admin sees that another admin is invited, but doesn't get the link");
    const tries = [await invite(asha, 'second@team.test', 'agent'), await asha.call(`/team/invites/${second.id}`, { method: 'DELETE' })];
    ok(tries.every((t) => t.status === 403), 'and can neither replace nor cancel that invite');
    r = await boss.call(`/team/invites/${second.id}`, { method: 'DELETE' });
    ok(r.status === 200 && (await lookup(second.token)).status === 404, 'a cancelled link stops working');

    const lateLink = tokenOf(await invite(boss, 'late@team.test', 'agent'), 'late@team.test');
    const stranger = openBrowser();
    await stranger.call('/auth/register', post({ name: 'Late', email: 'late@team.test', password: PASSWORD, orgName: 'Elsewhere' }));
    r = await lookup(lateLink);
    ok(r.status === 409, `someone who already has an account is told so (${r.data.error})`);
    tries.splice(0, 2, await invite(boss, 'late@team.test', 'agent'), await invite(boss, 'asha@team.test', 'agent'));
    ok(tries.every((t) => t.status === 409), `and can't be invited (${tries.map((t) => t.data.error).join(' / ')})`);

    section('team: roles');
    const mina = openBrowser();
    r = await accept(mina, minaLink, 'Mina');
    ok(r.status === 201 && r.data.user.role === 'agent', 'an agent joins');
    const statuses = (paths) => Promise.all(paths.map(async (p) => (await mina.call(p)).status));
    ok((await statuses(['/team', '/conversations', '/conversations/counts', '/analytics/overview'])).every((s) => s === 200), 'agents can use the inbox, the overview and the team page');
    const managerPages = ['/bots', `/bots/${botId}`, `/bots/${botId}/knowledge`, `/bots/${botId}/actions`, `/bots/${botId}/insights/gaps`, '/settings/ai'];
    ok((await statuses(managerPages)).every((s) => s === 403), "agents can't open bots, knowledge, actions or AI providers");
    r = await mina.call('/team');
    ok(r.data.grants.length === 0 && r.data.invites.length === 0 && r.data.members.every((m) => !m.canManage) && (await invite(mina, 'x@team.test', 'agent')).status === 403, "agents can't change the team");

    const setRole = (browser, id, role) => browser.call(`/team/members/${id}`, { method: 'PATCH', body: { role } });
    const remove = (browser, id) => browser.call(`/team/members/${id}`, { method: 'DELETE' });
    const refused = [await setRole(asha, mina.id, 'admin'), await remove(asha, boss.id), await remove(asha, asha.id), await setRole(boss, boss.id, 'agent')];
    ok(refused.every((t) => t.status === 403), `nobody can manage people of their own rank or above (${[...new Set(refused.map((t) => t.data.error))].join(' / ')})`);
    ok((await remove(stranger, mina.id)).status === 404, 'another workspace cannot touch the team');

    await mina.goLive();
    await setRole(boss, mina.id, 'admin');
    ok((await mina.call('/bots')).status === 200 && (await until(() => mina.closedBecause)) === 'io server disconnect', 'a new role counts at once, and the live connection starts again with it');
    await invite(mina, 'friend@team.test', 'agent');
    r = await setRole(boss, mina.id, 'agent');
    ok((await mina.call('/bots')).status === 403 && !r.data.invites.some((i) => i.email === 'friend@team.test'), "a former admin loses access, and their invites don't work any more");

    section('sharing the inbox');
    const visitor = openBrowser();
    r = await visitor.call(`/widget/bots/${botId}/conversations`, post({ visitorId: 'v_team' }));
    const chat = `/conversations/${r.data.conversation.id}`;
    await visitor.call(`/widget${chat}/handoff`, { method: 'POST', headers: { 'X-Conversation-Token': r.data.token } });
    r = await boss.call('/conversations/counts');
    ok(r.data.human === 1 && r.data.unassigned === 1 && r.data.mine === 0, 'a chat that needs a human belongs to nobody at first');

    await Promise.all([boss.goLive(), mina.goLive()]);
    const assign = (browser, userId) => browser.call(`${chat}/assignee`, { method: 'PUT', body: { userId } });
    const assignee = async () => (await boss.call(chat)).data.conversation.assignedTo?.name || null;
    r = await assign(asha, mina.id);
    ok(r.data.conversation.assignedTo.name === 'Mina', 'a teammate gets the chat');
    const news = await until(() => mina.events.find((e) => e.event === 'conversation:assigned'));
    ok(news?.by === 'Asha' && chat.endsWith(news.conversation.id), 'and hears about it at once');
    const [hers, his, nobodys, counts] = await Promise.all([
      mina.call('/conversations?assigned=me'),
      boss.call('/conversations?assigned=me'),
      boss.call('/conversations?assigned=nobody'),
      mina.call('/conversations/counts'),
    ]);
    ok(hers.data.total === 1 && his.data.total === 0 && nobodys.data.total === 0 && counts.data.mine === 1 && counts.data.unassigned === 0, '"Mine" and "Unassigned" list the right chats');
    r = await assign(asha, stranger.id);
    ok(r.status === 400, `only teammates can get a chat (${r.data.error})`);
    r = await assign(asha, null);
    ok(r.data.conversation.assignedTo === null, 'a chat can go back to nobody');
    await until(() => boss.events.filter((e) => e.event === 'conversation:updated').at(-1)?.conversation.assignedTo === null);
    ok(boss.events.some((e) => e.conversation?.assignedTo?.name === 'Mina') && !boss.events.some((e) => e.event === 'conversation:assigned'), 'everyone sees the change, and only the assignee is notified');

    await mina.call(`${chat}/messages`, post({ content: 'Hello, I can help you.' }));
    const afterReply = await assignee();
    await boss.call(`${chat}/messages`, post({ content: 'Me too.' }));
    ok(afterReply === 'Mina' && (await assignee()) === 'Mina', 'the first to answer an unassigned chat keeps it');
    await mina.call(chat, { method: 'PATCH', body: { status: 'ai' } });
    r = await assign(asha, mina.id);
    ok((await assignee()) === null && r.status === 409, `handed back to the AI, the chat belongs to nobody (${r.data.error})`);
    r = await asha.call(chat, { method: 'PATCH', body: { status: 'human' } });
    ok(r.data.conversation.assignedTo.name === 'Asha', 'taking a chat over makes it yours');
    ok((await mina.call(chat, { method: 'DELETE' })).status === 403, "agents can't delete chats");

    section('removing a teammate');
    await assign(boss, mina.id);
    r = await remove(asha, mina.id);
    ok(r.status === 200 && r.data.members.map((m) => m.name).join() === 'Test Owner,Asha', 'an admin removes an agent');
    ok((await mina.call('/conversations')).status === 401 && (await mina.refresh()).status === 401, 'who is signed out at once');
    ok((await until(() => mina.closedBecause)) === 'io server disconnect', 'and gets no more live updates');
    r = await openBrowser().call('/auth/login', post({ email: 'mina@team.test', password: PASSWORD }));
    ok(r.status === 401, "and can't sign in again");
    r = await boss.call(chat);
    ok(r.data.conversation.assignedTo === null && r.data.messages.some((m) => m.agentName === 'Mina'), 'their chats are free for others, and their replies keep their name');
    r = await invite(asha, 'mina@team.test', 'agent');
    ok(r.status === 201, 'they can be invited again');
  } finally {
    for (const socket of sockets) socket.disconnect();
    await db.close();
  }
}

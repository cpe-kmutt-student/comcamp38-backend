import { startApp } from './helpers';

describe('Role switch (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof startApp>>;
  const saved = { ...process.env };

  beforeAll(async () => {
    ctx = await startApp();
  });

  afterEach(() => {
    for (const key of ['ENABLE_ROLE_SWITCH', 'FRONTEND_URL']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  afterAll(() => ctx.stop());

  it('is off by default', async () => {
    delete process.env.ENABLE_ROLE_SWITCH;
    const { agent } = await ctx.login('off');
    await agent.get('/api/users/role-switch').expect(200, { enabled: false });
    await agent.put('/api/users/me/role').send({ role: 'admin' }).expect(404);
    await agent.get('/api/staff/accounts').expect(403);
  });

  it('changes only the caller, and takes effect at once', async () => {
    process.env.ENABLE_ROLE_SWITCH = 'true';
    const { agent } = await ctx.login('on');
    const other = await ctx.login('other');
    await agent.get('/api/users/role-switch').expect(200, { enabled: true });
    for (const role of ['staff', 'academic', 'regis', 'admin']) {
      await agent.put('/api/users/me/role').send({ role }).expect(200);
      await agent.get('/api/staff/stats').expect(200);
      await agent.get('/api/staff/accounts').expect(role === 'admin' ? 200 : 403);
    }
    await agent.put('/api/users/me/role').send({ role: 'user' }).expect(200);
    await agent.get('/api/staff/stats').expect(403);
    const me = await other.agent.get('/api/users/me').expect(200);
    expect(me.body.role).toBe('user');
  });

  it('rejects unknown roles, extra fields and anonymous callers', async () => {
    process.env.ENABLE_ROLE_SWITCH = 'true';
    const { agent, id } = await ctx.login('bad');
    await agent.put('/api/users/me/role').send({ role: 'owner' }).expect(400);
    await agent.put('/api/users/me/role').send({ role: 'admin', id }).expect(400);
    await ctx.anonymous().put('/api/users/me/role').send({ role: 'admin' }).expect(401);
  });

  it('stays off on the real domain', async () => {
    const { agent } = await ctx.login('real');
    process.env.ENABLE_ROLE_SWITCH = 'true';
    for (const url of ['https://38.comcamp.io', 'https://38.COMCAMP.io/']) {
      process.env.FRONTEND_URL = url;
      await agent.get('/api/users/role-switch').expect(200, { enabled: false });
      await agent.put('/api/users/me/role').send({ role: 'admin' }).expect(404);
    }
  });
});

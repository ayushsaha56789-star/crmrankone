import { beforeAll, describe, expect, it } from 'vitest';
import type { ActivityDTO, Paginated, TaskDTO, TaskSummary } from '@rankone/shared';
import { outbox } from '../src/lib/mailer.js';
import { processDueReminders } from '../src/modules/tasks/reminders.js';
import {
  addMember,
  api,
  bearer,
  createLead,
  createNote,
  createTask,
  registerOrg,
  type TestUser,
  verifyEmail,
} from './helpers/api.js';

const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();
const titles = (body: Paginated<TaskDTO>) => body.results.map((t) => t.title);

describe('tasks CRUD', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Tasks Inc' });
  });

  it('creates a task with sensible defaults and logs it on the lead', async () => {
    const lead = await createLead(admin, { firstName: 'Tara', lastName: 'Task' });
    const res = await api()
      .post('/v1/tasks')
      .set(bearer(admin))
      .send({
        title: '  Discovery call ',
        type: 'call',
        dueAt: inHours(3),
        related: { type: 'lead', id: lead.id },
      });
    expect(res.status).toBe(201);
    const task = res.body as TaskDTO;
    expect(task).toMatchObject({
      title: 'Discovery call',
      type: 'call',
      priority: 'medium',
      status: 'open',
      allDay: false,
      related: { type: 'lead', id: lead.id, label: 'Tara Task' },
    });
    expect(task.assignee?.id).toBe(admin.me.user.id);

    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    const entry = (activity.body as ActivityDTO[]).find((a) => a.type === 'task.created');
    expect(entry?.detail).toBe('Discovery call');
  });

  it('validates title, reminder time, related record and assignee', async () => {
    const res = await api()
      .post('/v1/tasks')
      .set(bearer(admin))
      .send({ title: '', priority: 'urgent', dueAt: 'tomorrow' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields)).toEqual(expect.arrayContaining(['title', 'priority', 'dueAt']));

    const past = await api()
      .post('/v1/tasks')
      .set(bearer(admin))
      .send({ title: 'x', remindAt: inHours(-2) });
    expect(past.status).toBe(400);
    expect(past.body.fields.remindAt).toBeDefined();

    const ghost = await api()
      .post('/v1/tasks')
      .set(bearer(admin))
      .send({ title: 'x', related: { type: 'lead', id: '0123456789abcdef01234567' } });
    expect(ghost.status).toBe(400);
    expect(ghost.body.fields.related).toBeDefined();

    const other = await registerOrg({ organizationName: 'Elsewhere' });
    const foreign = await api()
      .post('/v1/tasks')
      .set(bearer(admin))
      .send({ title: 'x', assigneeId: other.me.user.id });
    expect(foreign.status).toBe(400);
    expect(foreign.body.fields.assigneeId).toBeDefined();
  });

  it('completes and reopens, recording completion on the lead', async () => {
    const lead = await createLead(admin, { firstName: 'Cora' });
    const task = await createTask(admin, { title: 'Send proposal', related: { type: 'lead', id: lead.id } });

    const done = await api().patch(`/v1/tasks/${task.id}`).set(bearer(admin)).send({ status: 'done' });
    expect(done.status).toBe(200);
    expect(done.body.completedAt).toBeTruthy();
    expect(done.body.completedBy.id).toBe(admin.me.user.id);

    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    expect((activity.body as ActivityDTO[]).map((a) => a.type)).toContain('task.completed');

    const reopened = await api().patch(`/v1/tasks/${task.id}`).set(bearer(admin)).send({ status: 'open' });
    expect(reopened.body).toMatchObject({ status: 'open', completedAt: null, completedBy: null });
  });

  it('clears all-day when the due date is removed, and deletes', async () => {
    const task = await createTask(admin, { title: 'All day', dueAt: inHours(10), allDay: true });
    expect(task.allDay).toBe(true);
    const cleared = await api().patch(`/v1/tasks/${task.id}`).set(bearer(admin)).send({ dueAt: null });
    expect(cleared.body).toMatchObject({ dueAt: null, allDay: false });

    expect((await api().delete(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(204);
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(404);
  });
});

describe('task lists and summary', () => {
  let admin: TestUser;
  let lead: { id: string };
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Task Lists' });
    lead = await createLead(admin, { firstName: 'Lisa' });
    await createTask(admin, { title: 'Overdue', dueAt: inHours(-5) });
    await createTask(admin, { title: 'Later today', dueAt: inHours(1) });
    await createTask(admin, { title: 'Next week', dueAt: inHours(24 * 6), priority: 'high' });
    await createTask(admin, { title: 'Someday' });
    await createTask(admin, {
      title: 'On the lead',
      dueAt: inHours(48),
      related: { type: 'lead', id: lead.id },
    });
    const done = await createTask(admin, { title: 'Finished', dueAt: inHours(-1) });
    await api().patch(`/v1/tasks/${done.id}`).set(bearer(admin)).send({ status: 'done' });
  });

  it('lists open tasks by due date with undated tasks last', async () => {
    const res = await api().get('/v1/tasks').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(titles(res.body)).toEqual(['Overdue', 'Later today', 'On the lead', 'Next week', 'Someday']);
  });

  it('filters by due bucket, range, priority, record and status', async () => {
    const overdue = await api().get('/v1/tasks').query({ due: 'overdue' }).set(bearer(admin));
    expect(titles(overdue.body)).toEqual(['Overdue']);

    const none = await api().get('/v1/tasks').query({ due: 'none' }).set(bearer(admin));
    expect(titles(none.body)).toEqual(['Someday']);

    const range = await api()
      .get('/v1/tasks')
      .query({ dueFrom: new Date().toISOString(), dueTo: inHours(72) })
      .set(bearer(admin));
    expect(titles(range.body)).toEqual(['Later today', 'On the lead']);

    const high = await api().get('/v1/tasks').query({ priority: 'high' }).set(bearer(admin));
    expect(titles(high.body)).toEqual(['Next week']);

    const onLead = await api()
      .get('/v1/tasks')
      .query({ relatedType: 'lead', relatedId: lead.id })
      .set(bearer(admin));
    expect(titles(onLead.body)).toEqual(['On the lead']);

    const done = await api()
      .get('/v1/tasks')
      .query({ status: 'done', sortBy: 'completedAt:desc' })
      .set(bearer(admin));
    expect(titles(done.body)).toEqual(['Finished']);

    const mine = await api().get('/v1/tasks').query({ assignee: 'me', q: 'today' }).set(bearer(admin));
    expect(titles(mine.body)).toEqual(['Later today']);
  });

  it('buckets my open tasks around the end of my day, counting all-day tasks as today', async () => {
    const dayEnd = new Date(Date.now() + 2 * HOUR);
    // An all-day task is stored at exactly the end of the day.
    await createTask(admin, { title: 'All-day today', dueAt: dayEnd.toISOString(), allDay: true });
    const res = await api()
      .get('/v1/tasks/summary')
      .query({ dayEnd: dayEnd.toISOString() })
      .set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body as TaskSummary).toEqual({ overdue: 1, today: 2, upcoming: 2, noDueDate: 1, open: 6 });
  });
});

describe('task access', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Scoped Tasks' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Rory');
  });

  it('shows reps their own and assigned tasks only', async () => {
    const assigned = await createTask(admin, { title: 'For Rory', assigneeId: rep.me.user.id });
    const privateTask = await createTask(admin, { title: 'Admin only' });
    const own = await createTask(rep, { title: 'Rory own' });

    const list = await api().get('/v1/tasks').set(bearer(rep));
    expect(titles(list.body).sort()).toEqual(['For Rory', 'Rory own']);
    expect((await api().get(`/v1/tasks/${privateTask.id}`).set(bearer(rep))).status).toBe(404);
    expect(
      (await api().patch(`/v1/tasks/${privateTask.id}`).set(bearer(rep)).send({ status: 'done' })).status,
    ).toBe(404);
    expect(
      (await api().patch(`/v1/tasks/${assigned.id}`).set(bearer(rep)).send({ status: 'done' })).status,
    ).toBe(200);
    expect((await api().get(`/v1/tasks/${own.id}`).set(bearer(admin))).status).toBe(200);
  });

  it("won't attach tasks to records the caller can't see", async () => {
    const adminLead = await createLead(admin, { firstName: 'Hidden', ownerId: admin.me.user.id });
    const attach = await api()
      .post('/v1/tasks')
      .set(bearer(rep))
      .send({ title: 'Peek', related: { type: 'lead', id: adminLead.id } });
    expect(attach.status).toBe(400);
    expect(attach.body.fields.related).toBeDefined();

    const list = await api()
      .get('/v1/tasks')
      .query({ relatedType: 'lead', relatedId: adminLead.id })
      .set(bearer(rep));
    expect(list.status).toBe(404);
  });

  it('never crosses workspaces', async () => {
    const task = await createTask(admin, { title: 'Ours' });
    const other = await registerOrg({ organizationName: 'Other Tasks' });
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(other))).status).toBe(404);
    expect((await api().delete(`/v1/tasks/${task.id}`).set(bearer(other))).status).toBe(404);
  });

  it('deleting a lead removes its tasks and notes', async () => {
    const lead = await createLead(admin, { firstName: 'Doomed' });
    const task = await createTask(admin, { related: { type: 'lead', id: lead.id } });
    const note = await createNote(admin, lead.id);
    expect((await api().delete(`/v1/leads/${lead.id}`).set(bearer(admin))).status).toBe(204);
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(404);
    expect((await api().delete(`/v1/notes/${note.id}`).set(bearer(admin))).status).toBe(404);
  });
});

describe('task reminders', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Reminders Inc' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Remy');
  });

  const remindersFor = (email: string, title: string) =>
    outbox.filter((m) => m.to === email && m.subject === `Reminder: ${title}`);

  it('emails the assignee once, escaping the content', async () => {
    const lead = await createLead(admin, { firstName: 'Rhea' });
    const task = await createTask(admin, {
      title: 'Prep <b>demo</b>',
      assigneeId: rep.me.user.id,
      dueAt: inHours(2),
      remindAt: inHours(1),
      related: { type: 'lead', id: lead.id },
    });

    await processDueReminders(new Date());
    expect(remindersFor(rep.email, 'Prep <b>demo</b>')).toHaveLength(0); // not due yet

    await processDueReminders(new Date(Date.now() + 1.5 * HOUR));
    const sent = remindersFor(rep.email, 'Prep <b>demo</b>');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('For: Rhea');
    expect(sent[0]!.text).toContain(`/tasks?task=${task.id}`);
    expect(sent[0]!.html).toContain('Prep &lt;b&gt;demo&lt;/b&gt;');
    expect(sent[0]!.html).not.toContain('<b>demo</b>');

    await processDueReminders(new Date(Date.now() + 3 * HOUR));
    expect(remindersFor(rep.email, 'Prep <b>demo</b>')).toHaveLength(1);

    const view = await api().get(`/v1/tasks/${task.id}`).set(bearer(admin));
    expect(view.body.reminderSentAt).toBeTruthy();
  });

  it('re-arms when the reminder time changes, and skips completed tasks', async () => {
    const task = await createTask(admin, { title: 'Re-arm me', remindAt: inHours(1) });
    await processDueReminders(new Date(Date.now() + 2 * HOUR));
    expect(remindersFor(admin.email, 'Re-arm me')).toHaveLength(1);

    const patched = await api()
      .patch(`/v1/tasks/${task.id}`)
      .set(bearer(admin))
      .send({ remindAt: inHours(4) });
    expect(patched.body.reminderSentAt).toBeNull();
    await processDueReminders(new Date(Date.now() + 5 * HOUR));
    expect(remindersFor(admin.email, 'Re-arm me')).toHaveLength(2);

    const finished = await createTask(admin, { title: 'Already done', remindAt: inHours(1) });
    await api().patch(`/v1/tasks/${finished.id}`).set(bearer(admin)).send({ status: 'done' });
    await processDueReminders(new Date(Date.now() + 2 * HOUR));
    expect(remindersFor(admin.email, 'Already done')).toHaveLength(0);
  });
});

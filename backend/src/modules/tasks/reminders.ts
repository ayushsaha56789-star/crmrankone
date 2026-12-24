import { TASK_REMINDER_MAX_ATTEMPTS, TASK_TYPE_LABELS } from '@rankone/shared';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { runAsSystem, runInTenant } from '../../lib/context.js';
import { escapeHtml } from '../../lib/http.js';
import { sendMail, type MailMessage } from '../../lib/mailer.js';
import { labelFor, relatedLabels } from '../access/related.js';
import { Organization } from '../organizations/organization.model.js';
import { User } from '../users/user.model.js';
import { Task, type TaskDoc } from './task.model.js';

/**
 * Task reminder emails. Every API instance runs the loop; each task is claimed
 * with one atomic findOneAndUpdate, so a reminder is sent at most once even
 * with several instances (no separate lock or queue needed at this scale).
 */

const BATCH_SIZE = 50;

function formatDue(task: Pick<TaskDoc, 'dueAt' | 'allDay'>, timeZone: string): string | null {
  if (!task.dueAt) return null;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      dateStyle: 'full',
      ...(task.allDay ? {} : { timeStyle: 'short' }),
    }).format(task.dueAt);
  } catch {
    return task.dueAt.toUTCString();
  }
}

export function taskReminderMessage(input: {
  to: string;
  firstName: string;
  task: Pick<TaskDoc, '_id' | 'title' | 'description' | 'type' | 'dueAt' | 'allDay'>;
  relatedLabel: string | null;
  organizationName: string;
  timeZone: string;
}): MailMessage {
  const { task } = input;
  const url = `${env.APP_URL}/tasks?task=${String(task._id)}`;
  const due = formatDue(task, input.timeZone);
  const lines = [
    `${TASK_TYPE_LABELS[task.type]}: ${task.title}`,
    input.relatedLabel ? `For: ${input.relatedLabel}` : null,
    due ? `Due: ${due}` : null,
  ].filter(Boolean) as string[];
  const description = task.description ? task.description.slice(0, 500) : null;

  const html = `<!doctype html><html><body style="margin:0;background:#f8f8fa;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #ececf3;padding:36px">
<tr><td style="font-weight:700;font-size:18px;color:#5046e5;padding-bottom:24px">RankOne CRM</td></tr>
<tr><td style="font-size:13px;color:#6b7280;padding-bottom:6px">Reminder · ${escapeHtml(input.organizationName)}</td></tr>
<tr><td style="font-size:22px;font-weight:650;padding-bottom:12px">${escapeHtml(task.title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.7;color:#4b5563;padding-bottom:20px">${lines
    .slice(1)
    .map((l) => escapeHtml(l))
    .join('<br>')}${description ? `<br><br>${escapeHtml(description).replace(/\n/g, '<br>')}` : ''}</td></tr>
<tr><td><a href="${escapeHtml(url)}" style="display:inline-block;background:#5046e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">Open task</a></td></tr>
<tr><td style="font-size:13px;line-height:1.6;color:#9ca3af;padding-top:28px">Hi ${escapeHtml(input.firstName)}, you asked to be reminded about this task.</td></tr>
</table></td></tr></table></body></html>`;

  return {
    to: input.to,
    // Titles can't break out of the Subject header (defence in depth; nodemailer also folds headers).
    subject: `Reminder: ${task.title.replace(/[\r\n\t]+/g, ' ')}`,
    text: `Hi ${input.firstName},\n\nReminder from ${input.organizationName}:\n\n${lines.join('\n')}${
      description ? `\n\n${description}` : ''
    }\n\nOpen the task: ${url}`,
    html,
  };
}

async function deliver(task: TaskDoc): Promise<void> {
  const recipientId = task.assigneeId ?? task.createdBy;
  if (!recipientId) return;
  await runInTenant(String(task.orgId), async () => {
    const [user, org, labels] = await Promise.all([
      User.findById(recipientId).select('email firstName status timezone').lean(),
      runAsSystem(() => Organization.findById(task.orgId).select('name timezone').lean()),
      task.relatedType && task.relatedId
        ? relatedLabels([{ type: task.relatedType, id: String(task.relatedId) }])
        : Promise.resolve(null),
    ]);
    if (!user || user.status !== 'active' || !org) return;
    await sendMail(
      taskReminderMessage({
        to: user.email,
        firstName: user.firstName,
        task,
        relatedLabel: labels && task.relatedType ? labelFor(labels, task.relatedType, task.relatedId) : null,
        organizationName: org.name,
        timeZone: user.timezone || org.timezone || 'UTC',
      }),
    );
  });
}

/** Sends every due reminder (in batches). Returns how many tasks were processed. */
export async function processDueReminders(now = new Date()): Promise<number> {
  let processed = 0;
  for (let i = 0; i < BATCH_SIZE; i++) {
    const task = await runAsSystem(() =>
      Task.findOneAndUpdate(
        {
          status: 'open',
          remindAt: { $lte: now },
          reminderSentAt: null,
          reminderAttempts: { $lt: TASK_REMINDER_MAX_ATTEMPTS },
        },
        { $set: { reminderSentAt: now }, $inc: { reminderAttempts: 1 } },
        { sort: { remindAt: 1 }, returnDocument: 'after' },
      ).lean<TaskDoc>(),
    );
    if (!task) break;
    processed++;
    try {
      await deliver(task);
    } catch (err) {
      logger.error({ err, taskId: String(task._id) }, 'Task reminder failed; will retry');
      await runAsSystem(() => Task.updateOne({ _id: task._id }, { $set: { reminderSentAt: null } }));
    }
  }
  return processed;
}

/** Starts the reminder loop. Returns a function that stops it. */
export function startReminderScheduler(intervalMs = 30_000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const count = await processDueReminders();
      if (count) logger.info({ count }, 'Processed task reminders');
    } catch (err) {
      logger.error({ err }, 'Reminder loop failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}

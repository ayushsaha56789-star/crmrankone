/**
 * Seeds a demo workspace with realistic leads, companies, tasks and notes so
 * the UI has something to show.
 *   npm run seed            -> demo@rankone.dev / Demo-pass-2026
 * Refuses to run in production.
 */
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { runAsSystem, runInTenant } from '../src/lib/context.js';
import { hashPassword } from '../src/lib/password.js';
import { richTextToPlain, sanitizeRichText } from '../src/lib/richText.js';
import { Activity } from '../src/modules/activity/activity.model.js';
import { Company } from '../src/modules/companies/company.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Note } from '../src/modules/notes/note.model.js';
import { Organization } from '../src/modules/organizations/organization.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { seedSystemRoles } from '../src/modules/roles/roles.service.js';
import { Task } from '../src/modules/tasks/task.model.js';
import { User } from '../src/modules/users/user.model.js';
import {
  DEFAULT_LEAD_STATUSES,
  LEAD_SOURCES,
  TASK_PRIORITIES,
  TASK_TYPES,
  type CompanySize,
} from '@rankone/shared';

if (env.isProd) {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}

const EMAIL = 'demo@rankone.dev';
const PASSWORD = 'Demo-pass-2026';

const first = [
  'Aarav',
  'Maya',
  'Liam',
  'Sofia',
  'Noah',
  'Priya',
  'Ethan',
  'Zara',
  'Lucas',
  'Ananya',
  'Omar',
  'Chloe',
  'Kenji',
  'Isla',
  'Mateo',
  'Freya',
  'Ravi',
  'Elena',
  'Hugo',
  'Leila',
];
const last = [
  'Sharma',
  'Chen',
  'Okafor',
  'Rossi',
  'Müller',
  'Patel',
  'Kim',
  'Haddad',
  'Silva',
  'Nakamura',
  'Dubois',
  'Iyer',
  'Walsh',
  'Novak',
  'Reyes',
];
const companies: { name: string; industry: string; size: CompanySize; city: string; country: string }[] = [
  { name: 'Northwind', industry: 'Logistics', size: '501-1000', city: 'Seattle', country: 'USA' },
  { name: 'Lumen Labs', industry: 'Software', size: '51-200', city: 'Berlin', country: 'Germany' },
  { name: 'Brightwave', industry: 'Marketing & advertising', size: '11-50', city: 'London', country: 'UK' },
  {
    name: 'Atlas Freight',
    industry: 'Logistics',
    size: '1001-5000',
    city: 'Rotterdam',
    country: 'Netherlands',
  },
  { name: 'Pinecrest Health', industry: 'Healthcare', size: '201-500', city: 'Toronto', country: 'Canada' },
  { name: 'Quantum Leaf', industry: 'Biotech', size: '51-200', city: 'Boston', country: 'USA' },
  {
    name: 'Bluefin Pay',
    industry: 'Financial services',
    size: '201-500',
    city: 'Singapore',
    country: 'Singapore',
  },
  { name: 'Helio Energy', industry: 'Energy', size: '1001-5000', city: 'Austin', country: 'USA' },
  { name: 'Orbit Retail', industry: 'Retail', size: '5001+', city: 'Bengaluru', country: 'India' },
  { name: 'Cobalt Systems', industry: 'IT services', size: '501-1000', city: 'Pune', country: 'India' },
  { name: 'Juniper AI', industry: 'Software', size: '11-50', city: 'San Francisco', country: 'USA' },
  { name: 'Summit Legal', industry: 'Legal', size: '1-10', city: 'Dublin', country: 'Ireland' },
];
const slug = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');
const titles = [
  'CEO',
  'Head of Sales',
  'VP Marketing',
  'CTO',
  'Operations Lead',
  'Procurement Manager',
  'Founder',
  'Growth Lead',
];
const tags = ['enterprise', 'smb', 'hot', 'eu', 'us', 'apac', 'renewal', 'partner'];
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

await connectDatabase();

const existing = await runAsSystem(() => User.findOne({ email: EMAIL }).lean());
if (existing) {
  const orgId = String(existing.orgId);
  await runAsSystem(() =>
    Promise.all([
      Lead.deleteMany({ orgId: existing.orgId }),
      Company.deleteMany({ orgId: existing.orgId }),
      Task.deleteMany({ orgId: existing.orgId }),
      Note.deleteMany({ orgId: existing.orgId }),
      Activity.deleteMany({ orgId: existing.orgId }),
      User.deleteMany({ orgId: existing.orgId }),
      Role.deleteMany({ orgId: existing.orgId }),
      Organization.deleteOne({ _id: orgId }),
    ]),
  );
}

const org = await runAsSystem(() =>
  Organization.create({
    name: 'Acme Growth Co',
    slug: `acme-demo-${Date.now().toString(36)}`,
    plan: 'professional',
    currency: 'USD',
  }),
);
await runInTenant(org.id, async () => {
  const roles = await seedSystemRoles();
  const admin = roles.find((r) => r.key === 'admin')!;
  const rep = roles.find((r) => r.key === 'sales_rep')!;
  const owner = await User.create({
    email: EMAIL,
    firstName: 'Demo',
    lastName: 'Admin',
    passwordHash: await hashPassword(PASSWORD),
    roleId: admin._id,
    isOwner: true,
    emailVerifiedAt: new Date(),
  });
  const reps = await User.insertMany(
    ['Riya Kapoor', 'Sam Lee'].map((name, i) => {
      const [firstName, lastName] = name.split(' ') as [string, string];
      return {
        email: `rep${i + 1}@rankone.dev`,
        firstName,
        lastName,
        passwordHash: owner.passwordHash,
        roleId: rep._id,
        emailVerifiedAt: new Date(),
      };
    }),
  );
  await runAsSystem(() => Organization.updateOne({ _id: org._id }, { $set: { ownerId: owner._id } }));

  const people = [owner, ...reps];
  const now = Date.now();
  const DAY = 86_400_000;

  const companyDocs = await Company.insertMany(
    companies.map((c, i) => ({
      ...c,
      domain: `${slug(c.name)}.com`,
      website: `https://${slug(c.name)}.com`,
      linkedinUrl: `https://www.linkedin.com/company/${slug(c.name)}`,
      annualRevenue: Math.round(1 + Math.random() * 90) * 1_000_000,
      phone: `+1 555 01${String(i).padStart(2, '0')}`,
      description: `${c.name} is a ${c.industry.toLowerCase()} company based in ${c.city}.`,
      tags: [pick(tags)],
      ownerId: people[i % people.length]!._id,
      createdBy: owner._id,
      lastActivityAt: new Date(now - Math.floor(Math.random() * 20) * DAY),
    })),
  );
  const companyByName = new Map(companyDocs.map((c) => [c.name, c]));
  const leads = Array.from({ length: 64 }, (_, i) => {
    const status =
      DEFAULT_LEAD_STATUSES[
        Math.min(
          DEFAULT_LEAD_STATUSES.length - 1,
          Math.floor(Math.random() * 1.15 * DEFAULT_LEAD_STATUSES.length),
        )
      ]!;
    const firstName = pick(first);
    const lastName = pick(last);
    const company = pick(companies).name;
    const createdAt = new Date(
      now - Math.floor(Math.random() * 45) * 86_400_000 - Math.floor(Math.random() * 86_400_000),
    );
    return {
      firstName,
      lastName,
      email: `${firstName}.${lastName}.${i}@${slug(company)}.com`
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\x20-\x7e]/g, ''),
      phone: `+1 555 ${String(1000 + i).padStart(4, '0')}`,
      title: pick(titles),
      companyName: company,
      // Most leads are linked to their company record; a few keep free text only.
      companyId: i % 7 === 0 ? null : companyByName.get(company)!._id,
      website: `https://${slug(company)}.com`,
      status: status.key,
      source: pick(LEAD_SOURCES),
      tags: [...new Set([pick(tags), pick(tags)])].slice(0, 1 + (i % 2)),
      ownerId: pick(people)._id,
      createdBy: owner._id,
      value: Math.round(2 + Math.random() * 48) * 1000,
      score: Math.floor(Math.random() * 100),
      city: pick(['Bengaluru', 'London', 'Berlin', 'Austin', 'Singapore', 'Toronto']),
      country: pick(['India', 'UK', 'Germany', 'USA', 'Singapore', 'Canada']),
      rank: i * 1024,
      lastActivityAt: createdAt,
      createdAt,
      updatedAt: createdAt,
    };
  });
  const inserted = await Lead.insertMany(leads);
  await Activity.insertMany(
    inserted.slice(0, 20).map((lead) => ({
      type: 'lead.created',
      entityType: 'lead',
      entityId: lead._id,
      entityLabel: `${lead.firstName} ${lead.lastName}`,
      actorId: owner._id,
    })),
  );

  // Tasks: a realistic spread of overdue, today, upcoming, undated and done.
  const taskTitles: Record<(typeof TASK_TYPES)[number], string[]> = {
    todo: ['Prepare proposal', 'Update pricing sheet', 'Review contract draft'],
    call: ['Discovery call', 'Follow-up call', 'Pricing call'],
    email: ['Send case study', 'Share onboarding plan', 'Email recap'],
    meeting: ['Product demo', 'Quarterly review', 'Kick-off meeting'],
    follow_up: ['Check in after demo', 'Chase signed order form', 'Nudge on trial feedback'],
  };
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const dueOffsets = [-3, -1, -1, 0, 0, 0, 0, 1, 2, 3, 5, 8, 12, null, null];
  const tasks = Array.from({ length: 42 }, (_, i) => {
    const type = TASK_TYPES[i % TASK_TYPES.length]!;
    const lead = inserted[i % inserted.length]!;
    const onCompany = i % 5 === 0;
    const offset = dueOffsets[i % dueOffsets.length] ?? null;
    const done = i % 6 === 5;
    const allDay = offset !== null && i % 3 === 0;
    const dueAt =
      offset === null
        ? null
        : allDay
          ? new Date(endOfToday.getTime() + offset * DAY)
          : new Date(Math.floor((now + offset * DAY + ((i % 8) - 3) * 3_600_000) / 900_000) * 900_000);
    const assignee = people[i % people.length]!;
    return {
      title: `${pick(taskTitles[type])}${onCompany ? '' : ` with ${lead.firstName}`}`,
      description: i % 4 === 0 ? 'Agree next steps and confirm the decision makers.' : null,
      type,
      priority: TASK_PRIORITIES[i % TASK_PRIORITIES.length]!,
      status: 'open' as 'open' | 'done',
      dueAt,
      allDay,
      assigneeId: assignee._id,
      relatedType: (onCompany ? 'company' : 'lead') as 'company' | 'lead',
      relatedId: onCompany ? companyDocs[i % companyDocs.length]!._id : lead._id,
      createdBy: owner._id,
      ...(done
        ? { status: 'done' as const, completedAt: new Date(now - (i % 4) * DAY), completedBy: assignee._id }
        : {}),
    };
  });
  // create() (not insertMany) so the validate hook fills the due-date sort key.
  for (const task of tasks) await Task.create(task);

  const noteBodies = [
    '<p>Spoke with the team about <strong>Q3 budget</strong>. They want a pilot first.</p><ul><li>Decision maker: VP Ops</li><li>Timeline: 6–8 weeks</li></ul>',
    '<p>Very interested in the reporting module. <em>Send the analytics deck.</em></p>',
    '<p>Current vendor contract ends in March.</p><blockquote>“If you can migrate our data, we are in.”</blockquote>',
    '<h3>Call notes</h3><ol><li>Pain: manual follow-ups</li><li>Wants Slack alerts</li><li>Security review needed</li></ol>',
    '<p>Met at the expo. Follow up with the case study from <a href="https://example.com/case-study">our site</a>.</p>',
  ];
  const notes = Array.from({ length: 30 }, (_, i) => {
    const body = sanitizeRichText(noteBodies[i % noteBodies.length]!);
    const onCompany = i % 4 === 0;
    const createdAt = new Date(now - (i % 10) * DAY - i * 3_600_000);
    return {
      parentType: onCompany ? 'company' : 'lead',
      parentId: onCompany ? companyDocs[i % companyDocs.length]!._id : inserted[i % inserted.length]!._id,
      body,
      text: richTextToPlain(body),
      pinned: i % 9 === 0,
      authorId: people[i % people.length]!._id,
      createdAt,
      updatedAt: createdAt,
    };
  });
  await Note.insertMany(notes);
});

console.log(
  `\n  Seeded workspace "Acme Growth Co" (Professional plan): 64 leads, ${companies.length} companies, 42 tasks, 30 notes.\n  Sign in: ${EMAIL} / ${PASSWORD}\n`,
);
await disconnectDatabase();

/**
 * Seeds a demo workspace with realistic leads, companies, contacts, tasks,
 * notes, files, custom fields and saved views so the UI has something to show.
 *   npm run seed            -> demo@rankone.dev / Demo-pass-2026
 * Refuses to run in production.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Types } from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { runAsSystem, runInTenant } from '../src/lib/context.js';
import { hashPassword } from '../src/lib/password.js';
import { richTextToPlain, sanitizeRichText } from '../src/lib/richText.js';
import { Activity } from '../src/modules/activity/activity.model.js';
import { Company } from '../src/modules/companies/company.model.js';
import { Contact, type ContactDoc } from '../src/modules/contacts/contact.model.js';
import { CustomField } from '../src/modules/customFields/customField.model.js';
import { StoredFile } from '../src/modules/files/file.model.js';
import { storage } from '../src/modules/files/storage/index.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { ListLayout } from '../src/modules/listLayouts/listLayout.model.js';
import { Note } from '../src/modules/notes/note.model.js';
import { Organization } from '../src/modules/organizations/organization.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { seedSystemRoles } from '../src/modules/roles/roles.service.js';
import { Task } from '../src/modules/tasks/task.model.js';
import { User } from '../src/modules/users/user.model.js';
import { SavedView } from '../src/modules/views/view.model.js';
import {
  DEFAULT_LEAD_STATUSES,
  fileTypeFor,
  LEAD_SOURCES,
  TASK_PRIORITIES,
  TASK_TYPES,
  type CompanySize,
  type CustomFieldValues,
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
const departments = ['Sales', 'Marketing', 'Engineering', 'Finance', 'Operations', 'Procurement'];
const contactTitles = [
  'CFO',
  'Head of Procurement',
  'Engineering Manager',
  'Marketing Director',
  'Operations Manager',
  'IT Lead',
  'Office Manager',
];
/** Drops empty values: records never store them. */
const values = (entries: Record<string, CustomFieldValues[string] | null | undefined>): CustomFieldValues =>
  Object.fromEntries(
    Object.entries(entries).filter(([, v]) => v !== null && v !== undefined),
  ) as CustomFieldValues;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const asciiEmail = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '');

/** A one-page PDF with a title and a few lines (offsets computed, so viewers open it without repair). */
function demoPdf(title: string, lines: string[]): Buffer {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = [
    'BT /F1 20 Tf 56 760 Td',
    `(${esc(title)}) Tj`,
    '/F1 12 Tf 0 -32 Td',
    ...lines.map((line) => `(${esc(line)}) Tj 0 -18 Td`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A 16x16 PNG, so the files tab has an image thumbnail to show. */
const DEMO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mNITvtIEmIY1TCqYfhqAABsrLoQohLTXQAAAABJRU5ErkJggg==',
  'base64',
);

await connectDatabase();

const existing = await runAsSystem(() => User.findOne({ email: EMAIL }).lean());
if (existing) {
  const orgId = String(existing.orgId);
  const oldFiles = await runAsSystem(() =>
    StoredFile.find({ orgId: existing.orgId }).select('storageKey').lean(),
  );
  if (oldFiles.length) await storage().delete(oldFiles.map((f) => f.storageKey));
  await runAsSystem(() =>
    Promise.all([
      Lead.deleteMany({ orgId: existing.orgId }),
      Company.deleteMany({ orgId: existing.orgId }),
      Contact.deleteMany({ orgId: existing.orgId }),
      StoredFile.deleteMany({ orgId: existing.orgId }),
      SavedView.deleteMany({ orgId: existing.orgId }),
      CustomField.deleteMany({ orgId: existing.orgId }),
      ListLayout.deleteMany({ orgId: existing.orgId }),
      Task.deleteMany({ orgId: existing.orgId }),
      Note.deleteMany({ orgId: existing.orgId }),
      Activity.deleteMany({ orgId: existing.orgId }),
      User.deleteMany({ orgId: existing.orgId }),
      Role.deleteMany({ orgId: existing.orgId }),
      Organization.deleteOne({ _id: orgId }),
    ]),
  );
}

const seeded = { contacts: 0 };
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

  // Custom fields: a few per record type, so forms, columns, filters and imports have something to use.
  const option = (key: string, label: string, color: string) => ({ key, label, color });
  await CustomField.insertMany(
    [
      {
        resource: 'leads',
        key: 'tier',
        label: 'Tier',
        type: 'select',
        options: [
          option('gold', 'Gold', '#f59e0b'),
          option('silver', 'Silver', '#64748b'),
          option('bronze', 'Bronze', '#f97316'),
        ],
        helpText: 'Account tier agreed with sales leadership',
        showInList: true,
      },
      {
        resource: 'leads',
        key: 'budget',
        label: 'Budget',
        type: 'currency',
        helpText: 'Annual budget the buyer controls',
      },
      { resource: 'leads', key: 'decision_date', label: 'Decision date', type: 'date' },
      {
        resource: 'leads',
        key: 'use_cases',
        label: 'Use cases',
        type: 'multiselect',
        options: [
          option('pipeline', 'Pipeline tracking', '#6366f1'),
          option('outreach', 'Email outreach', '#0ea5e9'),
          option('reporting', 'Reporting', '#10b981'),
          option('integrations', 'Integrations', '#8b5cf6'),
        ],
      },
      { resource: 'companies', key: 'renewal_date', label: 'Renewal date', type: 'date', showInList: true },
      { resource: 'companies', key: 'partner', label: 'Partner', type: 'checkbox' },
      { resource: 'companies', key: 'account_plan', label: 'Account plan', type: 'url' },
      {
        resource: 'contacts',
        key: 'preferred_channel',
        label: 'Preferred channel',
        type: 'select',
        options: [
          option('email', 'Email', '#0ea5e9'),
          option('phone', 'Phone', '#10b981'),
          option('linkedin', 'LinkedIn', '#6366f1'),
        ],
        showInList: true,
      },
      { resource: 'contacts', key: 'newsletter', label: 'Newsletter', type: 'checkbox' },
    ].map((f, i) => ({ ...f, order: i, createdBy: owner._id })),
  );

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
      customFields: values({
        renewal_date: isoDay(now + (((i * 47) % 330) + 20) * DAY),
        partner: i % 4 === 0,
        account_plan: i % 3 === 0 ? `https://wiki.acme-growth.example/accounts/${slug(c.name)}` : null,
      }),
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
    const value = Math.round(2 + Math.random() * 48) * 1000;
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
      value,
      score: Math.floor(Math.random() * 100),
      customFields: values({
        tier: i % 5 === 0 ? 'gold' : i % 3 === 0 ? 'silver' : i % 4 === 0 ? 'bronze' : null,
        budget: i % 2 === 0 ? Math.round(value * 1.5) : null,
        decision_date: i % 3 === 0 ? isoDay(now + ((i * 13) % 90) * DAY) : null,
        use_cases: i % 4 === 1 ? ['pipeline', 'reporting'] : i % 4 === 2 ? ['outreach'] : null,
      }),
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

  // Contacts: two or three people at each company, plus a few independents.
  const contactRows: Partial<ContactDoc>[] = companyDocs.flatMap((company, ci) =>
    Array.from({ length: 2 + (ci % 2) }, (_, k) => {
      const firstName = first[(ci * 3 + k * 7) % first.length]!;
      const lastName = last[(ci * 5 + k * 3) % last.length]!;
      const createdAt = new Date(now - ((ci * 3 + k) % 30) * DAY - k * 3_600_000);
      return {
        firstName,
        lastName,
        email: asciiEmail(`${firstName}.${lastName}@${company.domain}`),
        phone: `+1 555 02${String(ci * 3 + k).padStart(2, '0')}`,
        mobile: k === 0 ? `+1 555 03${String(ci).padStart(2, '0')}` : null,
        jobTitle: contactTitles[(ci + k) % contactTitles.length]!,
        department: departments[(ci + k * 2) % departments.length]!,
        linkedinUrl: `https://www.linkedin.com/in/${asciiEmail(`${firstName}-${lastName}`)}`,
        companyId: company._id,
        city: company.city,
        country: company.country,
        tags: k === 0 ? ['decision-maker'] : [pick(tags)],
        customFields: values({
          preferred_channel: (['email', 'phone', 'linkedin'] as const)[(ci + k) % 3],
          newsletter: k === 0 ? true : null,
        }),
        ownerId: company.ownerId,
        createdBy: owner._id,
        lastActivityAt: createdAt,
        createdAt,
        updatedAt: createdAt,
      };
    }),
  );
  contactRows.push(
    ...['Nadia Volkova', 'Tom Becker', 'Aisha Bello'].map((name, i) => {
      const [firstName, lastName] = name.split(' ') as [string, string];
      return {
        firstName,
        lastName,
        email: asciiEmail(`${firstName}.${lastName}@gmail.com`),
        mobile: `+44 7700 9000${i}`,
        jobTitle: 'Independent consultant',
        city: 'London',
        country: 'UK',
        tags: ['partner'],
        customFields: values({ preferred_channel: 'linkedin' }),
        ownerId: people[i % people.length]!._id,
        createdBy: owner._id,
        lastActivityAt: new Date(now - i * DAY),
        createdAt: new Date(now - (i + 2) * DAY),
        updatedAt: new Date(now - (i + 2) * DAY),
      };
    }),
  );
  const contactDocs = await Contact.insertMany(contactRows);
  await Activity.insertMany(
    contactDocs.slice(0, 10).map((contact) => ({
      type: 'contact.created',
      entityType: 'contact',
      entityId: contact._id,
      entityLabel: `${contact.firstName} ${contact.lastName}`,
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
    const onContact = !onCompany && i % 7 === 3;
    const contact = contactDocs[i % contactDocs.length]!;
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
      title: `${pick(taskTitles[type])}${onCompany ? '' : ` with ${onContact ? contact.firstName : lead.firstName}`}`,
      description: i % 4 === 0 ? 'Agree next steps and confirm the decision makers.' : null,
      type,
      priority: TASK_PRIORITIES[i % TASK_PRIORITIES.length]!,
      status: 'open' as 'open' | 'done',
      dueAt,
      allDay,
      assigneeId: assignee._id,
      relatedType: (onCompany ? 'company' : onContact ? 'contact' : 'lead') as 'company' | 'contact' | 'lead',
      relatedId: onCompany ? companyDocs[i % companyDocs.length]!._id : onContact ? contact._id : lead._id,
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
    const onContact = !onCompany && i % 5 === 2;
    const createdAt = new Date(now - (i % 10) * DAY - i * 3_600_000);
    return {
      parentType: onCompany ? 'company' : onContact ? 'contact' : 'lead',
      parentId: onCompany
        ? companyDocs[i % companyDocs.length]!._id
        : onContact
          ? contactDocs[i % contactDocs.length]!._id
          : inserted[i % inserted.length]!._id,
      body,
      text: richTextToPlain(body),
      pinned: i % 9 === 0,
      authorId: people[i % people.length]!._id,
      createdAt,
      updatedAt: createdAt,
    };
  });
  await Note.insertMany(notes);

  // Files: written through the storage driver, exactly like real uploads.
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'rankone-seed-'));
  try {
    const northwind = companyByName.get('Northwind')!;
    const lumen = companyByName.get('Lumen Labs')!;
    const files: {
      parentType: 'lead' | 'company' | 'contact';
      parentId: Types.ObjectId;
      name: string;
      bytes: Buffer;
    }[] = [
      {
        parentType: 'company',
        parentId: northwind._id,
        name: 'Northwind proposal.pdf',
        bytes: demoPdf('Proposal for Northwind', [
          'Scope: CRM rollout for 120 sales users across 4 regions.',
          'Timeline: 6 weeks, with a 2-week pilot in Seattle.',
          'Pricing: Professional plan, annual billing.',
        ]),
      },
      { parentType: 'company', parentId: northwind._id, name: 'Northwind logo.png', bytes: DEMO_PNG },
      {
        parentType: 'company',
        parentId: lumen._id,
        name: 'Pricing comparison.csv',
        bytes: Buffer.from(
          'Plan,Seats,Monthly\nFree,3,0\nProfessional,25,49\nEnterprise,Unlimited,Contact us\n',
        ),
      },
      {
        parentType: 'lead',
        parentId: inserted[1]!._id,
        name: 'Discovery call notes.txt',
        bytes: Buffer.from(
          'Pain points: manual follow-ups, no pipeline view.\nNext step: product demo next week.\n',
        ),
      },
      {
        parentType: 'contact',
        parentId: contactDocs[0]!._id,
        name: 'Signed NDA.pdf',
        bytes: demoPdf('Mutual NDA', ['Signed by both parties.', 'Valid for 24 months.']),
      },
    ];
    const driver = storage();
    for (const [i, file] of files.entries()) {
      const type = fileTypeFor(file.name)!;
      const source = path.join(tmp, String(i));
      await writeFile(source, file.bytes);
      const month = String(new Date().getUTCMonth() + 1).padStart(2, '0');
      const key = `${org.id}/${new Date().getUTCFullYear()}/${month}/${randomUUID()}`;
      await driver.put(key, source, { contentType: type.mime, size: file.bytes.length });
      await StoredFile.create({
        parentType: file.parentType,
        parentId: file.parentId,
        name: file.name,
        ext: type.ext,
        mimeType: type.mime,
        category: type.category,
        size: file.bytes.length,
        sha256: createHash('sha256').update(file.bytes).digest('hex'),
        storageKey: key,
        storageDriver: driver.name,
        uploadedBy: people[i % people.length]!._id,
      });
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  await SavedView.insertMany([
    {
      resource: 'leads',
      name: 'Hot pipeline',
      query: 'status=engaged%2Cqualified&sortBy=value%3Adesc',
      shared: true,
      ownerId: owner._id,
    },
    { resource: 'leads', name: 'Unassigned', query: 'ownerId=unassigned', shared: true, ownerId: owner._id },
    {
      resource: 'companies',
      name: 'Enterprise accounts',
      query: 'size=1001-5000%2C5001%2B',
      shared: true,
      ownerId: owner._id,
    },
    {
      resource: 'leads',
      name: 'Gold tier',
      query: 'cf=tier%3Ain%3Agold&sortBy=cf.budget%3Adesc',
      shared: true,
      ownerId: owner._id,
    },
    {
      resource: 'contacts',
      name: 'Decision makers',
      query: 'tag=decision-maker',
      shared: false,
      ownerId: owner._id,
    },
  ]);
  seeded.contacts = contactDocs.length;
});

console.log(
  `\n  Seeded workspace "Acme Growth Co" (Professional plan): 64 leads, ${companies.length} companies, ${seeded.contacts} contacts, 42 tasks, 30 notes, 5 files, 9 custom fields, 5 saved views.\n  Sign in: ${EMAIL} / ${PASSWORD}\n`,
);
await disconnectDatabase();

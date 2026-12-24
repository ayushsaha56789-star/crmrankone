/**
 * Seeds a demo workspace with realistic leads so the UI has something to show.
 *   npm run seed            -> demo@rankone.dev / Demo-pass-2026
 * Refuses to run in production.
 */
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { runAsSystem, runInTenant } from '../src/lib/context.js';
import { hashPassword } from '../src/lib/password.js';
import { Activity } from '../src/modules/activity/activity.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Organization } from '../src/modules/organizations/organization.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { seedSystemRoles } from '../src/modules/roles/roles.service.js';
import { User } from '../src/modules/users/user.model.js';
import { DEFAULT_LEAD_STATUSES, LEAD_SOURCES } from '@rankone/shared';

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
const companies = [
  'Northwind',
  'Lumen Labs',
  'Brightwave',
  'Atlas Freight',
  'Pinecrest Health',
  'Quantum Leaf',
  'Bluefin Pay',
  'Helio Energy',
  'Orbit Retail',
  'Cobalt Systems',
  'Juniper AI',
  'Summit Legal',
];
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
    const company = pick(companies);
    const createdAt = new Date(
      now - Math.floor(Math.random() * 45) * 86_400_000 - Math.floor(Math.random() * 86_400_000),
    );
    return {
      firstName,
      lastName,
      email: `${firstName}.${lastName}.${i}@${company.toLowerCase().replace(/[^a-z]/g, '')}.com`
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\x20-\x7e]/g, ''),
      phone: `+1 555 ${String(1000 + i).padStart(4, '0')}`,
      title: pick(titles),
      companyName: company,
      website: `https://${company.toLowerCase().replace(/[^a-z]/g, '')}.com`,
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
});

console.log(
  `\n  Seeded workspace "Acme Growth Co" (Professional plan) with 64 leads.\n  Sign in: ${EMAIL} / ${PASSWORD}\n`,
);
await disconnectDatabase();

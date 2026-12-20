import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { generateId, generateInviteCode, hashPassword } from './security.ts';

export const DEMO_EXCHANGE_MARKER_NAME = 'Snowy Pine Family 2026 (Demo)';

interface DemoMember {
  slug: string;
  name: string;
  city: string;
  role: 'organizer' | 'participant';
  wishlist: Array<{
    title: string;
    description: string;
    priceHint: string;
    link?: string;
  }>;
}

const DEMO_MEMBERS: DemoMember[] = [
  {
    slug: 'claire',
    name: 'Claire Bennett',
    city: 'Seattle',
    role: 'organizer',
    wishlist: [
      {
        title: 'Ceramic pour-over coffee dripper',
        description: 'Matte forest green or cream stoneware, size 02 for morning brews.',
        priceHint: '$32',
        link: 'https://example.com/coffee-dripper',
      },
      {
        title: 'Merino wool hiking socks',
        description: 'Medium crew length in charcoal or pine green.',
        priceHint: '$24',
      },
    ],
  },
  {
    slug: 'daniel',
    name: 'Daniel Bennett',
    city: 'Seattle',
    role: 'participant',
    wishlist: [
      {
        title: 'Cast iron tortilla press',
        description: '8-inch heavy press for weekend tacos.',
        priceHint: '$38',
      },
      {
        title: 'Specialty whole-bean espresso roast',
        description: 'Medium-dark roast with chocolate or toasted nut notes.',
        priceHint: '$20',
      },
    ],
  },
  {
    slug: 'priya',
    name: 'Priya Nair',
    city: 'Chicago',
    role: 'participant',
    wishlist: [
      {
        title: 'Linen-bound recipe journal',
        description: 'Lay-flat pages to archive family recipes and notes.',
        priceHint: '$28',
      },
      {
        title: 'Loose-leaf Assam & cardamom tea tin',
        description: 'Fragrant black tea blend for winter afternoons.',
        priceHint: '$22',
      },
    ],
  },
  {
    slug: 'marcus',
    name: 'Marcus Cole',
    city: 'Boston',
    role: 'participant',
    wishlist: [
      {
        title: 'Pocket brass compass or notebook',
        description: 'Dot-grid A6 travel notebook with fountain-pen friendly paper.',
        priceHint: '$26',
      },
      {
        title: 'Artisanal dark chocolate bar trio',
        description: '70% cacao or higher, sea salt or orange peel.',
        priceHint: '$24',
      },
    ],
  },
  {
    slug: 'hannah',
    name: 'Hannah Park',
    city: 'Denver',
    role: 'participant',
    wishlist: [
      {
        title: 'Beeswax taper candles set',
        description: 'Unscented warm ivory or pine tapers for dinner table.',
        priceHint: '$30',
      },
      {
        title: 'Puzzle: Winter Alpine Village (1000 pcs)',
        description: 'Matte finish pieces for snowy weekend evenings.',
        priceHint: '$25',
      },
    ],
  },
  {
    slug: 'noah',
    name: 'Noah Rivera',
    city: 'Austin',
    role: 'participant',
    wishlist: [
      {
        title: 'Smoked chili crisp gift jar',
        description: 'Small-batch spicy chili oil for eggs and noodles.',
        priceHint: '$18',
      },
      {
        title: 'Insulated stainless camp mug',
        description: '12oz matte slate or burgundy lid mug.',
        priceHint: '$30',
      },
    ],
  },
];

export function isDemoEmail(email: string): boolean {
  return /^demo-[a-z0-9-]+@secretsanta\.local$/.test(email);
}

export function ensureDemoExchange(db: Database.Database, options?: { reset?: boolean }): {
  exchangeId: string;
  organizerUserId: string;
  inviteCode: string;
} {
  const existing = db
    .prepare(`SELECT id, organizer_id, invite_code FROM exchanges WHERE is_demo = 1 LIMIT 1`)
    .get() as { id: string; organizer_id: string; invite_code: string } | undefined;

  if (existing && !options?.reset) {
    return {
      exchangeId: existing.id,
      organizerUserId: existing.organizer_id,
      inviteCode: existing.invite_code,
    };
  }

  const runSeed = db.transaction(() => {
    if (existing && options?.reset) {
      db.prepare(`DELETE FROM exchanges WHERE id = ? AND is_demo = 1`).run(existing.id);
    }

    const now = new Date().toISOString();
    const userIdsBySlug = new Map<string, string>();
    const participantIdsBySlug = new Map<string, string>();

    for (const member of DEMO_MEMBERS) {
      const email = `demo-${member.slug}@secretsanta.local`;
      const existingUser = db
        .prepare(`SELECT id FROM users WHERE email = ?`)
        .get(email) as { id: string } | undefined;

      if (existingUser) {
        userIdsBySlug.set(member.slug, existingUser.id);
      } else {
        const uid = generateId();
        // Random unreachable password for demo accounts — switching happens strictly via /api/demo/switch for is_demo=1.
        const randomSecret = crypto.randomBytes(24).toString('hex');
        const demoUsername = `demo-${member.slug}`;
        db.prepare(
          `INSERT INTO users (id, name, username, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(uid, member.name, demoUsername, email, hashPassword(randomSecret), now);
        userIdsBySlug.set(member.slug, uid);
      }
    }

    const organizerUserId = userIdsBySlug.get('claire')!;
    const exchangeId = generateId();
    const inviteCode = generateUniqueCode(db);

    db.prepare(
      `INSERT INTO exchanges (id, name, budget_cents, currency, exchange_date, invite_code, organizer_id, status, draw_version, notes, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, 1, ?)`,
    ).run(
      exchangeId,
      DEMO_EXCHANGE_MARKER_NAME,
      4500,
      'USD',
      '2026-12-25',
      inviteCode,
      organizerUserId,
      'Optional sample exchange across six cities with couple and sibling pairing restrictions.',
      now,
    );

    for (const member of DEMO_MEMBERS) {
      const pid = generateId();
      const uid = userIdsBySlug.get(member.slug)!;
      db.prepare(
        `INSERT INTO participants (id, exchange_id, user_id, display_name, role, status, joined_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
      ).run(pid, exchangeId, uid, `${member.name} (${member.city})`, member.role, now);
      participantIdsBySlug.set(member.slug, pid);

      for (const item of member.wishlist) {
        db.prepare(
          `INSERT INTO wishlists (id, exchange_id, participant_id, title, description, link, price_hint, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          generateId(),
          exchangeId,
          pid,
          item.title,
          item.description,
          item.link ?? null,
          item.priceHint,
          now,
          now,
        );
      }
    }

    // Add realistic pairing restrictions:
    // 1. Claire <-> Daniel (Couple, mutual)
    // 2. Priya <-> Hannah (Siblings, mutual)
    // 3. Marcus -> Noah (One-way: Marcus already bought for Noah last year)
    const addRestriction = db.prepare(
      `INSERT INTO restrictions (id, exchange_id, giver_participant_id, receiver_participant_id, is_mutual, reason, created_by_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    addRestriction.run(
      generateId(),
      exchangeId,
      participantIdsBySlug.get('claire')!,
      participantIdsBySlug.get('daniel')!,
      1,
      'Couple',
      organizerUserId,
      now,
    );
    addRestriction.run(
      generateId(),
      exchangeId,
      participantIdsBySlug.get('priya')!,
      participantIdsBySlug.get('hannah')!,
      1,
      'Siblings',
      organizerUserId,
      now,
    );
    addRestriction.run(
      generateId(),
      exchangeId,
      participantIdsBySlug.get('marcus')!,
      participantIdsBySlug.get('noah')!,
      0,
      'Matched last year (one-way)',
      organizerUserId,
      now,
    );

    db.prepare(
      `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
       VALUES (?, ?, 'demo_seeded', 'Loaded optional sample exchange with 6 participants and 3 pairing restrictions.', 0, 6, ?)`,
    ).run(generateId(), exchangeId, now);

    return { exchangeId, organizerUserId, inviteCode };
  });

  return runSeed();
}

function generateUniqueCode(db: Database.Database): string {
  for (let i = 0; i < 10; i++) {
    const code = generateInviteCode();
    const exists = db.prepare(`SELECT 1 FROM exchanges WHERE invite_code = ?`).get(code);
    if (!exists) return code;
  }
  return `NOEL-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

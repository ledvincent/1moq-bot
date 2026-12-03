import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Every module's tables, so drizzle-kit (drizzle.config.ts) and the client see them all.
export * from '../../access/schema.ts';

// The owner's settings, owned by the platform module.
export const appSetting = pgTable('app_setting', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

import { db, schema } from '../db/client.js';

/** Switches the Super Admin can change without redeploying */
export const DEFAULT_SETTINGS: { softDelete: boolean } = {
  /** deleting a book moves it to the trash (restorable) instead of erasing it */
  softDelete: true,
};

export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export async function getSettings() {
  const rows = await db.select().from(schema.settings);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out as { softDelete: boolean };
}

export async function setSetting<K extends SettingKey>(key: K, value: (typeof DEFAULT_SETTINGS)[K]) {
  await db.insert(schema.settings).values({ key, value }).onDuplicateKeyUpdate({ set: { value } });
}

export async function softDeleteEnabled() {
  return (await getSettings()).softDelete;
}

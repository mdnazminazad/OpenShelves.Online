import { eq, or, sql, type SQL } from 'drizzle-orm';
import { db, schema } from '../db/client.js';

const { books, categories } = schema;

/** books filed under this category or under one of its sub-categories */
export function inCategory(categoryId: string): SQL {
  return or(eq(books.categoryId, categoryId), sql`${books.categoryId} IN (SELECT c.id FROM ${categories} c WHERE c.parent_id = ${categoryId})`)!;
}

/** the category's own id followed by its sub-categories' */
export async function categoryFamily(categoryId: string): Promise<string[]> {
  const children = await db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, categoryId));
  return [categoryId, ...children.map((c) => c.id)];
}

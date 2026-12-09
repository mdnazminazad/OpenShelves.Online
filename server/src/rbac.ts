import type { Role } from './db/schema.js';

export const PERMISSIONS = [
  'books:read',
  'books:create',
  'books:update', // every field of a book, including status and category
  'books:edit_content', // description and cover only
  'books:feature',
  'books:delete',
  'taxonomy:read',
  'taxonomy:manage', // authors and categories
  'media:upload',
  'media:delete',
  'activity:view',
  'users:manage',
  'visuals:edit', // homepage visuals: edit the draft and preview it
  'visuals:publish', // publish, schedule, reset
  'homepage:edit', // homepage content: edit the draft and preview it
  'homepage:publish', // publish, schedule, revert, reset
  'settings:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: PERMISSIONS,
  librarian: [
    'books:read',
    'books:create',
    'books:update',
    'books:edit_content',
    'books:feature',
    'books:delete',
    'taxonomy:read',
    'taxonomy:manage',
    'media:upload',
    'media:delete',
    'activity:view',
  ],
  content_editor: ['books:read', 'books:edit_content', 'books:feature', 'taxonomy:read', 'media:upload', 'activity:view', 'visuals:edit', 'homepage:edit'],
};

export const can = (role: Role, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);

export const permissionsOf = (role: Role) => [...ROLE_PERMISSIONS[role]];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Admin',
  librarian: 'Librarian',
  content_editor: 'Content Editor',
};

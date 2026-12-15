import type { Role } from './db/schema.js';

export const PERMISSIONS = [
  'books:read',
  'books:create',
  'books:update', // every field of a book, including status and category
  'books:edit_content', // description and cover only
  'books:feature',
  'books:delete',
  'comics:read',
  'comics:create', // upload files and make draft comics
  'comics:update', // every field, the pages and the cover
  'comics:publish', // change status to Published, set access and rights
  'comics:delete',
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
    'comics:read',
    'comics:create',
    'comics:update',
    'comics:publish',
    'comics:delete',
    'taxonomy:read',
    'taxonomy:manage',
    'media:upload',
    'media:delete',
    'activity:view',
  ],
  // runs the public homepage (text, sections, banners, visuals: edit, publish and revert) and book content, but can neither delete books nor manage people
  content_editor: ['books:read', 'comics:read', 'books:edit_content', 'books:feature', 'taxonomy:read', 'media:upload', 'activity:view', 'visuals:edit', 'visuals:publish', 'homepage:edit', 'homepage:publish'],
};

export const can = (role: Role, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);

export const permissionsOf = (role: Role) => [...ROLE_PERMISSIONS[role]];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Admin',
  librarian: 'Librarian',
  content_editor: 'Content Editor',
};

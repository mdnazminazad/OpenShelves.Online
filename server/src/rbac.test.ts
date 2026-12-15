import { describe, expect, it } from 'vitest';
import { can, permissionsOf, PERMISSIONS } from './rbac.js';

describe('role permissions', () => {
  it('gives the Super Admin everything', () => {
    for (const p of PERMISSIONS) expect(can('super_admin', p)).toBe(true);
  });

  it('lets a Librarian run the library but not the staff', () => {
    for (const p of ['books:create', 'books:update', 'books:delete', 'taxonomy:manage', 'media:delete'] as const) expect(can('librarian', p)).toBe(true);
    expect(can('librarian', 'users:manage')).toBe(false);
    // the homepage belongs to the Content Editor, not the Librarian
    for (const p of ['homepage:edit', 'homepage:publish', 'visuals:edit', 'visuals:publish', 'settings:manage'] as const) expect(can('librarian', p)).toBe(false);
  });

  it('limits a Content Editor to content on existing books', () => {
    expect(permissionsOf('content_editor').sort()).toEqual(['activity:view', 'books:edit_content', 'books:feature', 'books:read', 'comics:read', 'homepage:edit', 'homepage:publish', 'media:upload', 'taxonomy:read', 'visuals:edit', 'visuals:publish']);
    for (const p of ['books:create', 'books:update', 'books:delete', 'comics:create', 'comics:update', 'comics:publish', 'comics:delete', 'taxonomy:manage', 'media:delete', 'users:manage', 'settings:manage'] as const) {
      expect(can('content_editor', p)).toBe(false);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { can, permissionsOf, PERMISSIONS } from './rbac.js';

describe('role permissions', () => {
  it('gives the Super Admin everything', () => {
    for (const p of PERMISSIONS) expect(can('super_admin', p)).toBe(true);
  });

  it('lets a Librarian run the library but not the staff', () => {
    for (const p of ['books:create', 'books:update', 'books:delete', 'taxonomy:manage', 'media:delete'] as const) expect(can('librarian', p)).toBe(true);
    expect(can('librarian', 'users:manage')).toBe(false);
  });

  it('limits a Content Editor to content on existing books', () => {
    expect(permissionsOf('content_editor').sort()).toEqual(['activity:view', 'books:edit_content', 'books:feature', 'books:read', 'media:upload', 'taxonomy:read', 'visuals:edit', 'homepage:edit']);
    for (const p of ['books:create', 'books:update', 'books:delete', 'taxonomy:manage', 'media:delete', 'users:manage', 'visuals:publish', 'homepage:publish', 'settings:manage'] as const) {
      expect(can('content_editor', p)).toBe(false);
    }
  });
});

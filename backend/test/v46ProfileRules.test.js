import test from 'node:test';
import assert from 'node:assert/strict';
import { profilePatchSchema } from '../src/lib/profileRules.js';

test('Profile: only display name is writable', () => {
  const parsed = profilePatchSchema.safeParse({ name: '  Nguyễn Long  ' });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.name, 'Nguyễn Long');
  assert.equal(profilePatchSchema.safeParse({name:'A'}).success, false);
  assert.equal(profilePatchSchema.safeParse({name:'   '}).success, false);
  assert.equal(profilePatchSchema.safeParse({name:'x'.repeat(101)}).success, false);
  assert.equal(profilePatchSchema.safeParse({name:'Long', email:'other@example.com'}).success, false);
  assert.equal(profilePatchSchema.safeParse({name:'Long', passwordHash:'hash'}).success, false);
  assert.equal(profilePatchSchema.safeParse({}).success, false);
});

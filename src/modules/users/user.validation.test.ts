import assert from 'node:assert/strict';
import test from 'node:test';
import { loginSchema, registerSchema } from './user.validation.js';

test('registration normalizes email and accepts valid scalar fields', () => {
  const result = registerSchema.safeParse({
    name: ' Test Customer ',
    email: ' NEXT0.TEST@example.com ',
    password: 'NEXTO-Test-2026',
  });
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.name, 'Test Customer');
    assert.equal(result.data.email, 'next0.test@example.com');
  }
});

test('registration rejects NoSQL operator objects as email', () => {
  const result = registerSchema.safeParse({
    name: 'Test Customer',
    email: { $gt: '' },
    password: 'NEXTO-Test-2026',
  });
  assert.equal(result.success, false);
});

test('registration rejects client-supplied role escalation and unknown fields', () => {
  const result = registerSchema.safeParse({
    name: 'Test Admin',
    email: 'admin@example.com',
    password: 'NEXTO-Test-2026',
    role: 'admin',
  });
  assert.equal(result.success, false);
});

test('login rejects NoSQL operator objects and extra fields', () => {
  assert.equal(loginSchema.safeParse({ email: { $ne: null }, password: 'anything' }).success, false);
  assert.equal(loginSchema.safeParse({ email: 'user@example.com', password: 'anything', role: 'admin' }).success, false);
});

test('login accepts a valid email/password pair without registration-only password rules', () => {
  assert.equal(loginSchema.safeParse({ email: ' USER@example.com ', password: 'short' }).success, true);
});

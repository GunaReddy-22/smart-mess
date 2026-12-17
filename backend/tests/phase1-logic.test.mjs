import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

test('Prisma schema defines all 5 Phase 1 tables and critical unique constraints', () => {
  const schema = fs.readFileSync(path.join(projectRoot, 'backend/prisma/schema.prisma'), 'utf8');

  for (const table of ['students', 'meal_logs', 'mess_config', 'staff_users', 'audit_logs']) {
    assert.match(schema, new RegExp(`@@map\\("${table}"\\)`), `Missing table mapping: ${table}`);
  }

  // Opaque QR token & student identity uniqueness
  assert.match(schema, /rollNumber\s+String\s+@unique/);
  assert.match(schema, /collegeEmail\s+String\s+@unique/);
  assert.match(schema, /qrToken\s+String\s+@unique/);

  // Atomic race-condition prevention compound unique index
  assert.match(schema, /@@unique\(\[rollNumber,\s*date,\s*mealType\]/);
});

test('Sample roster CSV contains both valid rows and expected validation error cases', () => {
  const csv = fs.readFileSync(path.join(projectRoot, 'sample-data/hostel_allotment_sample.csv'), 'utf8');
  const lines = csv.trim().split(/\r?\n/);
  const headers = lines[0].split(',');

  assert.deepEqual(headers, ['rollNumber', 'name', 'collegeEmail', 'allottedMess']);
  assert.equal(lines.length - 1, 14, 'Expected 14 sample student rows');

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
  const validMesses = new Set(['MESS_A', 'MESS_B']);
  const seenRolls = new Set();

  let validCount = 0;
  let errorCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const [roll, name, email, mess] = lines[i].split(',').map((s) => s.trim());
    if (!roll || !name || !email || !emailRegex.test(email) || !validMesses.has(mess) || seenRolls.has(roll)) {
      errorCount += 1;
    } else {
      seenRolls.add(roll);
      validCount += 1;
    }
  }

  assert.equal(validCount, 8, 'Expected 8 valid student rows in sample CSV');
  assert.equal(errorCount, 6, 'Expected 6 intentional error rows in sample CSV');
});

test('OTP HMAC-SHA256 hashing and timing-safe verification work deterministically', () => {
  const secret = 'test-secret';
  const hashOtp = (roll, otp) =>
    crypto.createHmac('sha256', secret).update(`${roll.toUpperCase()}:${otp}`).digest('hex');

  const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  assert.match(otp, /^\d{6}$/);

  const h1 = hashOtp('me23b041', otp);
  const h2 = hashOtp('ME23B041', otp);
  const wrong = hashOtp('ME23B041', otp === '000000' ? '111111' : '000000');

  assert.equal(crypto.timingSafeEqual(Buffer.from(h1, 'hex'), Buffer.from(h2, 'hex')), true);
  assert.equal(crypto.timingSafeEqual(Buffer.from(h1, 'hex'), Buffer.from(wrong, 'hex')), false);
});

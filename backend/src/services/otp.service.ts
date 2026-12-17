import crypto from 'crypto';
import { env } from '../config/env';
import { redis, RedisKeys } from '../lib/redis';

export const OTP_TTL_SECONDS = 300; // 5 minutes
export const OTP_COOLDOWN_SECONDS = 60; // 1 request per 60 seconds
export const OTP_MAX_HOURLY_PER_ROLL = 5; // max 5 per hour per roll number
export const OTP_MAX_HOURLY_PER_IP = 25; // IP-level throttling
export const OTP_MAX_ATTEMPTS = 3; // invalidated after 3 failed attempts

export interface OtpStoreRecord {
  hash: string;
  attempts: number;
  createdAt: number;
}

export function generateNumericOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtp(rollNumber: string, otp: string): string {
  return crypto
    .createHmac('sha256', env.otpHmacSecret)
    .update(`${rollNumber.toUpperCase()}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(rollNumber: string, otp: string, expectedHash: string): boolean {
  const candidate = hashOtp(rollNumber, otp);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface RateLimitResult {
  allowed: boolean;
  code?: 'OTP_COOLDOWN' | 'OTP_HOURLY_LIMIT' | 'IP_RATE_LIMIT';
  retryAfterSeconds?: number;
  message?: string;
}

/**
 * Checks Redis rate limits: 60s resend cooldown per roll number,
 * max 5 per hour per roll number, and IP-level hourly throttling.
 */
export async function checkAndIncrementOtpRateLimits(
  rollNumber: string,
  clientIp: string
): Promise<RateLimitResult> {
  const cooldownKey = RedisKeys.otpCooldown(rollNumber);
  const cooldownTtl = await redis.ttl(cooldownKey);
  if (cooldownTtl > 0) {
    return {
      allowed: false,
      code: 'OTP_COOLDOWN',
      retryAfterSeconds: cooldownTtl,
      message: `Please wait ${cooldownTtl} seconds before requesting a new code.`,
    };
  }

  const hourlyKey = RedisKeys.otpHourlyCount(rollNumber);
  const hourlyCount = Number((await redis.get(hourlyKey)) ?? 0);
  if (hourlyCount >= OTP_MAX_HOURLY_PER_ROLL) {
    const ttl = await redis.ttl(hourlyKey);
    return {
      allowed: false,
      code: 'OTP_HOURLY_LIMIT',
      retryAfterSeconds: ttl > 0 ? ttl : 3600,
      message: 'Maximum OTP requests reached for this hour. Please try again later.',
    };
  }

  const ipKey = RedisKeys.otpIpCount(clientIp);
  const ipCount = Number((await redis.get(ipKey)) ?? 0);
  if (ipCount >= OTP_MAX_HOURLY_PER_IP) {
    const ttl = await redis.ttl(ipKey);
    return {
      allowed: false,
      code: 'IP_RATE_LIMIT',
      retryAfterSeconds: ttl > 0 ? ttl : 3600,
      message: 'Too many OTP requests from this network. Please wait before trying again.',
    };
  }

  // Record counters atomically
  const pipeline = redis.multi();
  pipeline.set(cooldownKey, '1', 'EX', OTP_COOLDOWN_SECONDS);
  pipeline.incr(hourlyKey);
  if (hourlyCount === 0) pipeline.expire(hourlyKey, 3600);
  pipeline.incr(ipKey);
  if (ipCount === 0) pipeline.expire(ipKey, 3600);
  await pipeline.exec();

  return { allowed: true };
}

export async function storeOtp(rollNumber: string, otp: string): Promise<void> {
  const record: OtpStoreRecord = {
    hash: hashOtp(rollNumber, otp),
    attempts: 0,
    createdAt: Date.now(),
  };
  await redis.set(RedisKeys.otp(rollNumber), JSON.stringify(record), 'EX', OTP_TTL_SECONDS);
}

export type VerifyOtpResult =
  | { ok: true }
  | {
      ok: false;
      code: 'OTP_EXPIRED_OR_MISSING' | 'OTP_INVALID' | 'OTP_MAX_ATTEMPTS';
      remainingAttempts: number;
      message: string;
    };

export async function validateStoredOtp(rollNumber: string, otp: string): Promise<VerifyOtpResult> {
  const key = RedisKeys.otp(rollNumber);
  const raw = await redis.get(key);
  if (!raw) {
    return {
      ok: false,
      code: 'OTP_EXPIRED_OR_MISSING',
      remainingAttempts: 0,
      message: 'Code expired or not requested. Request a new 6-digit code.',
    };
  }

  const record = JSON.parse(raw) as OtpStoreRecord;

  if (verifyOtpHash(rollNumber, otp, record.hash)) {
    await redis.del(key);
    return { ok: true };
  }

  const nextAttempts = record.attempts + 1;
  const remainingAttempts = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);

  if (nextAttempts >= OTP_MAX_ATTEMPTS) {
    await redis.del(key);
    return {
      ok: false,
      code: 'OTP_MAX_ATTEMPTS',
      remainingAttempts: 0,
      message: 'Too many incorrect tries. This code has been invalidated — request a new code.',
    };
  }

  // Preserve remaining TTL while incrementing failed attempt count
  const remainingTtl = await redis.ttl(key);
  const updated: OtpStoreRecord = { ...record, attempts: nextAttempts };
  await redis.set(key, JSON.stringify(updated), 'EX', remainingTtl > 0 ? remainingTtl : OTP_TTL_SECONDS);

  return {
    ok: false,
    code: 'OTP_INVALID',
    remainingAttempts,
    message: `Incorrect code. ${remainingAttempts} ${remainingAttempts === 1 ? 'try' : 'tries'} left.`,
  };
}

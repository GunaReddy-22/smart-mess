import Redis from 'ioredis';
import { env } from '../config/env';

export const redis = new Redis(env.redisUrl, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: true,
});

redis.on('error', (err) => {
  console.error('[Redis] Connection error:', err.message);
});

redis.on('connect', () => {
  console.log('[Redis] Connected');
});

export const RedisKeys = {
  otp: (rollNumber: string) => `otp:code:${rollNumber.toUpperCase()}`,
  otpCooldown: (rollNumber: string) => `otp:cooldown:${rollNumber.toUpperCase()}`,
  otpHourlyCount: (rollNumber: string) => `otp:hourly:${rollNumber.toUpperCase()}`,
  otpIpCount: (ip: string) => `otp:ip:${ip}`,
  rosterPreviewBatch: (batchId: string) => `roster:preview:${batchId}`,
  mealScanSet: (date: string, mealType: string) => `meal:${date}:${mealType}`,
} as const;

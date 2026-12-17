import http from 'http';
import bcrypt from 'bcryptjs';
import { AssignedMessScope, MealType, StaffRole } from '@prisma/client';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';
import { attachLiveHeadcountWs } from './lib/ws';

async function ensureInitialBootstrapData() {
  const staffCount = await prisma.staffUser.count();
  if (staffCount === 0) {
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'ocw_admin_dev123';
    const [adminHash, vendorAHash, vendorBHash] = await Promise.all([
      bcrypt.hash(adminPassword, 12),
      bcrypt.hash('vendor_a_dev123', 12),
      bcrypt.hash('vendor_b_dev123', 12),
    ]);

    const admin = await prisma.staffUser.create({
      data: {
        username: 'ocw_admin',
        passwordHash: adminHash,
        role: StaffRole.OCW_ADMIN,
        assignedMess: AssignedMessScope.ALL,
      },
    });

    await prisma.staffUser.createMany({
      data: [
        {
          username: 'MESS_A_VENDOR',
          passwordHash: vendorAHash,
          role: StaffRole.VENDOR,
          assignedMess: AssignedMessScope.MESS_A,
        },
        {
          username: 'MESS_B_VENDOR',
          passwordHash: vendorBHash,
          role: StaffRole.VENDOR,
          assignedMess: AssignedMessScope.MESS_B,
        },
      ],
    });

    const configCount = await prisma.messConfig.count();
    if (configCount === 0) {
      await prisma.messConfig.createMany({
        data: [
          { mealType: MealType.BREAKFAST, startTime: '07:30', endTime: '09:30', skipCutoffHours: 3, isActive: true, updatedById: admin.id },
          { mealType: MealType.LUNCH, startTime: '12:30', endTime: '14:30', skipCutoffHours: 3, isActive: true, updatedById: admin.id },
          { mealType: MealType.SNACKS, startTime: '17:00', endTime: '18:00', skipCutoffHours: 1, isActive: true, updatedById: admin.id },
          { mealType: MealType.DINNER, startTime: '20:00', endTime: '21:30', skipCutoffHours: 3, isActive: true, updatedById: admin.id },
        ],
      });
    }
    console.log('[Bootstrap] Initialized default OCW admin, vendors, and meal windows');
  }
}

async function bootstrap() {
  try {
    await prisma.$connect();
    console.log('[PostgreSQL] Connected');
    await ensureInitialBootstrapData();
  } catch (err) {
    console.error('[PostgreSQL] Initial connection failed:', err);
  }

  try {
    await redis.connect();
  } catch (err) {
    console.error('[Redis] Initial connection failed:', err);
  }

  const app = createApp();
  const server = http.createServer(app);
  attachLiveHeadcountWs(server);

  server.listen(env.port, () => {
    console.log(`[Mess Pass API] Complete server running on http://localhost:${env.port}`);
    console.log(`[Mess Pass WS]  Live headcount channel at ws://localhost:${env.port}/ws/live-headcount`);
  });
}

bootstrap();

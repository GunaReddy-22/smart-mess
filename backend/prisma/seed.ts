import { PrismaClient, MealType, MessId, StaffRole, AssignedMessScope, StudentStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Mess Pass Phase 1 database...');

  // 1. Seed Staff Accounts (OCW Admin + Mess A & Mess B Vendors)
  const adminHash = await bcrypt.hash('ocw_admin_dev123', 12);
  const vendorAHash = await bcrypt.hash('vendor_a_dev123', 12);
  const vendorBHash = await bcrypt.hash('vendor_b_dev123', 12);

  const ocwAdmin = await prisma.staffUser.upsert({
    where: { username: 'ocw_admin' },
    update: {},
    create: {
      username: 'ocw_admin',
      passwordHash: adminHash,
      role: StaffRole.OCW_ADMIN,
      assignedMess: AssignedMessScope.ALL,
    },
  });

  await prisma.staffUser.upsert({
    where: { username: 'MESS_A_VENDOR' },
    update: {},
    create: {
      username: 'MESS_A_VENDOR',
      passwordHash: vendorAHash,
      role: StaffRole.VENDOR,
      assignedMess: AssignedMessScope.MESS_A,
    },
  });

  await prisma.staffUser.upsert({
    where: { username: 'MESS_B_VENDOR' },
    update: {},
    create: {
      username: 'MESS_B_VENDOR',
      passwordHash: vendorBHash,
      role: StaffRole.VENDOR,
      assignedMess: AssignedMessScope.MESS_B,
    },
  });

  // 2. Seed Standard Meal Windows (per UI Spec p.21)
  const defaultMealWindows: Array<{
    mealType: MealType;
    startTime: string;
    endTime: string;
    skipCutoffHours: number;
  }> = [
    { mealType: MealType.BREAKFAST, startTime: '07:30', endTime: '09:30', skipCutoffHours: 3 },
    { mealType: MealType.LUNCH, startTime: '12:30', endTime: '14:30', skipCutoffHours: 3 },
    { mealType: MealType.SNACKS, startTime: '17:00', endTime: '18:00', skipCutoffHours: 1 },
    { mealType: MealType.DINNER, startTime: '20:00', endTime: '21:30', skipCutoffHours: 3 },
  ];

  for (const w of defaultMealWindows) {
    await prisma.messConfig.upsert({
      where: { mealType: w.mealType },
      update: {},
      create: {
        ...w,
        isActive: true,
        updatedById: ocwAdmin.id,
      },
    });
  }

  // 3. Seed Sample Students (matches UI spec mockups)
  const sampleStudents = [
    { rollNumber: 'ME23B041', name: 'Aarav Mehta', collegeEmail: 'me23b041@college.edu.in', allottedMess: MessId.MESS_A, status: StudentStatus.ACTIVE },
    { rollNumber: 'ME23B042', name: 'Isha Kapoor', collegeEmail: 'me23b042@college.edu.in', allottedMess: MessId.MESS_B, status: StudentStatus.ACTIVE },
    { rollNumber: 'ME23B043', name: 'Rohan Bhatt', collegeEmail: 'me23b043@college.edu.in', allottedMess: MessId.MESS_A, status: StudentStatus.REBATE },
    { rollNumber: 'ME23B044', name: 'Tanvi Joshi', collegeEmail: 'me23b044@college.edu.in', allottedMess: MessId.MESS_B, status: StudentStatus.ACTIVE },
    { rollNumber: 'ME23B045', name: 'Yash Verma', collegeEmail: 'me23b045@college.edu.in', allottedMess: MessId.MESS_A, status: StudentStatus.SUSPENDED },
  ];

  for (const s of sampleStudents) {
    await prisma.student.upsert({
      where: { rollNumber: s.rollNumber },
      update: {},
      create: s,
    });
  }

  console.log('Seed complete:');
  console.log('  OCW Admin:     ocw_admin / ocw_admin_dev123');
  console.log('  Mess A Vendor: MESS_A_VENDOR / vendor_a_dev123');
  console.log('  Mess B Vendor: MESS_B_VENDOR / vendor_b_dev123');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

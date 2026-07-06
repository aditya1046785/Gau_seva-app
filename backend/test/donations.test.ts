import { after, before, test } from 'node:test';
import * as assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { DonationsService } from '../src/donations/donations.service';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SponsorshipsService } from '../src/sponsorships/sponsorships.service';
import { AdminService } from '../src/admin/admin.service';
import { NgoInfoService } from '../src/ngo-info/ngo-info.service';
import { NgoInfoController } from '../src/ngo-info/ngo-info.controller';
import { UpdatesService } from '../src/updates/updates.service';
import { UpdatesController } from '../src/updates/updates.controller';
import { RolesGuard } from '../src/common/roles.guard';
import { Reflector } from '@nestjs/core';

process.env.JWT_ACCESS_SECRET = 'test_access_secret';
process.env.RAZORPAY_KEY_SECRET = 'test_razorpay_secret';
process.env.RAZORPAY_KEY_ID = 'rzp_test_key';

let app: any;
let donationsService: DonationsService;
let authService: AuthService;
let prisma: PrismaService;
let sponsorshipsService: SponsorshipsService;
let adminService: AdminService;
let ngoInfoService: NgoInfoService;
let ngoInfoController: NgoInfoController;
let updatesService: UpdatesService;
let updatesController: UpdatesController;
let testCowId: string;

before(async () => {
  const prismaClient = new PrismaClient();
  await prismaClient.certificate.deleteMany();
  await prismaClient.sponsorship.deleteMany();
  await prismaClient.donation.deleteMany();
  await prismaClient.refreshToken.deleteMany();
  await prismaClient.otpCode.deleteMany();
  await prismaClient.update.deleteMany();
  await prismaClient.$executeRawUnsafe('DELETE FROM NgoInfo');
  await prismaClient.user.deleteMany();
  await prismaClient.$disconnect();

  app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  donationsService = app.get(DonationsService);
  authService = app.get(AuthService);
  prisma = app.get(PrismaService);
  sponsorshipsService = app.get(SponsorshipsService);
  adminService = app.get(AdminService);
  ngoInfoService = app.get(NgoInfoService);
  ngoInfoController = app.get(NgoInfoController);
  updatesService = app.get(UpdatesService);
  updatesController = app.get(UpdatesController);

  const cow = await prisma.cow.create({
    data: {
      name: 'Test Cow',
      age: 6,
      gender: 'FEMALE',
      breed: 'Desi',
      weightKg: 280,
      healthStatus: 'Healthy',
      rescueDate: new Date('2024-01-12T00:00:00.000Z'),
      rescueLocation: 'Vrindavan',
      currentLocation: 'Vrindavan Gaushala',
      description: 'Test cow for sponsorship flows',
    },
  });

  testCowId = cow.id;

  await prisma.cowPhoto.create({
    data: {
      cowId: cow.id,
      url: 'https://example.com/test-cow.jpg',
      isPrimary: true,
    },
  });

  await prisma.sponsorshipPlanPricing.createMany({
    data: [
      { cowId: cow.id, plan: 'MONTHLY', priceInPaise: 210000 },
      { cowId: cow.id, plan: 'YEARLY', priceInPaise: 2100000 },
      { cowId: cow.id, plan: 'LIFETIME', priceInPaise: 5100000 },
    ],
  });
});

after(async () => {
  if (app) await app.close();
});

async function createUserAndGetId(email: string, phone: string) {
  const signup = await authService.signup('Test Donor', email, phone, 'password123');
  assert.ok(signup.userId);
  return signup.userId;
}

test('donation verification succeeds with valid signature and generates a certificate', async () => {
  const userId = await createUserAndGetId('donor1@example.com', '+919876543211');

  const initiate = await donationsService.initiate(userId, {
    amountInPaise: 110100,
    cause: 'GAU_SEVA',
    isRecurring: false,
  });

  assert.equal(initiate.amountInPaise, 110100);
  assert.match(initiate.razorpayOrderId, /^order_/);

  const razorpayPaymentId = 'pay_success_001';
  const razorpaySignature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${initiate.razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const verify = await donationsService.verify(userId, {
    razorpayOrderId: initiate.razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });

  assert.equal(verify.paymentStatus, 'SUCCESS');
  assert.match(verify.certificateUrl, /^(data:application\/pdf;base64,|https?:\/\/)/);

  const mine = await donationsService.listMine(userId);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].paymentStatus, 'SUCCESS');
  assert.equal(mine[0].certificateUrl, verify.certificateUrl);

  const certificate = await prisma.certificate.findFirst({
    where: { donationId: verify.donationId },
  });
  assert.ok(certificate);
  assert.equal(certificate?.pdfUrl, verify.certificateUrl);
});

test('tampered donation signature is rejected and donation does not become SUCCESS', async () => {
  const userId = await createUserAndGetId('donor2@example.com', '+919876543212');

  const initiate = await donationsService.initiate(userId, {
    amountInPaise: 50100,
    cause: 'ANNADAN',
    isRecurring: false,
  });

  await assert.rejects(
    donationsService.verify(userId, {
      razorpayOrderId: initiate.razorpayOrderId,
      razorpayPaymentId: 'pay_tampered_001',
      razorpaySignature: 'fake_signature',
    }),
    /Invalid Razorpay signature/,
  );

  const mine = await donationsService.listMine(userId);
  assert.equal(mine.length, 1);
  assert.match(mine[0].paymentStatus, /PENDING|FAILED/);
  assert.equal(mine[0].paymentStatus, 'FAILED');
  assert.equal(mine[0].certificateUrl, null);

  const donation = await prisma.donation.findUnique({
    where: { razorpayOrderId: initiate.razorpayOrderId },
  });
  assert.ok(donation);
  assert.equal(donation?.paymentStatus, 'FAILED');
});

test('sponsorship payment creates a sponsorship row and my sponsorships returns the linked cow', async () => {
  const userId = await createUserAndGetId('sponsor1@example.com', '+919876543213');

  const initiate = await sponsorshipsService.initiate(userId, {
    cowId: testCowId,
    plan: 'MONTHLY',
  });

  assert.equal(initiate.amountInPaise, 210000);

  const razorpayPaymentId = 'pay_sponsorship_monthly';
  const razorpaySignature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${initiate.razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const verify = await donationsService.verify(userId, {
    razorpayOrderId: initiate.razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    sponsorshipDetails: {
      cowId: testCowId,
      plan: 'MONTHLY',
    },
  });

  assert.equal(verify.paymentStatus, 'SUCCESS');

  const donation = await prisma.donation.findUnique({
    where: { id: verify.donationId },
  });
  assert.ok(donation);

  const sponsorship = await prisma.sponsorship.findUnique({
    where: { donationId: verify.donationId },
  });
  assert.ok(sponsorship);
  assert.equal(sponsorship?.userId, userId);
  assert.equal(sponsorship?.cowId, testCowId);
  assert.equal(sponsorship?.plan, 'MONTHLY');
  assert.equal(sponsorship?.status, 'ACTIVE');
  assert.ok(sponsorship?.startDate);
  assert.ok(sponsorship?.endDate);

  const expectedMonthlyEndDate = new Date(sponsorship!.startDate);
  expectedMonthlyEndDate.setMonth(expectedMonthlyEndDate.getMonth() + 1);
  assert.equal(sponsorship?.endDate?.toISOString().split('T')[0], expectedMonthlyEndDate.toISOString().split('T')[0]);

  const mine = await sponsorshipsService.listMine(userId);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].cow.id, testCowId);
  assert.equal(mine[0].cow.name, 'Test Cow');
  assert.equal(mine[0].cow.primaryPhotoUrl, 'https://example.com/test-cow.jpg');
  assert.equal(mine[0].plan, 'MONTHLY');
  assert.equal(mine[0].status, 'ACTIVE');
});

test('two different users can sponsor the same cow and lifetime sponsorship keeps endDate null', async () => {
  const firstUserId = await createUserAndGetId('sponsor2@example.com', '+919876543214');
  const secondUserId = await createUserAndGetId('sponsor3@example.com', '+919876543215');

  const firstInitiate = await sponsorshipsService.initiate(firstUserId, {
    cowId: testCowId,
    plan: 'YEARLY',
  });
  const firstSignature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${firstInitiate.razorpayOrderId}|pay_sponsorship_yearly`)
    .digest('hex');
  await donationsService.verify(firstUserId, {
    razorpayOrderId: firstInitiate.razorpayOrderId,
    razorpayPaymentId: 'pay_sponsorship_yearly',
    razorpaySignature: firstSignature,
    sponsorshipDetails: {
      cowId: testCowId,
      plan: 'YEARLY',
    },
  });

  const secondInitiate = await sponsorshipsService.initiate(secondUserId, {
    cowId: testCowId,
    plan: 'LIFETIME',
  });
  const secondSignature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${secondInitiate.razorpayOrderId}|pay_sponsorship_lifetime`)
    .digest('hex');
  const secondVerify = await donationsService.verify(secondUserId, {
    razorpayOrderId: secondInitiate.razorpayOrderId,
    razorpayPaymentId: 'pay_sponsorship_lifetime',
    razorpaySignature: secondSignature,
    sponsorshipDetails: {
      cowId: testCowId,
      plan: 'LIFETIME',
    },
  });

  const sponsorshipsForCow = await prisma.sponsorship.findMany({
    where: { cowId: testCowId },
    orderBy: { createdAt: 'asc' },
  });
  assert.ok(sponsorshipsForCow.length >= 3);

  const lifetimeSponsorship = await prisma.sponsorship.findUnique({
    where: { donationId: secondVerify.donationId },
  });
  assert.ok(lifetimeSponsorship);
  assert.equal(lifetimeSponsorship?.userId, secondUserId);
  assert.equal(lifetimeSponsorship?.endDate, null);

  const yearlySponsorship = sponsorshipsForCow.find((item) => item.userId === firstUserId && item.plan === 'YEARLY');
  assert.ok(yearlySponsorship);
  const expectedYearlyEndDate = new Date(yearlySponsorship!.startDate);
  expectedYearlyEndDate.setFullYear(expectedYearlyEndDate.getFullYear() + 1);
  assert.equal(yearlySponsorship?.endDate?.toISOString().split('T')[0], expectedYearlyEndDate.toISOString().split('T')[0]);

  const secondUserMine = await sponsorshipsService.listMine(secondUserId);
  assert.equal(secondUserMine.length, 1);
  assert.equal(secondUserMine[0].plan, 'LIFETIME');
  assert.equal(secondUserMine[0].endDate, null);
});

test('admin stats update immediately from live donation data and financial breakdown sums to 100', async () => {
  const adminUserId = await createUserAndGetId('admin1@example.com', '+919876543216');
  await prisma.user.update({
    where: { id: adminUserId },
    data: { role: 'ADMIN' },
  });

  const donorA = await createUserAndGetId('donor3@example.com', '+919876543217');
  const donorB = await createUserAndGetId('donor4@example.com', '+919876543218');

  const beforeOverview = await adminService.getOverview();
  const beforeBreakdown = await adminService.getFinancialBreakdown();

  const donation1 = await donationsService.initiate(donorA, {
    amountInPaise: 10000,
    cause: 'GAU_SEVA',
    isRecurring: false,
  });
  const signature1 = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${donation1.razorpayOrderId}|pay_stats_001`)
    .digest('hex');
  await donationsService.verify(donorA, {
    razorpayOrderId: donation1.razorpayOrderId,
    razorpayPaymentId: 'pay_stats_001',
    razorpaySignature: signature1,
  });

  const donation2 = await donationsService.initiate(donorB, {
    amountInPaise: 30000,
    cause: 'ANNADAN',
    isRecurring: false,
  });
  const signature2 = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET as string)
    .update(`${donation2.razorpayOrderId}|pay_stats_002`)
    .digest('hex');
  await donationsService.verify(donorB, {
    razorpayOrderId: donation2.razorpayOrderId,
    razorpayPaymentId: 'pay_stats_002',
    razorpaySignature: signature2,
  });

  const afterOverview = await adminService.getOverview();
  const afterBreakdown = await adminService.getFinancialBreakdown();

  assert.equal(
    afterOverview.totalDonationsInPaise - beforeOverview.totalDonationsInPaise,
    40000,
  );
  assert.equal(
    afterOverview.totalDonorCount - beforeOverview.totalDonorCount,
    2,
  );
  assert.equal(afterOverview.totalCowCount, beforeOverview.totalCowCount);
  assert.ok(afterOverview.monthlyDonationTrend.length >= beforeOverview.monthlyDonationTrend.length);

  const totalBreakdownPercentage = afterBreakdown.breakdown.reduce(
    (sum, item) => sum + item.percentage,
    0,
  );
  assert.equal(totalBreakdownPercentage, 100);
  assert.equal(
    afterBreakdown.totalIncomeInPaise - beforeBreakdown.totalIncomeInPaise,
    40000,
  );

  const gauSevaEntry = afterBreakdown.breakdown.find((item) => item.cause === 'GAU_SEVA');
  const annadanEntry = afterBreakdown.breakdown.find((item) => item.cause === 'ANNADAN');
  assert.ok(gauSevaEntry);
  assert.ok(annadanEntry);
  assert.ok(gauSevaEntry!.amountInPaise >= 10000);
  assert.ok(annadanEntry!.amountInPaise >= 30000);
});

test('ngo info is readable to donors, updateable by admins, and protected for non-admins', async () => {
  const donorId = await createUserAndGetId('donor5@example.com', '+919876543219');
  const adminId = await createUserAndGetId('admin2@example.com', '+919876543220');
  await prisma.user.update({
    where: { id: adminId },
    data: { role: 'ADMIN' },
  });

  const donorView = await ngoInfoService.getInfo();
  assert.equal(donorView.registeredName, 'Nirashraya Foundation');
  assert.ok(Array.isArray(donorView.documentUrls));

  const adminUpdate = await ngoInfoService.updateInfo({
    aboutText: 'Updated NGO description for admin edit coverage.',
    documentUrls: ['https://example.com/new-doc.pdf'],
  });
  assert.equal(adminUpdate.aboutText, 'Updated NGO description for admin edit coverage.');
  assert.deepEqual(adminUpdate.documentUrls, ['https://example.com/new-doc.pdf']);

  const donorLogin = await authService.loginWithPassword('donor5@example.com', 'password123');
  const adminLogin = await authService.loginWithPassword('admin2@example.com', 'password123');
  const reflector = app.get(Reflector);
  const rolesGuard = new RolesGuard(reflector);

  const donorContext = {
    getHandler: () => ngoInfoController.updateInfo,
    getClass: () => NgoInfoController,
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: `Bearer ${donorLogin.accessToken}` },
      }),
    }),
  } as any;

  const adminContext = {
    getHandler: () => ngoInfoController.updateInfo,
    getClass: () => NgoInfoController,
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: `Bearer ${adminLogin.accessToken}` },
      }),
    }),
  } as any;

  assert.equal(rolesGuard.canActivate(adminContext), true);
  assert.throws(() => rolesGuard.canActivate(donorContext), /Forbidden/);

  const persisted = await ngoInfoService.getInfo();
  assert.equal(persisted.aboutText, 'Updated NGO description for admin edit coverage.');
  assert.equal(donorId.length > 0, true);
});

test('admin can post an update, donors can see it, and soft-delete removes it from the list', async () => {
  const donorId = await createUserAndGetId('donor6@example.com', '+919876543221');
  const adminId = await createUserAndGetId('admin3@example.com', '+919876543222');
  await prisma.user.update({
    where: { id: adminId },
    data: { role: 'ADMIN' },
  });

  const donorLogin = await authService.loginWithPassword('donor6@example.com', 'password123');
  const adminLogin = await authService.loginWithPassword('admin3@example.com', 'password123');
  const reflector = app.get(Reflector);
  const rolesGuard = new RolesGuard(reflector);

  const adminContext = {
    getHandler: () => updatesController.create,
    getClass: () => UpdatesController,
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: `Bearer ${adminLogin.accessToken}` },
      }),
    }),
  } as any;

  const donorContext = {
    getHandler: () => updatesController.create,
    getClass: () => UpdatesController,
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: `Bearer ${donorLogin.accessToken}` },
      }),
    }),
  } as any;

  assert.equal(rolesGuard.canActivate(adminContext), true);
  assert.throws(() => rolesGuard.canActivate(donorContext), /Forbidden/);

  const created = await updatesService.create({
    title: '5 New Cows Rescued',
    imageUrl: 'https://example.com/update.jpg',
    body: 'New rescues arrived safely and are receiving care.',
  });

  assert.equal(created.title, '5 New Cows Rescued');

  const donorListBeforeDelete = await updatesService.list();
  assert.ok(donorId.length > 0);
  assert.equal(donorListBeforeDelete.length, 1);
  assert.equal(donorListBeforeDelete[0].id, created.id);
  assert.equal(donorListBeforeDelete[0].title, '5 New Cows Rescued');

  const deleteResult = await updatesService.softDelete(created.id);
  assert.equal(deleteResult.message, 'Update removed');

  const donorListAfterDelete = await updatesService.list();
  assert.equal(donorListAfterDelete.length, 0);

  const stored = await prisma.update.findUnique({ where: { id: created.id } });
  assert.ok(stored);
  assert.equal(stored?.isActive, false);
});

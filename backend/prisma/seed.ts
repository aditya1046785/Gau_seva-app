import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function seed() {
  console.log('Seeding NGO info...');
  await prisma.$executeRawUnsafe(`
    INSERT INTO NgoInfo (
      id, aboutText, registeredName, registrationNo, certificate12A, certificate80G, fcraNo, documentUrlsJson, createdAt, updatedAt
    )
    SELECT
      'default-ngo-info',
      'Nirashraya Foundation works for gau seva, rescue, rehabilitation, and compassionate community support with a focus on transparency and dignity.',
      'Nirashraya Foundation',
      'UDYAM-UP-15-0001234',
      'AAATN1234KE20215',
      'AAATN1234KF20215',
      '129910261',
      '["https://example.com/registration-certificate.pdf","https://example.com/80g-certificate.pdf"]',
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    WHERE NOT EXISTS (SELECT 1 FROM NgoInfo)
  `);

  console.log('Seeding cows...');
  for (let i = 1; i <= 60; i++) {
    const cow = await prisma.cow.create({
      data: {
        name: `Cow ${i}`,
        age: Math.floor(Math.random() * 10) + 1,
        gender: i % 2 === 0 ? 'FEMALE' : 'MALE',
        breed: 'Desi',
        weightKg: 200 + Math.floor(Math.random() * 100),
        healthStatus: 'Healthy',
        rescueDate: new Date(),
        rescueLocation: 'Gaushala ' + ((i % 5) + 1),
        currentLocation: 'Gaushala ' + ((i % 5) + 1),
        description: 'Backstory for cow ' + i,
      },
    });

    await prisma.cowPhoto.create({ data: { cowId: cow.id, url: `https://picsum.photos/seed/cow${i}/600/400`, isPrimary: true } });
    await prisma.sponsorshipPlanPricing.create({ data: { cowId: cow.id, plan: 'MONTHLY', priceInPaise: 210000 } });
    await prisma.sponsorshipPlanPricing.create({ data: { cowId: cow.id, plan: 'YEARLY', priceInPaise: 2100000 } });
  }
  console.log('Seeding complete');
}

seed().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());

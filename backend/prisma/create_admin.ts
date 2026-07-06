import { PrismaClient } from '@prisma/client';
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function run() {
  const hash = await bcrypt.hash('adminpass', 10);
  await prisma.user.create({ data: { name: 'Admin', email: 'admin@example.com', phone: '+919000000002', passwordHash: hash, role: 'ADMIN' } });
  console.log('admin created');
}

run().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());

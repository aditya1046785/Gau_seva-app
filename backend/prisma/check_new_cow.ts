import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
(async ()=>{
  const name = process.argv[2] || 'New Test Cow';
  const rows = await prisma.cow.findMany({ where: { name: { contains: name } } });
  console.log(JSON.stringify(rows, null, 2));
  await prisma.$disconnect();
})();

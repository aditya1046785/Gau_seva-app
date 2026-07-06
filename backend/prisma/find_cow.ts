import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
(async ()=>{
  const c = await prisma.cow.findFirst({ where: { name: 'New Cow' } });
  console.log(c ? JSON.stringify(c,null,2) : 'NOT FOUND');
  await prisma.$disconnect();
})();

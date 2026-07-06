import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
(async function(){
  const cow = await prisma.cow.findFirst();
  if (!cow) { console.log('no cow found'); process.exit(0); }
  await prisma.cow.update({ where: { id: cow.id }, data: { isActive: false } });
  console.log('soft-deleted', cow.id);
  await prisma.$disconnect();
})();

import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

async function main() {
  const prisma = new PrismaClient();
  try {
    const companies = [
      { slug: 'worexa', name: 'Worexa', dbName: 'hrms' },
      { slug: 'viyana', name: 'Viyana Production', dbName: 'hrms_viyana' },
    ];
    for (const c of companies) {
      await prisma.company.upsert({
        where: { slug: c.slug },
        update: { name: c.name, dbName: c.dbName },
        create: c,
      });
    }

    const worexa = await prisma.company.findUnique({ where: { slug: 'worexa' } });
    if (worexa) {
      const ceoEmail = 'worexatechnologies@gmail.com';
      const ceoPasswordHash = await bcrypt.hash('Worexa@123', 12);
      await prisma.user.upsert({
        where: {
          companyId_email: {
            companyId: worexa.id,
            email: ceoEmail,
          },
        },
        update: {
          name: 'Worexa CEO',
          role: 'ceo',
          status: 'active',
          designation: 'Chief Executive Officer',
          department: 'Executive Leadership',
          employeeCode: 'CEO001',
        },
        create: {
          companyId: worexa.id,
          name: 'Worexa CEO',
          email: ceoEmail,
          passwordHash: ceoPasswordHash,
          role: 'ceo',
          status: 'active',
          designation: 'Chief Executive Officer',
          department: 'Executive Leadership',
          employeeCode: 'CEO001',
        },
      });
    }

    console.log('Seed verified companies: worexa, viyana + Worexa CEO account');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

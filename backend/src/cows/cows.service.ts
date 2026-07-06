import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CowsService {
  constructor(private prisma: PrismaService) {}

  async list(page = 1, limit = 20, status?: string, search?: string, includeInactive = false) {
    const take = Math.min(limit, 100);
    const skip = (page - 1) * take;
    const where: any = {};
    if (!includeInactive) where.isActive = true;
    if (status) where.status = status;
    if (search) where.OR = [{ name: { contains: search, mode: 'insensitive' } }, { currentLocation: { contains: search, mode: 'insensitive' } }];

    const [totalCount, cows] = await Promise.all([
      this.prisma.cow.count({ where }),
      this.prisma.cow.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: { photos: { where: { isPrimary: true }, take: 1 } },
      }),
    ]);

    const data = cows.map(c => ({
      id: c.id,
      name: c.name,
      age: c.age,
      gender: c.gender,
      rescueDate: c.rescueDate.toISOString().split('T')[0],
      currentLocation: c.currentLocation,
      status: c.status,
      primaryPhotoUrl: c.photos && c.photos[0] ? c.photos[0].url : null,
    }));

    return { data, page, totalPages: Math.ceil(totalCount / take) || 1, totalCount };
  }

  async getById(id: string, includeInactive = false) {
    const cow = await this.prisma.cow.findUnique({
      where: { id },
      include: { photos: true, sponsorshipPlans: true },
    });
    if (!cow) return null;
    if (!includeInactive && !cow.isActive) return null;

    const activeSponsorCount = await this.prisma.sponsorship.count({ where: { cowId: id, status: 'ACTIVE' } }).catch(() => 0);

    return {
      id: cow.id,
      name: cow.name,
      age: cow.age,
      gender: cow.gender,
      breed: cow.breed,
      weightKg: cow.weightKg,
      healthStatus: cow.healthStatus,
      rescueDate: cow.rescueDate.toISOString().split('T')[0],
      rescueLocation: cow.rescueLocation,
      currentLocation: cow.currentLocation,
      description: cow.description,
      status: cow.status,
      photos: cow.photos.map(p => p.url),
      sponsorshipPlans: cow.sponsorshipPlans.map(p => ({ plan: p.plan, priceInPaise: p.priceInPaise })),
      activeSponsorCount,
    };
  }

  async create(data: any) {
    const cow = await this.prisma.cow.create({ data: {
      name: data.name,
      age: data.age,
      gender: data.gender,
      breed: data.breed,
      weightKg: data.weightKg,
      healthStatus: data.healthStatus ?? 'UNKNOWN',
      rescueDate: new Date(data.rescueDate),
      rescueLocation: data.rescueLocation,
      currentLocation: data.currentLocation,
      description: data.description,
    }});

    if (data.photoUrls && data.photoUrls.length) {
      for (const url of data.photoUrls) {
        await this.prisma.cowPhoto.create({ data: { cowId: cow.id, url, isPrimary: false } });
      }
      // mark first as primary
      await this.prisma.cowPhoto.updateMany({ where: { cowId: cow.id }, data: { isPrimary: false } });
      const firstPhoto = await this.prisma.cowPhoto.findFirst({ where: { cowId: cow.id } });
      if (firstPhoto) {
        await this.prisma.cowPhoto.update({ where: { id: firstPhoto.id }, data: { isPrimary: true } });
      }
    }

    if (data.sponsorshipPlans && data.sponsorshipPlans.length) {
      for (const sp of data.sponsorshipPlans) {
        await this.prisma.sponsorshipPlanPricing.create({ data: { cowId: cow.id, plan: sp.plan, priceInPaise: sp.priceInPaise } });
      }
    }

    return this.getById(cow.id, true);
  }

  async update(id: string, data: any) {
    const updateData: any = {};
    if (data.name) updateData.name = data.name;
    if (data.age) updateData.age = data.age;
    if (data.gender) updateData.gender = data.gender;
    if (data.breed) updateData.breed = data.breed;
    if (data.weightKg) updateData.weightKg = data.weightKg;
    if (data.healthStatus) updateData.healthStatus = data.healthStatus;
    if (data.rescueDate) updateData.rescueDate = new Date(data.rescueDate);
    if (data.rescueLocation) updateData.rescueLocation = data.rescueLocation;
    if (data.currentLocation) updateData.currentLocation = data.currentLocation;
    if (data.description) updateData.description = data.description;

    await this.prisma.cow.update({ where: { id }, data: updateData });

    if (data.photoUrls) {
      // replace photos
      await this.prisma.cowPhoto.deleteMany({ where: { cowId: id } });
      for (const url of data.photoUrls) {
        await this.prisma.cowPhoto.create({ data: { cowId: id, url, isPrimary: false } });
      }
      const first = await this.prisma.cowPhoto.findFirst({ where: { cowId: id } });
      if (first) await this.prisma.cowPhoto.update({ where: { id: first.id }, data: { isPrimary: true } });
    }

    if (data.sponsorshipPlans) {
      await this.prisma.sponsorshipPlanPricing.deleteMany({ where: { cowId: id } });
      for (const sp of data.sponsorshipPlans) {
        await this.prisma.sponsorshipPlanPricing.create({ data: { cowId: id, plan: sp.plan, priceInPaise: sp.priceInPaise } });
      }
    }

    return this.getById(id, true);
  }

  async softDelete(id: string) {
    await this.prisma.cow.update({ where: { id }, data: { isActive: false } });
    return { message: 'Cow removed' };
  }
}

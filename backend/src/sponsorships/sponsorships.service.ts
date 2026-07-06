import { BadRequestException, Injectable } from '@nestjs/common';
import { DonationsService } from '../donations/donations.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSponsorshipDto } from './dto/create-sponsorship.dto';

const ALLOWED_PLANS = new Set(['MONTHLY', 'YEARLY', 'LIFETIME']);

@Injectable()
export class SponsorshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly donationsService: DonationsService,
  ) {}

  async initiate(userId: string, dto: CreateSponsorshipDto) {
    if (!ALLOWED_PLANS.has(dto.plan)) {
      throw new BadRequestException('Invalid sponsorship plan');
    }

    const cow = await this.prisma.cow.findUnique({
      where: { id: dto.cowId },
      include: { sponsorshipPlans: true },
    });

    if (!cow || !cow.isActive) {
      throw new BadRequestException('Cow not found');
    }

    const pricing = cow.sponsorshipPlans.find((plan) => plan.plan === dto.plan);
    if (!pricing) {
      throw new BadRequestException('Sponsorship plan not configured for this cow');
    }

    return this.donationsService.initiate(userId, {
      amountInPaise: pricing.priceInPaise,
      cause: 'GAU_SEVA',
      isRecurring: dto.plan === 'MONTHLY',
    });
  }

  async listMine(userId: string) {
    const sponsorships = await this.prisma.sponsorship.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        cow: {
          include: {
            photos: {
              where: { isPrimary: true },
              take: 1,
            },
          },
        },
      },
    });

    return sponsorships.map((sponsorship) => ({
      id: sponsorship.id,
      cow: {
        id: sponsorship.cow.id,
        name: sponsorship.cow.name,
        primaryPhotoUrl: sponsorship.cow.photos[0]?.url ?? null,
      },
      plan: sponsorship.plan,
      status: sponsorship.status,
      startDate: sponsorship.startDate.toISOString().split('T')[0],
      endDate: sponsorship.endDate ? sponsorship.endDate.toISOString().split('T')[0] : null,
    }));
  }
}

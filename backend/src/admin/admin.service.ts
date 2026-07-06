import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type MonthlyTrendRow = {
  month_key: string;
  amount: bigint | number;
};

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview() {
    const [donationAggregate, donorGroups, totalCowCount, totalVolunteerCount, monthlyTrendRows] =
      await Promise.all([
        this.prisma.donation.aggregate({
          where: { paymentStatus: 'SUCCESS' },
          _sum: { amountInPaise: true },
        }),
        this.prisma.donation.groupBy({
          by: ['userId'],
          where: { paymentStatus: 'SUCCESS' },
        }),
        this.prisma.cow.count({ where: { isActive: true } }),
        this.prisma.user.count({ where: { role: 'VOLUNTEER', isActive: true } }),
        this.prisma.$queryRaw<MonthlyTrendRow[]>(Prisma.sql`
          SELECT
            substr(createdAt, 1, 7) AS month_key,
            SUM(amountInPaise) AS amount
          FROM Donation
          WHERE paymentStatus = 'SUCCESS'
          GROUP BY month_key
          ORDER BY month_key ASC
        `),
      ]);

    return {
      totalDonationsInPaise: donationAggregate._sum.amountInPaise ?? 0,
      totalDonorCount: donorGroups.length,
      totalCowCount,
      totalVolunteerCount,
      monthlyDonationTrend: monthlyTrendRows.map((row) => ({
        month: this.formatMonthLabel(row.month_key),
        amountInPaise: Number(row.amount),
      })),
    };
  }

  async getFinancialBreakdown() {
    const causeGroups = await this.prisma.donation.groupBy({
      by: ['cause'],
      where: { paymentStatus: 'SUCCESS' },
      _sum: { amountInPaise: true },
      orderBy: { cause: 'asc' },
    });

    const totalIncomeInPaise = causeGroups.reduce(
      (sum, group) => sum + (group._sum.amountInPaise ?? 0),
      0,
    );

    const breakdownBase = causeGroups.map((group) => {
      const amountInPaise = group._sum.amountInPaise ?? 0;
      const exactPercentage = totalIncomeInPaise === 0 ? 0 : (amountInPaise * 100) / totalIncomeInPaise;
      return {
        cause: group.cause,
        amountInPaise,
        floorPercentage: Math.floor(exactPercentage),
        remainder: exactPercentage - Math.floor(exactPercentage),
      };
    });

    const percentageRemainder = Math.max(
      0,
      100 - breakdownBase.reduce((sum, item) => sum + item.floorPercentage, 0),
    );

    const ranked = [...breakdownBase].sort((a, b) => {
      if (b.remainder !== a.remainder) return b.remainder - a.remainder;
      return b.amountInPaise - a.amountInPaise;
    });

    const bonusMap = new Map<string, number>();
    ranked.forEach((item, index) => {
      bonusMap.set(item.cause, index < percentageRemainder ? 1 : 0);
    });

    return {
      totalIncomeInPaise,
      breakdown: breakdownBase.map((item) => ({
        cause: item.cause,
        amountInPaise: item.amountInPaise,
        percentage: item.floorPercentage + (bonusMap.get(item.cause) ?? 0),
      })),
    };
  }

  private formatMonthLabel(monthKey: string) {
    const [year, month] = monthKey.split('-').map((value) => Number(value));
    const date = new Date(Date.UTC(year, month - 1, 1));
    return date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  }
}

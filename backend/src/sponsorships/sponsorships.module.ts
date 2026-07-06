import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DonationsModule } from '../donations/donations.module';
import { SponsorshipsController } from './sponsorships.controller';
import { SponsorshipsService } from './sponsorships.service';

@Module({
  imports: [PrismaModule, DonationsModule],
  controllers: [SponsorshipsController],
  providers: [SponsorshipsService],
})
export class SponsorshipsModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';
import { CowsModule } from './cows/cows.module';
import { DonationsModule } from './donations/donations.module';
import { SponsorshipsModule } from './sponsorships/sponsorships.module';
import { NgoInfoModule } from './ngo-info/ngo-info.module';
import { UpdatesModule } from './updates/updates.module';

@Module({
  imports: [PrismaModule, AuthModule, AdminModule, CowsModule, DonationsModule, SponsorshipsModule, NgoInfoModule, UpdatesModule],
  controllers: [],
  providers: [],
})
export class AppModule {}

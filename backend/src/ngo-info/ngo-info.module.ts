import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NgoInfoController } from './ngo-info.controller';
import { NgoInfoService } from './ngo-info.service';

@Module({
  imports: [PrismaModule],
  controllers: [NgoInfoController],
  providers: [NgoInfoService],
  exports: [NgoInfoService],
})
export class NgoInfoModule {}

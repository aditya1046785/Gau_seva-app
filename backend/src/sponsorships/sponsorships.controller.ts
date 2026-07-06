import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard';
import { CreateSponsorshipDto } from './dto/create-sponsorship.dto';
import { SponsorshipsService } from './sponsorships.service';

@Controller('sponsorships')
@UseGuards(JwtAuthGuard)
export class SponsorshipsController {
  constructor(private readonly sponsorshipsService: SponsorshipsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Req() req: any, @Body() dto: CreateSponsorshipDto) {
    return this.sponsorshipsService.initiate(req.user.id, dto);
  }

  @Get('my')
  async mySponsorships(@Req() req: any) {
    return this.sponsorshipsService.listMine(req.user.id);
  }
}

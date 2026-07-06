import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard';
import { DonationsService } from './donations.service';
import { InitiateDonationDto } from './dto/initiate-donation.dto';
import { VerifyDonationDto } from './dto/verify-donation.dto';

@Controller('donations')
@UseGuards(JwtAuthGuard)
export class DonationsController {
  constructor(private readonly donationsService: DonationsService) {}

  @Post('initiate')
  @HttpCode(HttpStatus.OK)
  async initiate(@Req() req: any, @Body() dto: InitiateDonationDto) {
    return this.donationsService.initiate(req.user.id, dto);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  async verify(@Req() req: any, @Body() dto: VerifyDonationDto) {
    return this.donationsService.verify(req.user.id, dto);
  }

  @Get('my')
  async myDonations(@Req() req: any) {
    return this.donationsService.listMine(req.user.id);
  }
}

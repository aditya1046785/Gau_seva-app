import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { UpdateNgoInfoDto } from './dto/update-ngo-info.dto';
import { NgoInfoService } from './ngo-info.service';

@Controller('ngo-info')
@UseGuards(JwtAuthGuard)
export class NgoInfoController {
  constructor(private readonly ngoInfoService: NgoInfoService) {}

  @Get()
  async getInfo() {
    return this.ngoInfoService.getInfo();
  }

  @Patch()
  @UseGuards(RolesGuard)
  @Roles('admin')
  async updateInfo(@Body() dto: UpdateNgoInfoDto) {
    return this.ngoInfoService.updateInfo(dto);
  }
}

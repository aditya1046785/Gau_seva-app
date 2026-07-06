import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreateUpdateDto } from './dto/create-update.dto';
import { UpdatesService } from './updates.service';

@Controller('updates')
@UseGuards(JwtAuthGuard)
export class UpdatesController {
  constructor(private readonly updatesService: UpdatesService) {}

  @Get()
  async list() {
    return this.updatesService.list();
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('admin')
  async create(@Body() dto: CreateUpdateDto) {
    return this.updatesService.create(dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string) {
    return this.updatesService.softDelete(id);
  }
}

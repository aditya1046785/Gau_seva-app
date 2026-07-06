import { Controller, Get, Query, Param, UseGuards, Req, Post, Body, Patch, Delete, HttpCode, HttpStatus } from '@nestjs/common';
import { CowsService } from './cows.service';
import { JwtAuthGuard } from '../common/jwt.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateCowDto } from './dto/create-cow.dto';
import { UpdateCowDto } from './dto/update-cow.dto';

@Controller('cows')
@UseGuards(JwtAuthGuard)
export class CowsController {
  constructor(private service: CowsService) {}

  @Get()
  async list(@Query('page') page = '1', @Query('limit') limit = '20', @Query('status') status?: string, @Query('search') search?: string, @Req() req?: any) {
    const p = parseInt(page as string, 10) || 1;
    const l = parseInt(limit as string, 10) || 20;
    const includeInactive = req.user && req.user.role === 'ADMIN';
    return this.service.list(p, l, status, search, includeInactive);
  }

  @Get(':id')
  async get(@Param('id') id: string, @Req() req?: any) {
    const includeInactive = req.user && req.user.role === 'ADMIN';
    const cow = await this.service.getById(id, includeInactive);
    if (!cow) return { statusCode: 404, message: 'Not found' };
    return cow;
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('admin')
  async create(@Body() dto: CreateCowDto) {
    return this.service.create(dto);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles('admin')
  async update(@Param('id') id: string, @Body() dto: UpdateCowDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string) {
    return this.service.softDelete(id);
  }
}

import { Controller, Get, UseGuards } from '@nestjs/common';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(RolesGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('test')
  @Roles('admin')
  test() {
    return { message: 'admin access granted' };
  }

  @Get('stats/overview')
  @Roles('admin')
  async overview() {
    return this.adminService.getOverview();
  }

  @Get('stats/financial-breakdown')
  @Roles('admin')
  async financialBreakdown() {
    return this.adminService.getFinancialBreakdown();
  }
}

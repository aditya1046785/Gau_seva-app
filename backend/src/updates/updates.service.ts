import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUpdateDto } from './dto/create-update.dto';

@Injectable()
export class UpdatesService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const updates = await this.prisma.update.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });

    return updates.map((item) => ({
      id: item.id,
      title: item.title,
      imageUrl: item.imageUrl,
      body: item.body,
      createdAt: item.createdAt.toISOString().split('T')[0],
    }));
  }

  async create(dto: CreateUpdateDto) {
    const update = await this.prisma.update.create({
      data: {
        title: dto.title,
        imageUrl: dto.imageUrl,
        body: dto.body,
      },
    });

    return {
      id: update.id,
      title: update.title,
      imageUrl: update.imageUrl,
      body: update.body,
      createdAt: update.createdAt.toISOString().split('T')[0],
    };
  }

  async softDelete(id: string) {
    await this.prisma.update.update({
      where: { id },
      data: { isActive: false },
    });

    return { message: 'Update removed' };
  }
}

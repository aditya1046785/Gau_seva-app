import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateNgoInfoDto } from './dto/update-ngo-info.dto';

const DEFAULT_NGO_INFO = {
  aboutText:
    'Nirashraya Foundation is dedicated to gau seva, compassionate rescue, and community welfare initiatives that support vulnerable animals and people with dignity.',
  registeredName: 'Nirashraya Foundation',
  registrationNo: 'UDYAM-UP-15-0001234',
  certificate12A: 'AAATN1234KE20215',
  certificate80G: 'AAATN1234KF20215',
  fcraNo: '129910261',
  documentUrls: ['https://example.com/ngo-registration.pdf'],
};

type NgoInfoRow = {
  id: string;
  aboutText: string;
  registeredName: string;
  registrationNo: string;
  certificate12A: string;
  certificate80G: string;
  fcraNo: string;
  documentUrlsJson: string;
};

@Injectable()
export class NgoInfoService {
  constructor(private readonly prisma: PrismaService) {}

  async getInfo() {
    const ngoInfo = await this.ensureInfo();
    return this.toResponse(ngoInfo);
  }

  async updateInfo(dto: UpdateNgoInfoDto) {
    const ngoInfo = await this.ensureInfo();

    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE NgoInfo
      SET
        aboutText = ${dto.aboutText ?? ngoInfo.aboutText},
        registeredName = ${dto.registeredName ?? ngoInfo.registeredName},
        registrationNo = ${dto.registrationNo ?? ngoInfo.registrationNo},
        certificate12A = ${dto.certificate12A ?? ngoInfo.certificate12A},
        certificate80G = ${dto.certificate80G ?? ngoInfo.certificate80G},
        fcraNo = ${dto.fcraNo ?? ngoInfo.fcraNo},
        documentUrlsJson = ${dto.documentUrls !== undefined ? JSON.stringify(dto.documentUrls) : ngoInfo.documentUrlsJson},
        updatedAt = ${new Date()}
      WHERE id = ${ngoInfo.id}
    `);

    const updated = await this.ensureInfo();
    return this.toResponse(updated);
  }

  async ensureInfo() {
    const existing = await this.findFirst();
    if (existing) return existing;

    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO NgoInfo (
        id, aboutText, registeredName, registrationNo, certificate12A, certificate80G, fcraNo, documentUrlsJson, createdAt, updatedAt
      ) VALUES (
        ${randomUUID()},
        ${DEFAULT_NGO_INFO.aboutText},
        ${DEFAULT_NGO_INFO.registeredName},
        ${DEFAULT_NGO_INFO.registrationNo},
        ${DEFAULT_NGO_INFO.certificate12A},
        ${DEFAULT_NGO_INFO.certificate80G},
        ${DEFAULT_NGO_INFO.fcraNo},
        ${JSON.stringify(DEFAULT_NGO_INFO.documentUrls)},
        ${new Date()},
        ${new Date()}
      )
    `);

    return this.findFirst();
  }

  private async findFirst() {
    const rows = await this.prisma.$queryRaw<NgoInfoRow[]>(Prisma.sql`
      SELECT id, aboutText, registeredName, registrationNo, certificate12A, certificate80G, fcraNo, documentUrlsJson
      FROM NgoInfo
      ORDER BY createdAt ASC
      LIMIT 1
    `);

    return rows[0] ?? null;
  }

  private toResponse(ngoInfo: NgoInfoRow) {
    return {
      aboutText: ngoInfo.aboutText,
      registeredName: ngoInfo.registeredName,
      registrationNo: ngoInfo.registrationNo,
      certificate12A: ngoInfo.certificate12A,
      certificate80G: ngoInfo.certificate80G,
      fcraNo: ngoInfo.fcraNo,
      documentUrls: this.parseDocumentUrls(ngoInfo.documentUrlsJson),
    };
  }

  private parseDocumentUrls(value: string) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

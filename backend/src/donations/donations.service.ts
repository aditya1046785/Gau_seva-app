import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { InitiateDonationDto } from './dto/initiate-donation.dto';
import { VerifyDonationDto } from './dto/verify-donation.dto';

const DEFAULT_NGO_INFO = {
  registeredName: 'Nirashraya Foundation',
  registrationNo: 'UDYAM-UP-15-0001234',
  certificate12A: 'AAATN1234KE20215',
  certificate80G: 'AAATN1234KF20215',
  fcraNo: '129910261',
  about: 'Nirashraya Foundation supports gau seva and community welfare initiatives.',
  documentUrlsJson: '[]',
};

@Injectable()
export class DonationsService {
  private readonly logger = new Logger(DonationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async initiate(userId: string, dto: InitiateDonationDto) {
    if (!Number.isInteger(dto.amountInPaise) || dto.amountInPaise <= 0) {
      throw new BadRequestException('amountInPaise must be a positive integer');
    }

    const razorpayOrderId = await this.createOrderId(dto.amountInPaise, dto.cause);

    const donation = await this.prisma.donation.create({
      data: {
        userId,
        amountInPaise: dto.amountInPaise,
        cause: dto.cause,
        isRecurring: Boolean(dto.isRecurring),
        razorpayOrderId,
        paymentStatus: 'PENDING',
      },
    });

    return {
      razorpayOrderId: donation.razorpayOrderId,
      amountInPaise: donation.amountInPaise,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_local',
    };
  }

  async createPaymentOrder(amountInPaise: number, cause: string) {
    return this.createOrderId(amountInPaise, cause);
  }

  async verify(userId: string, dto: VerifyDonationDto) {
    const donation = await this.prisma.donation.findUnique({
      where: { razorpayOrderId: dto.razorpayOrderId },
      include: { user: true, certificate: true },
    });

    if (!donation || donation.userId !== userId) {
      throw new BadRequestException('Donation not found for order');
    }

    if (!this.isValidSignature(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature)) {
      await this.prisma.donation.update({
        where: { id: donation.id },
        data: {
          razorpayPaymentId: dto.razorpayPaymentId,
          razorpaySignature: dto.razorpaySignature,
          paymentStatus: donation.paymentStatus === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
        },
      });
      this.logger.warn(`Rejected donation verification for order ${dto.razorpayOrderId}: signature mismatch`);
      throw new BadRequestException('Invalid Razorpay signature');
    }

    const ngoInfo = await this.loadNgoInfo();

    const verifiedDonation = await this.prisma.$transaction(async (tx) => {
      const updatedDonation = await tx.donation.update({
        where: { id: donation.id },
        data: {
          razorpayPaymentId: dto.razorpayPaymentId,
          razorpaySignature: dto.razorpaySignature,
          paymentStatus: 'SUCCESS',
        },
      });

      if (dto.sponsorshipDetails) {
        const existingSponsorship = await tx.sponsorship.findUnique({
          where: { donationId: updatedDonation.id },
        });

        if (!existingSponsorship) {
          const startDate = new Date();
          await tx.sponsorship.create({
            data: {
              userId,
              cowId: dto.sponsorshipDetails.cowId,
              plan: dto.sponsorshipDetails.plan,
              status: 'ACTIVE',
              startDate,
              endDate: this.calculateSponsorshipEndDate(startDate, dto.sponsorshipDetails.plan),
              donationId: updatedDonation.id,
            },
          });
        }
      }

      return updatedDonation;
    });

    const certificate = donation.certificate ?? (await this.createCertificateRecord(verifiedDonation.id));
    const pdfBuffer = this.buildCertificatePdf({
      donorName: donation.user.name || 'Donor',
      amountInPaise: verifiedDonation.amountInPaise,
      cause: verifiedDonation.cause,
      donatedAt: verifiedDonation.createdAt,
      certificateNumber: certificate.certificateNumber,
      certificate80G: ngoInfo.certificate80G,
      ngoName: ngoInfo.registeredName,
    });
    const certificateUrl = await this.uploadCertificatePdf(certificate.certificateNumber, pdfBuffer);

    await this.prisma.$transaction([
      this.prisma.certificate.update({
        where: { id: certificate.id },
        data: { pdfUrl: certificateUrl },
      }),
    ]);

    return {
      donationId: verifiedDonation.id,
      paymentStatus: 'SUCCESS',
      certificateUrl,
    };
  }

  async listMine(userId: string) {
    const donations = await this.prisma.donation.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { certificate: true },
    });

    return donations.map((donation) => ({
      id: donation.id,
      amountInPaise: donation.amountInPaise,
      cause: donation.cause,
      paymentStatus: donation.paymentStatus,
      createdAt: donation.createdAt.toISOString().split('T')[0],
      certificateUrl: donation.certificate?.pdfUrl ?? null,
    }));
  }

  private async createOrderId(amountInPaise: number, cause: string) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (keyId && keySecret) {
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const response = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `donation_${Date.now()}`,
            notes: { cause },
          }),
        });

        if (response.ok) {
          const payload = await response.json() as { id?: string };
          if (payload.id) return payload.id;
        } else {
          this.logger.warn(`Razorpay order creation failed with status ${response.status}; falling back to local order id`);
        }
      } catch (error) {
        this.logger.warn(`Razorpay order creation failed: ${String(error)}`);
      }
    }

    return `order_local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  private isValidSignature(orderId: string, paymentId: string, signature: string) {
    const secret = process.env.RAZORPAY_KEY_SECRET || 'razorpay_test_secret';
    const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    const receivedBuffer = Buffer.from(signature || '', 'utf8');
    return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
  }

  private loadNgoInfo() {
    return this.prisma
      .$queryRaw<Array<{
        registeredName: string;
        registrationNo: string;
        certificate12A: string;
        certificate80G: string;
        fcraNo: string;
        aboutText: string;
        documentUrlsJson: string;
      }>>(Prisma.sql`
        SELECT registeredName, registrationNo, certificate12A, certificate80G, fcraNo, aboutText, documentUrlsJson
        FROM NgoInfo
        ORDER BY createdAt ASC
        LIMIT 1
      `)
      .then((ngoInfo) => {
        const first = ngoInfo[0];
        if (first) {
          return {
            registeredName: first.registeredName,
            registrationNo: first.registrationNo,
            certificate12A: first.certificate12A,
            certificate80G: first.certificate80G,
            fcraNo: first.fcraNo,
            about: first.aboutText,
            documentUrlsJson: first.documentUrlsJson,
          };
        }

        return {
          registeredName: process.env.NGO_REGISTERED_NAME || DEFAULT_NGO_INFO.registeredName,
          registrationNo: process.env.NGO_REGISTRATION_NO || DEFAULT_NGO_INFO.registrationNo,
          certificate12A: process.env.NGO_CERTIFICATE_12A || DEFAULT_NGO_INFO.certificate12A,
          certificate80G: process.env.NGO_CERTIFICATE_80G || DEFAULT_NGO_INFO.certificate80G,
          fcraNo: process.env.NGO_FCRA_NO || DEFAULT_NGO_INFO.fcraNo,
          about: process.env.NGO_ABOUT || DEFAULT_NGO_INFO.about,
          documentUrlsJson: DEFAULT_NGO_INFO.documentUrlsJson,
        };
      });
  }

  private async createCertificateRecord(donationId: string) {
    return this.prisma.certificate.create({
      data: {
        donationId,
        pdfUrl: '',
        certificateNumber: `80G-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      },
    });
  }

  private calculateSponsorshipEndDate(startDate: Date, plan: string) {
    const endDate = new Date(startDate);
    if (plan === 'MONTHLY') {
      endDate.setMonth(endDate.getMonth() + 1);
      return endDate;
    }
    if (plan === 'YEARLY') {
      endDate.setFullYear(endDate.getFullYear() + 1);
      return endDate;
    }
    return null;
  }

  private buildCertificatePdf(input: {
    donorName: string;
    amountInPaise: number;
    cause: string;
    donatedAt: Date;
    certificateNumber: string;
    certificate80G: string;
    ngoName: string;
  }) {
    const lines = [
      input.ngoName,
      'Donation Certificate',
      `Certificate No: ${input.certificateNumber}`,
      `Donor: ${input.donorName}`,
      `Amount: INR ${(input.amountInPaise / 100).toFixed(2)}`,
      `Cause: ${input.cause}`,
      `Date: ${input.donatedAt.toISOString().split('T')[0]}`,
      `80G Number: ${input.certificate80G}`,
    ];

    const contentStream = [
      'BT',
      '/F1 18 Tf',
      '50 760 Td',
      `(${this.escapePdfText(lines[0])}) Tj`,
      '0 -30 Td',
      '/F1 16 Tf',
      `(${this.escapePdfText(lines[1])}) Tj`,
      '0 -40 Td',
      '/F1 12 Tf',
      ...lines.slice(2).flatMap((line) => [`(${this.escapePdfText(line)}) Tj`, '0 -22 Td']),
      'ET',
    ].join('\n');

    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
      '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      `5 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];
    for (const object of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += `${object}\n`;
    }

    const xrefStart = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (const offset of offsets) {
      pdf += `${offset.toString().padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

    return Buffer.from(pdf, 'utf8');
  }

  private escapePdfText(value: string) {
    return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  private async uploadCertificatePdf(certificateNumber: string, pdfBuffer: Buffer) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (cloudName && apiKey && apiSecret) {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const publicId = `certificates/${certificateNumber}`;
      const signatureBase = `folder=certificates&public_id=${publicId}&resource_type=raw&timestamp=${timestamp}${apiSecret}`;
      const signature = createHash('sha1').update(signatureBase).digest('hex');
      const formData = new FormData();
      const uint8Array = new Uint8Array(pdfBuffer);
      formData.append('file', new Blob([uint8Array], { type: 'application/pdf' }), `${certificateNumber}.pdf`);
      formData.append('api_key', apiKey);
      formData.append('timestamp', timestamp);
      formData.append('public_id', publicId);
      formData.append('folder', 'certificates');
      formData.append('resource_type', 'raw');
      formData.append('signature', signature);

      try {
        const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`, {
          method: 'POST',
          body: formData,
        });
        if (response.ok) {
          const payload = await response.json() as { secure_url?: string };
          if (payload.secure_url) return payload.secure_url;
        } else {
          this.logger.warn(`Cloudinary upload failed with status ${response.status}; falling back to data URL`);
        }
      } catch (error) {
        this.logger.warn(`Cloudinary upload failed: ${String(error)}`);
      }
    }

    return `data:application/pdf;base64,${pdfBuffer.toString('base64')}`;
  }
}

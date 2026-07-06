import { Injectable, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RATE_LIMIT_MAX = 3;

const otpRequests: Record<string, number[]> = {} // phone -> timestamps

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService) {}

  async signup(name: string, email: string, phone: string, password: string) {
    const existing = await this.prisma.user.findFirst({ where: { OR: [{ email }, { phone }] } });
    if (existing) throw new BadRequestException('Email or phone already exists');
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.prisma.user.create({ data: { name, email, phone, passwordHash } });
    return { userId: user.id, message: 'Account created. Please verify OTP or log in.' };
  }

  private recordOtpRequest(phone: string) {
    const now = Date.now();
    otpRequests[phone] = (otpRequests[phone] || []).filter(ts => now - ts < OTP_RATE_LIMIT_WINDOW_MS);
    otpRequests[phone].push(now);
    return otpRequests[phone].length;
  }

  private otpRequestCount(phone: string) {
    const now = Date.now();
    return (otpRequests[phone] || []).filter(ts => now - ts < OTP_RATE_LIMIT_WINDOW_MS).length;
  }

  private async sendSmsViaMsg91(phone: string, message: string) {
    const apiKey = process.env.MSG91_API_KEY;
    if (!apiKey) return; // no-op in dev
    const url = `https://control.msg91.com/api/sendhttp.php?authkey=${encodeURIComponent(apiKey)}&mobiles=${encodeURIComponent(phone)}&message=${encodeURIComponent(message)}&sender=NRSHRY&route=4&country=91`;
    try {
      await fetch(url);
    } catch (e) {
      console.warn('MSG91 send failed', e);
    }
  }

  private generateOtpCode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  async requestOtp(phone: string) {
    const count = this.otpRequestCount(phone);
    if (count >= OTP_RATE_LIMIT_MAX) throw new BadRequestException('Rate limit exceeded');
    this.recordOtpRequest(phone);
    const code = this.generateOtpCode();
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    await this.prisma.otpCode.create({ data: { phone, code, expiresAt } });
    const message = `Your Nirashraya OTP is ${code}. It expires in 5 minutes.`;
    await this.sendSmsViaMsg91(phone, message);
    return { message: 'OTP sent' };
  }

  private signAccessToken(payload: object) {
    const secret = process.env.JWT_ACCESS_SECRET || 'dev_access_secret';
    return jwt.sign(payload, secret, { expiresIn: '15m' });
  }

  private async createRefreshToken(userId: string) {
    const token = uuidv4();
    const hashed = await bcrypt.hash(token, 10);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
    await this.prisma.refreshToken.create({ data: { userId, token: hashed, expiresAt } });
    return token;
  }

  async verifyOtp(phone: string, code: string) {
    const otp = await this.prisma.otpCode.findFirst({ where: { phone, code, consumed: false }, orderBy: { createdAt: 'desc' } });
    if (!otp) throw new BadRequestException('Invalid or expired code');
    if (otp.expiresAt < new Date()) throw new BadRequestException('Invalid or expired code');
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumed: true } });

    // find or create user by phone
    let user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user) {
      user = await this.prisma.user.create({ data: { name: '', email: `${phone.replace(/\D/g,'')}@placeholder.local`, phone } });
    }

    const accessToken = this.signAccessToken({ sub: user.id, role: user.role });
    const refreshToken = await this.createRefreshToken(user.id);
    return { accessToken, refreshToken, user: { id: user.id, name: user.name, role: user.role } };
  }

  async loginWithPassword(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) throw new UnauthorizedException('Invalid credentials');
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid credentials');
    const accessToken = this.signAccessToken({ sub: user.id, role: user.role });
    const refreshToken = await this.createRefreshToken(user.id);
    return { accessToken, refreshToken, user: { id: user.id, name: user.name, role: user.role } };
  }

  async refresh(refreshTokenRaw: string) {
    const now = new Date();
    const candidates = await this.prisma.refreshToken.findMany({ where: { revoked: false } });
    for (const cand of candidates) {
      if (cand.expiresAt < now) continue;
      const match = await bcrypt.compare(refreshTokenRaw, cand.token);
      if (match) {
        const user = await this.prisma.user.findUnique({ where: { id: cand.userId } });
        if (!user) throw new UnauthorizedException('Invalid token');
        const accessToken = this.signAccessToken({ sub: user.id, role: user.role });
        return { accessToken, user: { id: user.id, name: user.name, role: user.role } };
      }
    }
    throw new UnauthorizedException('Invalid or expired refresh token');
  }

  async logout(refreshTokenRaw: string) {
    const candidates = await this.prisma.refreshToken.findMany({ where: {} });
    for (const cand of candidates) {
      const match = await bcrypt.compare(refreshTokenRaw, cand.token);
      if (match) {
        await this.prisma.refreshToken.update({ where: { id: cand.id }, data: { revoked: true } });
        return { message: 'Logged out' };
      }
    }
    // treat unknown token as success for idempotency
    return { message: 'Logged out' };
  }
}

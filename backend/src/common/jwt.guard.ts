import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const auth = req.headers['authorization'];
    if (!auth) throw new UnauthorizedException('Missing token');
    const parts = auth.split(' ');
    if (parts.length !== 2) throw new UnauthorizedException('Invalid token');
    const token = parts[1];
    try {
      const secret = process.env.JWT_ACCESS_SECRET || 'dev_access_secret';
      const payload: any = jwt.verify(token, secret);
      req.user = { id: payload.sub, role: payload.role || payload.role };
      return true;
    } catch (e) {
      throw new UnauthorizedException('Invalid token');
    }
  }
}

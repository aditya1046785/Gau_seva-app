import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import * as jwt from 'jsonwebtoken';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles) return true;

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
      const requiredLower = requiredRoles.map(r => (r || '').toString().toLowerCase());
      const userRole = (req.user.role || '').toString().toLowerCase();
      if (!requiredLower.includes(userRole)) throw new ForbiddenException('Forbidden');
      return true;
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      throw new UnauthorizedException('Invalid token');
    }
  }
}

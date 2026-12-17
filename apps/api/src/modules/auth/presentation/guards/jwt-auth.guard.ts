import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { IS_PUBLIC_KEY } from '../../../../core/decorators/public.decorator';
import { AuthService } from '../../application/services/auth.service';

export interface JwtClaims {
  sub: string;
  jti?: string;
  iat?: number;
  iat_ms?: number;
  exp?: number;
  email: string;
  name: string;
  role: 'hr' | 'ceo' | 'employee';
  company_id: string;
  company_db: string;
  company_name: string;
  company_slug: string;
}

@Injectable()
export class JwtAuthGuard {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required.');
    }

    let claims: JwtClaims;
    try {
      claims = await this.jwtService.verifyAsync<JwtClaims>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Authentication required.');
    }

    if (!claims?.sub || !claims?.company_id) {
      throw new UnauthorizedException('Authentication required.');
    }

    (req as any).user = await this.authService.resolveAuthenticatedActor(claims);
    return true;
  }

  private extractToken(req: Request): string | null {
    const cookieToken = req.cookies?.hrms_token;
    if (cookieToken && typeof cookieToken === 'string') return cookieToken;

    const authHeader = req.headers.authorization;
    if (authHeader && /^Bearer\s+(\S+)$/i.test(authHeader)) {
      return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    return null;
  }
}

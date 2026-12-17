import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './application/services/auth.service';
import { GoogleAuthService } from './application/services/google-auth.service';
import { PasswordResetService } from './application/services/password-reset.service';
import { AuthController } from './presentation/controllers/auth.controller';
import { JwtAuthGuard } from './presentation/guards/jwt-auth.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, GoogleAuthService, PasswordResetService, JwtAuthGuard],
  exports: [AuthService, GoogleAuthService, PasswordResetService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}

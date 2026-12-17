import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { DatabaseModule } from '../data/database.module';
import { userProviders } from './db/user.providers';
import { DirectorioActivoService } from './directorio-activo.service';

@Module({
  imports: [
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'your-secret-key',
      signOptions: { expiresIn: '24h' },
    }),
    DatabaseModule,
  ],
  controllers: [AuthController],
  providers: [...userProviders, DirectorioActivoService, AuthService],
  exports: [AuthService],
})
export class AuthModule {}

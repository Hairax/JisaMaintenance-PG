import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { LoginUserDto } from './dto/login-user.dto';
import { DirectorioActivoService } from './directorio-activo.service';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger('AuthService');

  constructor(
    @Inject('USER_REPOSITORY')
    private userRepository: Repository<User>,
    private jwtService: JwtService,
    private directorio: DirectorioActivoService,
  ) {}

  onModuleInit() {
    this.logger.log(`Active Directory: ${this.directorio.resumen()}`);
  }

  async validateUser(loginDto: LoginUserDto) {
    try {
      const user = await this.userRepository.findOne({
        where: { userName: loginDto.userName },
      });

      if (!user) {
        throw new UnauthorizedException('Usuario no encontrado');
      }

      if (!user.status) {
        throw new UnauthorizedException('Usuario inactivo');
      }

      // Primero el Active Directory (misma contraseña de Windows); si el
      // usuario no existe en el AD o el AD no responde, la contraseña local.
      // Ver directorio-activo.service.ts.
      const ad = await this.directorio.validar(
        user.userName,
        loginDto.password,
      );
      if (ad === 'invalido') {
        this.logger.log(`Ingreso rechazado por el AD: ${user.userName}`);
        throw new UnauthorizedException(
          'Contraseña incorrecta, o la cuenta de Windows está bloqueada, vencida o deshabilitada',
        );
      }
      if (ad !== 'valido') {
        const isPasswordValid = loginDto.password === user.password;
        if (!isPasswordValid) {
          throw new UnauthorizedException('Contraseña incorrecta');
        }
      }
      this.logger.log(
        `Ingreso de ${user.userName} con ${ad === 'valido' ? 'Active Directory' : 'contraseña local'}`,
      );

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { password, ...result } = user;
      return result;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Error al validar las credenciales');
    }
  }

  async login(loginDto: LoginUserDto) {
    const user = await this.validateUser(loginDto);

    const payload = {
      sub: user.id,
      userName: user.userName,
      role: user.cargo,
      email: user.email,
    };

    return {
      access_token: this.jwtService.sign(payload),
      user,
    };
  }

  async verifyToken(token?: string) {
    if (!token) throw new UnauthorizedException('Token requerido');
    let payload: { sub: number };
    try {
      payload = this.jwtService.verify<{ sub: number }>(token);
    } catch {
      throw new UnauthorizedException('Token inválido o expirado');
    }
    return this.validateToken(payload);
  }

  async validateToken(payload: { sub: number }) {
    try {
      const user = await this.userRepository.findOne({
        where: { id: payload.sub },
      });

      if (!user) {
        throw new UnauthorizedException('Usuario no encontrado');
      }

      if (!user.status) {
        throw new UnauthorizedException('Usuario inactivo');
      }

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { password, ...result } = user;
      return result;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (error) {
      throw new UnauthorizedException('Token inválido');
    }
  }
}

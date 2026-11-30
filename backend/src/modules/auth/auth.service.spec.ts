/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { Test, TestingModule } from '@nestjs/testing';
import {
  UnauthorizedException,
  ConflictException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { CloudinaryService } from '../users/cloudinary.service';
import { EmailService } from '../email/email.service';
import { TokenBlacklistService } from './token-blacklist.service';
import { AccountLockoutService } from './account-lockout.service';
import { User } from '../users/schemas/user.schema';
import { UserRole, LoyaltyTier } from '../../common/enums';
import { ErrorCode } from '../../common/enums/error-code.enum';

interface MockUser extends Omit<Partial<User>, 'refreshTokenHash' | 'email'> {
  _id: string;
  email: string;
  password?: string;
  save: jest.Mock;
  toObject: () => Record<string, unknown>;
  resetOtp?: string;
  resetOtpExpiry?: Date;
  resetOtpAttempts?: number;
  refreshTokenHash?: string | null;
}

type MockedUsersService = {
  findByEmail: jest.Mock;
  findById: jest.Mock;
  findByIdWithPassword: jest.Mock;
  create: jest.Mock;
  update: jest.Mock;
};

type MockedJwtService = {
  sign: jest.Mock;
  verifyAsync: jest.Mock;
  decode: jest.Mock;
};

type MockedEmailService = {
  sendOtpEmail: jest.Mock;
};

type MockedCloudinaryService = {
  uploadImage: jest.Mock;
};

type MockedConfigService = {
  get: jest.Mock;
  getOrThrow: jest.Mock;
};

type MockedAccountLockoutService = {
  checkLockout: jest.Mock;
  recordFailure: jest.Mock;
  recordSuccess: jest.Mock;
  reset: jest.Mock;
  isLocked: jest.Mock;
};

describe('AuthService (auth.service.spec.ts)', () => {
  let authService: AuthService;
  let usersService: MockedUsersService;
  let jwtService: MockedJwtService;
  let emailService: MockedEmailService;
  let cloudinaryService: MockedCloudinaryService;
  let tokenBlacklistService: TokenBlacklistService;
  let configService: MockedConfigService;
  let accountLockoutService: MockedAccountLockoutService;

  const mockUser: MockUser = {
    _id: '507f1f77bcf86cd799439011',
    fullName: 'Nguyễn Văn Test',
    email: 'test@truongthanh.vn',
    password: '$2b$10$hashedpassword123456789012345678901234567890',
    phone: '0901234567',
    role: UserRole.CUSTOMER,
    status: true,
    tokenVersion: 0,
    loyaltyPoints: 100,
    loyaltyTier: LoyaltyTier.BRONZE,
    permissions: [],
    save: jest.fn().mockResolvedValue(true),
    toObject: function (): Record<string, unknown> {
      return { ...this } as Record<string, unknown>;
    },
  };

  const jwtSecrets: Record<string, string> = {
    JWT_SECRET: 'test-access-secret-at-least-32-characters-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-characters-long',
    JWT_RESET_SECRET: 'test-reset-secret-at-least-32-characters-long',
  };

  beforeEach(async () => {
    usersService = {
      findByEmail: jest.fn(),
      findById: jest.fn(),
      findByIdWithPassword: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock.jwt.token'),
      verifyAsync: jest.fn(),
      decode: jest.fn(),
    };

    emailService = {
      sendOtpEmail: jest.fn().mockResolvedValue(true),
    };

    cloudinaryService = {
      uploadImage: jest
        .fn()
        .mockResolvedValue('https://cloudinary.com/avatar.jpg'),
    };

    configService = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'JWT_REFRESH_EXPIRES_IN') return '30d';
        return jwtSecrets[key];
      }),
      getOrThrow: jest.fn().mockImplementation((key: string) => {
        const value = jwtSecrets[key];
        if (!value) throw new Error(`Missing test config: ${key}`);
        return value;
      }),
    };

    accountLockoutService = {
      checkLockout: jest.fn().mockReturnValue(undefined),
      recordFailure: jest.fn().mockResolvedValue({
        isLocked: false,
        remainingSeconds: 0,
        attempts: 1,
      }),
      recordSuccess: jest.fn().mockResolvedValue(undefined),
      reset: jest.fn().mockResolvedValue(undefined),
      isLocked: jest.fn().mockResolvedValue({
        isLocked: false,
        remainingSeconds: 0,
        attempts: 0,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        TokenBlacklistService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: EmailService, useValue: emailService },
        { provide: CloudinaryService, useValue: cloudinaryService },
        { provide: ConfigService, useValue: configService },
        { provide: AccountLockoutService, useValue: accountLockoutService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    tokenBlacklistService = module.get<TokenBlacklistService>(
      TokenBlacklistService,
    );
  });

  afterEach(() => {
    tokenBlacklistService.onModuleDestroy();
    jest.clearAllMocks();
  });

  describe('Register Flow', () => {
    it('should register a new user successfully and return tokens without password', async () => {
      usersService.findByEmail.mockResolvedValue(null);
      const createdUser = {
        ...mockUser,
        save: jest.fn().mockResolvedValue(true),
        toObject: () => ({ ...mockUser }),
      };
      usersService.create.mockResolvedValue(createdUser);

      const result = await authService.register({
        fullName: 'Nguyễn Văn Test',
        email: 'test@truongthanh.vn',
        password: 'Password@123',
        phone: '0901234567',
      });

      expect(result).toBeDefined();
      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.refreshToken).toBe('mock.jwt.token');
      expect(result.user).toBeDefined();
      const userRes = result.user as Record<string, unknown>;
      expect(userRes.email).toBe('test@truongthanh.vn');
      expect(userRes.password).toBeUndefined();
      expect(usersService.create).toHaveBeenCalled();
    });

    it('should throw ConflictException if email already exists', async () => {
      usersService.findByEmail.mockResolvedValue(mockUser);

      await expect(
        authService.register({
          fullName: 'Nguyễn Văn Test',
          email: 'test@truongthanh.vn',
          password: 'Password@123',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Login Flow', () => {
    it('should login successfully with correct credentials', async () => {
      const hashedPassword = await bcrypt.hash('Password@123', 10);
      const user = {
        ...mockUser,
        password: hashedPassword,
        save: jest.fn().mockResolvedValue(true),
        toObject: () => ({ ...mockUser, password: hashedPassword }),
      };
      usersService.findByEmail.mockResolvedValue(user);

      const result = await authService.login({
        email: 'test@truongthanh.vn',
        password: 'Password@123',
      });

      expect(result).toBeDefined();
      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.refreshToken).toBe('mock.jwt.token');
      const loginUser = result.user as Record<string, unknown>;
      expect(loginUser.password).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
    });

    it('should throw UnauthorizedException if email does not exist', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'nonexistent@truongthanh.vn',
          password: 'Password@123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if account is locked (status: false)', async () => {
      const inactiveUser = { ...mockUser, status: false };
      usersService.findByEmail.mockResolvedValue(inactiveUser);

      await expect(
        authService.login({
          email: 'test@truongthanh.vn',
          password: 'Password@123',
        }),
      ).rejects.toThrow('Tài khoản đã bị khóa');
    });

    it('should throw UnauthorizedException if password is incorrect', async () => {
      const hashedPassword = await bcrypt.hash('Password@123', 10);
      const user = { ...mockUser, password: hashedPassword };
      usersService.findByEmail.mockResolvedValue(user);

      await expect(
        authService.login({
          email: 'test@truongthanh.vn',
          password: 'WrongPassword@999',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Refresh Token Flow & Rotation', () => {
    it('should rotate tokens successfully with valid refresh token', async () => {
      const rawRefreshToken = 'valid.refresh.token';
      const tokenHash = createHash('sha256')
        .update(rawRefreshToken)
        .digest('hex');

      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        email: mockUser.email,
        type: 'refresh',
        tokenVersion: 0,
        jti: 'valid-refresh-jti',
      });

      const user = {
        ...mockUser,
        tokenVersion: 0,
        refreshTokenHash: tokenHash,
        save: jest.fn().mockResolvedValue(true),
        toObject: () => ({ ...mockUser }),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const result = await authService.refreshToken(
        rawRefreshToken,
        'old.access.token',
      );
      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.refreshToken).toBe('mock.jwt.token');
      expect(user.save).toHaveBeenCalled();
      expect(
        await tokenBlacklistService.isTokenBlacklisted('old.access.token'),
      ).toBe(true);
    });

    it('should throw UnauthorizedException if refresh token is expired', async () => {
      const expiredError = new Error('jwt expired');
      expiredError.name = 'TokenExpiredError';
      jwtService.verifyAsync.mockRejectedValue(expiredError);

      await expect(authService.refreshToken('expired.token')).rejects.toThrow(
        /Refresh token đã hết hạn/,
      );
    });

    it('should detect token reuse, invalidate user sessions and throw UnauthorizedException', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        email: mockUser.email,
        type: 'refresh',
        tokenVersion: 0,
        jti: 'reused-refresh-jti',
      });

      const user = {
        ...mockUser,
        tokenVersion: 0,
        refreshTokenHash: 'different_hash_from_another_session',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      await expect(authService.refreshToken('reused.token')).rejects.toThrow(
        /Phát hiện Refresh Token đã qua sử dụng/,
      );
      expect(user.refreshTokenHash).toBeUndefined();
      expect(user.tokenVersion).toBe(1);
      expect(user.save).toHaveBeenCalled();
    });

    it('should throw UnauthorizedException if tokenVersion in payload is outdated', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        email: mockUser.email,
        type: 'refresh',
        tokenVersion: 0, // Old version
        jti: 'outdated-refresh-jti',
      });

      const user = {
        ...mockUser,
        tokenVersion: 2, // New version after password reset
        refreshTokenHash: 'some_hash',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      await expect(
        authService.refreshToken('outdated.version.token'),
      ).rejects.toThrow(/Phiên đăng nhập đã bị hủy/);
    });
  });

  describe('Logout & Blacklist Flow', () => {
    it('should clear refresh token in database and blacklist access token on logout', async () => {
      const rawAccessToken = 'user.access.token';
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'access',
        exp: Math.floor(Date.now() / 1000) + 3600,
        jti: 'logout-jti-1',
      });

      const user = {
        ...mockUser,
        refreshTokenHash: 'some_hash',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const result = await authService.logout(mockUser._id, rawAccessToken);
      expect(result.success).toBe(true);
      expect(user.refreshTokenHash).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
      expect(
        await tokenBlacklistService.isTokenBlacklisted(rawAccessToken),
      ).toBe(true);
      expect(await tokenBlacklistService.isJtiBlacklisted('logout-jti-1')).toBe(
        true,
      );
    });
  });

  describe('Profile & Password Management', () => {
    it('getProfile should exclude password, tokenVersion and secret fields', async () => {
      usersService.findById.mockResolvedValue({
        ...mockUser,
        toObject: () => ({
          ...mockUser,
          resetOtp: '123456',
          refreshTokenHash: 'hash',
        }),
      });

      const profile = (await authService.getProfile(mockUser._id)) as Record<
        string,
        unknown
      >;
      expect(profile.password).toBeUndefined();
      expect(profile.resetOtp).toBeUndefined();
      expect(profile.refreshTokenHash).toBeUndefined();
      expect(profile.email).toBe(mockUser.email);
    });

    it('changePassword should increment tokenVersion, clear refreshTokenHash and blacklist access token', async () => {
      const oldHashed = await bcrypt.hash('OldPassword@123', 10);
      jwtService.decode.mockReturnValue({
        exp: Math.floor(Date.now() / 1000) + 3600,
        jti: 'change-pw-jti',
      });

      const user = {
        ...mockUser,
        tokenVersion: 0,
        password: oldHashed,
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const result = await authService.changePassword(
        mockUser._id,
        'OldPassword@123',
        'NewPassword@456',
        'current.access.token',
      );

      expect(result.success).toBe(true);
      expect(user.tokenVersion).toBe(1);
      expect(user.refreshTokenHash).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
      expect(
        await tokenBlacklistService.isTokenBlacklisted('current.access.token'),
      ).toBe(true);
      expect(
        await tokenBlacklistService.isJtiBlacklisted('change-pw-jti'),
      ).toBe(true);
      const isNewMatch = await bcrypt.compare('NewPassword@456', user.password);
      expect(isNewMatch).toBe(true);
    });
  });

  describe('Forgot & Reset Password OTP Flow', () => {
    it('forgotPassword should generate 6-digit OTP, store sha256 and trigger email', async () => {
      const user = { ...mockUser, save: jest.fn().mockResolvedValue(true) };
      usersService.findByEmail.mockResolvedValue(user);

      const result = await authService.forgotPassword(mockUser.email);
      expect(result.success).toBe(true);
      expect(user.resetOtp).toBeDefined();
      expect(user.resetOtpExpiry).toBeDefined();
      expect(user.resetOtpAttempts).toBe(0);
      expect(user.save).toHaveBeenCalled();
    });

    it('forgotPassword should not reveal if email does not exist (anti-enumeration)', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      const result = await authService.forgotPassword(
        'nonexistent@truongthanh.vn',
      );
      expect(result.success).toBe(true);
      expect(result.message).toContain('Mã OTP đã được gửi');
    });

    describe('OTP exposure (regression: plain OTP must never be in the response)', () => {
      const originalNodeEnv = process.env.NODE_ENV;

      afterEach(() => {
        jest.restoreAllMocks();
        if (originalNodeEnv === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = originalNodeEnv;
        }
      });

      const scenarios: Array<{
        nodeEnv: string | undefined;
        emailFails: boolean;
      }> = [
        { nodeEnv: 'production', emailFails: false },
        { nodeEnv: 'production', emailFails: true },
        { nodeEnv: 'development', emailFails: false },
        { nodeEnv: 'development', emailFails: true },
        { nodeEnv: 'test', emailFails: true },
        { nodeEnv: undefined, emailFails: true },
      ];

      it.each(scenarios)(
        'NODE_ENV=$nodeEnv, emailFails=$emailFails: response never contains the plain OTP',
        async ({ nodeEnv, emailFails }) => {
          if (nodeEnv === undefined) {
            delete process.env.NODE_ENV;
          } else {
            process.env.NODE_ENV = nodeEnv;
          }
          configService.get.mockImplementation((key: string) => {
            if (key === 'NODE_ENV') return nodeEnv;
            return jwtSecrets[key];
          });
          if (emailFails) {
            jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
            emailService.sendOtpEmail.mockRejectedValue(
              new Error('SMTP not configured'),
            );
          }

          const user = { ...mockUser, save: jest.fn().mockResolvedValue(true) };
          usersService.findByEmail.mockResolvedValue(user);

          const result = await authService.forgotPassword(mockUser.email);
          await new Promise((resolve) => setImmediate(resolve));

          const [, rawOtp] = emailService.sendOtpEmail.mock.calls[0] as [
            string,
            string,
          ];
          expect(rawOtp).toMatch(/^\d{6}$/);
          expect(result).toEqual({
            success: true,
            message: 'Mã OTP đã được gửi đến email của bạn',
          });
          expect(result).not.toHaveProperty('otp');
          expect(JSON.stringify(result)).not.toContain(rawOtp);
          // Only the hash is persisted, never the plain OTP
          expect(user.resetOtp).not.toBe(rawOtp);
        },
      );
    });

    it('verifyOtp should not reveal if email does not exist (anti-enumeration)', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        authService.verifyOtp('nonexistent@truongthanh.vn', '123456'),
      ).rejects.toThrow('Mã OTP không hợp lệ hoặc đã hết hạn');
    });

    it('resetPassword should not reveal if email does not exist (anti-enumeration)', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        authService.resetPassword({
          email: 'nonexistent@truongthanh.vn',
          resetToken: 'some.token',
          newPassword: 'Password@123',
        }),
      ).rejects.toThrow(
        /Mã xác thực hoặc thông tin đặt lại mật khẩu không hợp lệ/,
      );
    });

    it('verifyOtp should succeed with valid OTP and return signed resetToken', async () => {
      const rawOtp = '123456';
      const otpHash = createHash('sha256').update(rawOtp).digest('hex');
      const expiry = new Date(Date.now() + 600000); // 10m future

      const user = {
        ...mockUser,
        resetOtp: otpHash,
        resetOtpExpiry: expiry,
        resetOtpAttempts: 0,
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByEmail.mockResolvedValue(user);

      const result = await authService.verifyOtp(mockUser.email, rawOtp);
      expect(result.success).toBe(true);
      expect(result.resetToken).toBe('mock.jwt.token');
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: mockUser._id,
          email: mockUser.email,
          type: 'RESET_PASSWORD',
          tokenVersion: 0,
          jti: expect.any(String) as unknown,
        }),
        expect.objectContaining({
          secret: jwtSecrets.JWT_RESET_SECRET,
          expiresIn: '15m',
        }),
      );
    });

    it('verifyOtp should throw error and increment attempts on wrong OTP', async () => {
      const rawOtp = '123456';
      const otpHash = createHash('sha256').update(rawOtp).digest('hex');
      const expiry = new Date(Date.now() + 600000);

      const user = {
        ...mockUser,
        resetOtp: otpHash,
        resetOtpExpiry: expiry,
        resetOtpAttempts: 2,
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByEmail.mockResolvedValue(user);

      await expect(
        authService.verifyOtp(mockUser.email, '999999'),
      ).rejects.toThrow('Mã OTP không hợp lệ hoặc đã hết hạn');
      expect(user.resetOtpAttempts).toBe(3);
      expect(user.save).toHaveBeenCalled();
    });

    it('verifyOtp returns the same public error for unknown and existing emails', async () => {
      const existingUser = {
        ...mockUser,
        resetOtp: createHash('sha256').update('123456').digest('hex'),
        resetOtpExpiry: new Date(Date.now() + 600000),
        resetOtpAttempts: 0,
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existingUser);

      const messages: string[] = [];
      for (const email of ['unknown@example.com', mockUser.email] as string[]) {
        try {
          await authService.verifyOtp(email, '999999');
        } catch (error) {
          messages.push((error as UnauthorizedException).message);
        }
      }

      expect(messages).toEqual([
        'Mã OTP không hợp lệ hoặc đã hết hạn',
        'Mã OTP không hợp lệ hoặc đã hết hạn',
      ]);
    });

    it('resetPassword returns the same public error for unknown and existing emails', async () => {
      usersService.findByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...mockUser });
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid signature'));

      const messages: string[] = [];
      for (const email of ['unknown@example.com', mockUser.email] as string[]) {
        try {
          await authService.resetPassword({
            email,
            resetToken: 'invalid.reset.token',
            newPassword: 'Password@123',
          });
        } catch (error) {
          messages.push((error as UnauthorizedException).message);
        }
      }

      expect(messages).toEqual([
        'Mã xác thực hoặc thông tin đặt lại mật khẩu không hợp lệ',
        'Mã xác thực hoặc thông tin đặt lại mật khẩu không hợp lệ',
      ]);
    });

    it('resetPassword should succeed with resetToken, increment tokenVersion and clear OTP fields', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        email: mockUser.email,
        type: 'RESET_PASSWORD',
        tokenVersion: 0,
        jti: 'reset-jti-1',
      });

      const user = {
        ...mockUser,
        tokenVersion: 0,
        resetOtp: 'some_otp',
        resetOtpExpiry: new Date(),
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByEmail.mockResolvedValue(user);

      const result = await authService.resetPassword({
        email: mockUser.email,
        resetToken: 'valid.reset.token',
        newPassword: 'BrandNewPassword@123',
      });

      expect(result.success).toBe(true);
      expect(user.tokenVersion).toBe(1);
      expect(user.resetOtp).toBeUndefined();
      expect(user.resetOtpExpiry).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
      const isMatch = await bcrypt.compare(
        'BrandNewPassword@123',
        user.password || '',
      );
      expect(isMatch).toBe(true);
    });

    it('rejects replay of a reset token after the first password reset', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        email: mockUser.email,
        type: 'RESET_PASSWORD',
        tokenVersion: 0,
        jti: 'single-use-reset-jti',
      });
      const user = {
        ...mockUser,
        tokenVersion: 0,
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByEmail.mockResolvedValue(user);
      const dto = {
        email: mockUser.email,
        resetToken: 'valid.reset.token',
        newPassword: 'BrandNewPassword@123',
      };

      await expect(authService.resetPassword(dto)).resolves.toMatchObject({
        success: true,
      });
      await expect(authService.resetPassword(dto)).rejects.toThrow(
        'Mã xác thực hoặc thông tin đặt lại mật khẩu không hợp lệ',
      );
      expect(user.tokenVersion).toBe(1);
    });
  });

  describe('logout (SEC-01 Session Lifecycle Hardening)', () => {
    let spyBlacklistJti: jest.SpyInstance;
    let spyBlacklistToken: jest.SpyInstance;

    beforeEach(() => {
      spyBlacklistJti = jest
        .spyOn(tokenBlacklistService, 'blacklistJti')
        .mockResolvedValue(undefined);
      spyBlacklistToken = jest
        .spyOn(tokenBlacklistService, 'blacklistToken')
        .mockResolvedValue(undefined);
    });

    it('clears refreshTokenHash in DB when logout called with userId directly', async () => {
      const user = {
        ...mockUser,
        refreshTokenHash: 'active_hash',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const result = await authService.logout(mockUser._id);

      expect(result.success).toBe(true);
      expect(user.refreshTokenHash).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
    });

    it('resolves userId from rawAccessToken and clears DB refreshTokenHash when only access token is provided', async () => {
      const user = {
        ...mockUser,
        refreshTokenHash: 'active_hash_to_clear',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const mockAccessToken = 'header.bearer.token';
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'access',
        jti: 'access-jti-123',
        exp: Math.floor(Date.now() / 1000) + 900,
      });

      const result = await authService.logout(
        undefined,
        mockAccessToken,
        undefined,
      );

      expect(result.success).toBe(true);
      expect(spyBlacklistJti).toHaveBeenCalledWith(
        'access-jti-123',
        expect.any(Number),
      );
      expect(spyBlacklistToken).toHaveBeenCalledWith(
        mockAccessToken,
        expect.any(Number),
      );
      expect(user.refreshTokenHash).toBeUndefined();
      expect(user.save).toHaveBeenCalled();
    });

    it('blacklists refresh token JTI and token if provided during logout', async () => {
      const user = {
        ...mockUser,
        refreshTokenHash: 'some_hash',
        save: jest.fn().mockResolvedValue(true),
      };
      usersService.findByIdWithPassword.mockResolvedValue(user);

      const mockRefreshToken = 'refresh.jwt.token';
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'refresh',
        jti: 'refresh-jti-789',
        exp: Math.floor(Date.now() / 1000) + 86400,
      });

      await authService.logout(undefined, undefined, mockRefreshToken);

      expect(spyBlacklistJti).toHaveBeenCalledWith(
        'refresh-jti-789',
        expect.any(Number),
      );
      expect(spyBlacklistToken).toHaveBeenCalledWith(
        mockRefreshToken,
        expect.any(Number),
      );
      expect(user.refreshTokenHash).toBeUndefined();
    });

    it('BE-03: rejects forged token and does not mutate user in DB when signature is invalid', async () => {
      const forgedToken = 'fake.forged.jwt';
      jwtService.decode.mockReturnValue({
        sub: 'victim-user-id',
        jti: 'forged-jti',
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
      // Signature verification fails
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid signature'));

      const result = await authService.logout(
        undefined,
        forgedToken,
        undefined,
      );

      expect(result.success).toBe(true);
      // Victim user DB record is never queried or mutated
      expect(usersService.findByIdWithPassword).not.toHaveBeenCalled();
    });

    it('SEC-005: does not write blacklist entries for tokens with an invalid signature', async () => {
      jwtService.decode.mockReturnValue({
        jti: 'attacker-jti',
        exp: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
      });
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid signature'));

      await authService.logout(
        undefined,
        'forged.access.jwt',
        'forged.refresh.jwt',
      );

      expect(spyBlacklistJti).not.toHaveBeenCalled();
      expect(spyBlacklistToken).not.toHaveBeenCalled();
    });

    it('SEC-005: does not blacklist a validly-signed token of the wrong type', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'refresh',
        jti: 'wrong-type-jti',
        exp: Math.floor(Date.now() / 1000) + 900,
      });

      await authService.logout(undefined, 'refresh.used.as.access');

      expect(spyBlacklistJti).not.toHaveBeenCalled();
      expect(spyBlacklistToken).not.toHaveBeenCalled();
    });

    it('SEC-005: verifies the access token with the access secret and caps the blacklist TTL', async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'access',
        jti: 'long-lived-jti',
        // exp rất xa trong tương lai (vượt trần TTL)
        exp: nowSec + 10 * 365 * 24 * 3600,
      });
      usersService.findByIdWithPassword.mockResolvedValue({
        ...mockUser,
        save: jest.fn().mockResolvedValue(true),
      });

      await authService.logout(undefined, 'valid.access.jwt');

      expect(jwtService.verifyAsync).toHaveBeenCalledWith(
        'valid.access.jwt',
        expect.objectContaining({ secret: jwtSecrets.JWT_SECRET }),
      );
      const maxExp = nowSec + 30 * 24 * 3600 + 5;
      const jtiExp = spyBlacklistJti.mock.calls[0][1] as number;
      const tokenExp = spyBlacklistToken.mock.calls[0][1] as number;
      expect(jtiExp).toBeLessThanOrEqual(maxExp);
      expect(tokenExp).toBeLessThanOrEqual(maxExp);
    });

    it('SEC-005: skips blacklist write for an already expired (but validly signed) token', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser._id,
        type: 'access',
        jti: 'expired-jti',
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      usersService.findByIdWithPassword.mockResolvedValue({
        ...mockUser,
        save: jest.fn().mockResolvedValue(true),
      });

      await authService.logout(undefined, 'expired.access.jwt');

      expect(spyBlacklistJti).not.toHaveBeenCalled();
      expect(spyBlacklistToken).not.toHaveBeenCalled();
    });
  });

  describe('SEC-019 atomic OTP attempt counter', () => {
    const rawOtp = '123456';
    const otpHash = createHash('sha256').update(rawOtp).digest('hex');

    /** Mô phỏng Mongoose Model.findOneAndUpdate (atomic) trên một document in-memory. */
    function makeMongooseLikeUser(attempts: number) {
      const findOneAndUpdate = jest.fn(
        (
          filter: Record<string, any>,
          update: Record<string, any>,
          _options?: Record<string, any>,
        ) => ({
          exec: () => {
            const limit = filter.resetOtpAttempts.$not.$gte as number;
            if (
              filter.resetOtp !== doc.resetOtp ||
              (doc.resetOtpAttempts ?? 0) >= limit
            ) {
              return Promise.resolve(null);
            }
            doc.resetOtpAttempts =
              (doc.resetOtpAttempts ?? 0) + update.$inc.resetOtpAttempts;
            return Promise.resolve({ ...doc });
          },
        }),
      );
      const doc: any = {
        ...mockUser,
        resetOtp: otpHash,
        resetOtpExpiry: new Date(Date.now() + 600000),
        resetOtpAttempts: attempts,
        save: jest.fn().mockResolvedValue(true),
        constructor: { findOneAndUpdate },
      };
      return { doc, findOneAndUpdate };
    }

    it('reserves an attempt atomically with findOneAndUpdate/$inc before comparing the OTP', async () => {
      const { doc, findOneAndUpdate } = makeMongooseLikeUser(0);
      usersService.findByEmail.mockResolvedValue(doc);

      await expect(
        authService.verifyOtp(mockUser.email, '000000'),
      ).rejects.toThrow('Mã OTP không hợp lệ hoặc đã hết hạn');

      expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
      const [filter, update, options] = findOneAndUpdate.mock.calls[0];
      expect(filter.resetOtpAttempts).toEqual({ $not: { $gte: 5 } });
      expect(update).toEqual({ $inc: { resetOtpAttempts: 1 } });
      expect(options).toEqual({ new: true });
      expect(doc.resetOtpAttempts).toBe(1);
      // Bộ đếm không được ghi bằng read-modify-write qua save()
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('parallel wrong guesses can never exceed the attempt limit', async () => {
      const { doc } = makeMongooseLikeUser(0);
      usersService.findByEmail.mockResolvedValue(doc);
      const compareSpy = jest.spyOn(
        authService as unknown as { isOtpHashValid: () => boolean },
        'isOtpHashValid',
      );

      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) =>
          authService.verifyOtp(
            mockUser.email,
            String(100000 + i).padStart(6, '0'),
          ),
        ),
      );

      expect(results.every((r) => r.status === 'rejected')).toBe(true);
      // Chỉ tối đa 5 lượt đoán thực sự được so khớp với OTP
      expect(compareSpy).toHaveBeenCalledTimes(5);
    });

    it('does not even compare the OTP once attempts are exhausted, even if the guess is correct', async () => {
      const { doc } = makeMongooseLikeUser(5);
      usersService.findByEmail.mockResolvedValue(doc);

      await expect(
        authService.verifyOtp(mockUser.email, rawOtp),
      ).rejects.toThrow('Mã OTP không hợp lệ hoặc đã hết hạn');
      expect(doc.resetOtp).toBeUndefined();
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('still accepts the correct OTP on the last allowed attempt', async () => {
      const { doc } = makeMongooseLikeUser(4);
      usersService.findByEmail.mockResolvedValue(doc);

      const result = await authService.verifyOtp(mockUser.email, rawOtp);
      expect(result.success).toBe(true);
    });
  });

  describe('Account Lockout Throttler (SEC-044)', () => {
    it('throws 429 when accountLockoutService throws on checkLockout', async () => {
      accountLockoutService.checkLockout.mockImplementation(() => {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: 'Tài khoản tạm thời bị khóa do nhập sai nhiều lần.',
            error: 'Too Many Requests',
            errorCode: ErrorCode.ERR_ACCOUNT_TEMPORARILY_LOCKED,
            retryAfter: 600,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      });

      await expect(
        authService.login({ email: mockUser.email, password: 'AnyPassword' }),
      ).rejects.toThrow('Tài khoản tạm thời bị khóa');

      expect(usersService.findByEmail).not.toHaveBeenCalled();
    });

    it('records failure in accountLockoutService when user does not exist (anti-enumeration)', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'unknown@truongthanh.vn',
          password: 'Password@123',
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(accountLockoutService.recordFailure).toHaveBeenCalledWith(
        'unknown@truongthanh.vn',
      );
    });

    it('records failure in accountLockoutService when password is incorrect', async () => {
      usersService.findByEmail.mockResolvedValue(mockUser);

      await expect(
        authService.login({ email: mockUser.email, password: 'WrongPassword' }),
      ).rejects.toThrow(UnauthorizedException);

      expect(accountLockoutService.recordFailure).toHaveBeenCalledWith(
        mockUser.email,
      );
    });

    it('records success in accountLockoutService when login succeeds', async () => {
      usersService.findByEmail.mockResolvedValue(mockUser);
      const compareSpy = jest
        .spyOn(bcrypt, 'compare')
        .mockResolvedValue(true as never);

      try {
        const result = await authService.login({
          email: mockUser.email,
          password: 'ValidPassword@123',
        });

        expect(result).toBeDefined();
        expect(accountLockoutService.recordSuccess).toHaveBeenCalledWith(
          mockUser.email,
        );
      } finally {
        compareSpy.mockRestore();
      }
    });

    it('checks lockout on forgotPassword and records failure on invalid verifyOtp', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      // forgotPassword checks lockout
      await authService.forgotPassword('nonexistent@truongthanh.vn');
      expect(accountLockoutService.checkLockout).toHaveBeenCalledWith(
        'nonexistent@truongthanh.vn',
      );

      // verifyOtp on non-existent email records failure and throws
      await expect(
        authService.verifyOtp('nonexistent@truongthanh.vn', '123456'),
      ).rejects.toThrow('Mã OTP không hợp lệ hoặc đã hết hạn');
      expect(accountLockoutService.recordFailure).toHaveBeenCalledWith(
        'nonexistent@truongthanh.vn',
      );
    });
  });
});

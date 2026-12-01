import { HttpException, HttpStatus, ArgumentsHost } from '@nestjs/common';
import {
  HttpExceptionFilter,
  sanitizeForLogging,
  getErrorCodeFromStatus,
} from './http-exception.filter';
import { ErrorCode } from '../enums/error-code.enum';
import { InsufficientStockException } from '../exceptions/app.exception';
import { SentryService } from '../sentry/sentry.service';

describe('HttpExceptionFilter', () => {
  let filter: HttpExceptionFilter;

  beforeEach(() => {
    filter = new HttpExceptionFilter();
    delete process.env.NODE_ENV;
  });

  const createMockHost = (reqOverwrites: Record<string, unknown> = {}) => {
    const mockJson = jest.fn();
    const mockStatus = jest.fn().mockReturnValue({ json: mockJson });
    const mockGetResponse = jest.fn().mockReturnValue({ status: mockStatus });
    const mockGetRequest = jest.fn().mockReturnValue({
      method: 'GET',
      url: '/api/test',
      headers: {},
      query: {},
      body: {},
      ...reqOverwrites,
    });

    const mockHost: ArgumentsHost = {
      switchToHttp: () => ({
        getResponse: mockGetResponse,
        getRequest: mockGetRequest,
      }),
    } as unknown as ArgumentsHost;

    return { mockHost, mockStatus, mockJson, mockGetResponse, mockGetRequest };
  };

  describe('sanitizeForLogging', () => {
    it('should redact sensitive keys like password, token, otp, secret, creditCard in nested objects', () => {
      const input = {
        name: 'Nguyen Van A',
        email: 'test@example.com',
        password: 'SuperSecretPassword123!',
        newPassword: 'AnotherPassword456',
        nested: {
          token: 'jwt.token.here',
          otp: '123456',
          deep: {
            creditCard: '4111222233334444',
            secret: 'top_secret',
            normalField: 'hello',
          },
        },
        items: [{ id: 1, authorization: 'Bearer token123' }],
      };

      const result = sanitizeForLogging(input);

      expect(result.name).toBe('Nguyen Van A');
      expect(result.email).toBe('test@example.com');
      expect(result.password).toBe('***REDACTED***');
      expect(result.newPassword).toBe('***REDACTED***');
      expect(result.nested.token).toBe('***REDACTED***');
      expect(result.nested.otp).toBe('***REDACTED***');
      expect(result.nested.deep.creditCard).toBe('***REDACTED***');
      expect(result.nested.deep.secret).toBe('***REDACTED***');
      expect(result.nested.deep.normalField).toBe('hello');
      expect(result.items[0].authorization).toBe('***REDACTED***');
    });

    it('should return primitive values unchanged', () => {
      expect(sanitizeForLogging('test')).toBe('test');
      expect(sanitizeForLogging(123)).toBe(123);
      expect(sanitizeForLogging(null)).toBeNull();
      expect(sanitizeForLogging(undefined)).toBeUndefined();
    });
  });

  describe('getErrorCodeFromStatus', () => {
    it('should map HTTP status codes to corresponding ErrorCode enums', () => {
      expect(getErrorCodeFromStatus(HttpStatus.BAD_REQUEST)).toBe(
        ErrorCode.ERR_BAD_REQUEST,
      );
      expect(getErrorCodeFromStatus(HttpStatus.UNAUTHORIZED)).toBe(
        ErrorCode.ERR_UNAUTHORIZED,
      );
      expect(getErrorCodeFromStatus(HttpStatus.FORBIDDEN)).toBe(
        ErrorCode.ERR_FORBIDDEN,
      );
      expect(getErrorCodeFromStatus(HttpStatus.NOT_FOUND)).toBe(
        ErrorCode.ERR_NOT_FOUND,
      );
      expect(getErrorCodeFromStatus(HttpStatus.CONFLICT)).toBe(
        ErrorCode.ERR_CONFLICT,
      );
      expect(getErrorCodeFromStatus(HttpStatus.UNPROCESSABLE_ENTITY)).toBe(
        ErrorCode.ERR_UNPROCESSABLE_ENTITY,
      );
      expect(getErrorCodeFromStatus(HttpStatus.TOO_MANY_REQUESTS)).toBe(
        ErrorCode.ERR_RATE_LIMIT_EXCEEDED,
      );
      expect(getErrorCodeFromStatus(HttpStatus.PAYLOAD_TOO_LARGE)).toBe(
        ErrorCode.ERR_PAYLOAD_TOO_LARGE,
      );
      expect(getErrorCodeFromStatus(HttpStatus.SERVICE_UNAVAILABLE)).toBe(
        ErrorCode.ERR_SERVICE_UNAVAILABLE,
      );
      expect(getErrorCodeFromStatus(500)).toBe(
        ErrorCode.ERR_INTERNAL_SERVER_ERROR,
      );
    });
  });

  describe('Exception Handling', () => {
    it('should handle standard HttpException with string response', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const exception = new HttpException(
        'Forbidden Resource',
        HttpStatus.FORBIDDEN,
      );

      filter.catch(exception, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          message: 'Forbidden Resource',
          errorCode: ErrorCode.ERR_FORBIDDEN,
          statusCode: HttpStatus.FORBIDDEN,
          path: '/api/test',
        }),
      );
    });

    it('should handle custom AppException with custom errorCode and details', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const exception = new InsufficientStockException(
        'Sản phẩm chỉ còn 2 chiếc',
        {
          productId: 'prod_123',
          requestedQuantity: 5,
          availableStock: 2,
        },
      );

      filter.catch(exception, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          message: 'Sản phẩm chỉ còn 2 chiếc',
          errorCode: ErrorCode.ERR_INSUFFICIENT_STOCK,
          statusCode: HttpStatus.BAD_REQUEST,
          details: {
            productId: 'prod_123',
            requestedQuantity: 5,
            availableStock: 2,
          },
        }),
      );
    });

    it('should handle validation errors with array of messages', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const exception = new HttpException(
        {
          message: ['Email không đúng định dạng', 'Mật khẩu tối thiểu 6 ký tự'],
        },
        HttpStatus.BAD_REQUEST,
      );

      filter.catch(exception, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          message: 'Dữ liệu yêu cầu không hợp lệ',
          errorCode: ErrorCode.ERR_VALIDATION,
          details: ['Email không đúng định dạng', 'Mật khẩu tối thiểu 6 ký tự'],
          statusCode: HttpStatus.BAD_REQUEST,
        }),
      );
    });

    it('should handle MongoDB CastError (invalid ObjectId)', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const castError = {
        name: 'CastError',
        path: '_id',
        value: 'invalid-id-format',
      };

      filter.catch(castError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_INVALID_ID,
          message: "Giá trị trường '_id' không đúng định dạng ID hợp lệ",
        }),
      );
    });

    it('should handle MongoDB Duplicate Key error (code 11000)', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const duplicateKeyError = {
        code: 11000,
        keyValue: { email: 'existing@example.com' },
      };

      filter.catch(duplicateKeyError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_DUPLICATE_KEY,
          message: 'Email này đã tồn tại trên hệ thống',
          details: { duplicateFields: ['email'] },
        }),
      );
    });

    it('should handle MongoDB Duplicate Key error with generic field', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const duplicateKeyError = {
        code: 11000,
        keyValue: { customCode: 'XYZ123' },
      };

      filter.catch(duplicateKeyError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_DUPLICATE_KEY,
          message:
            'Dữ liệu hoặc đường dẫn đã tồn tại trên hệ thống (trùng lặp)',
          details: { duplicateFields: ['customCode'] },
        }),
      );
    });

    it('should handle MongoDB ValidationError', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const mongoValidationError = {
        name: 'ValidationError',
        errors: {
          title: { message: 'Path `title` is required.' },
          price: { message: 'Path `price` must be greater than 0.' },
        },
      };

      filter.catch(mongoValidationError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_DB_VALIDATION,
          details: [
            'Path `title` is required.',
            'Path `price` must be greater than 0.',
          ],
        }),
      );
    });

    it('should handle MongoDB payload too large error', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const mongoLargeError = {
        name: 'MongoServerError',
        message: 'BSONObj size 18456200 is too large',
      };

      filter.catch(mongoLargeError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_PAYLOAD_TOO_LARGE,
        }),
      );
    });

    it('should handle JWT JsonWebTokenError', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const jwtError = {
        name: 'JsonWebTokenError',
        message: 'invalid signature',
      };

      filter.catch(jwtError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_INVALID_TOKEN,
          message: 'Mã xác thực không hợp lệ hoặc đã bị chỉnh sửa',
        }),
      );
    });

    it('should handle JWT TokenExpiredError', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const tokenExpiredError = {
        name: 'TokenExpiredError',
        message: 'jwt expired',
      };

      filter.catch(tokenExpiredError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_TOKEN_EXPIRED,
          message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại',
        }),
      );
    });

    it('should handle malformed JSON SyntaxError in request body', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const syntaxError = new SyntaxError(
        'Unexpected token in JSON at position 10',
      );
      (syntaxError as SyntaxError & { status: number }).status = 400;

      filter.catch(syntaxError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          errorCode: ErrorCode.ERR_BAD_REQUEST,
          message: 'Định dạng dữ liệu JSON gửi lên không hợp lệ',
        }),
      );
    });

    it('should mask stack traces and details in Production mode for 500 errors', () => {
      process.env.NODE_ENV = 'production';
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const internalError = new Error(
        'Database password was incorrect in connection string',
      );

      filter.catch(internalError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          message: 'Đã có lỗi xảy ra từ hệ thống. Vui lòng thử lại sau.',
          errorCode: ErrorCode.ERR_INTERNAL_SERVER_ERROR,
          details: {},
        }),
      );
    });

    it('should include correlationId in response and logPayload when provided', () => {
      const { mockHost, mockJson } = createMockHost({
        headers: { 'x-correlation-id': 'my-custom-cid-123' },
      });
      const error = new HttpException('Bad Request', HttpStatus.BAD_REQUEST);

      filter.catch(error, mockHost);

      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationId: 'my-custom-cid-123',
        }),
      );
    });

    it('should forward 500 exceptions to SentryService if configured', () => {
      const mockSentryService = {
        captureException: jest.fn(),
      };
      const filterWithSentry = new HttpExceptionFilter(
        mockSentryService as unknown as SentryService,
      );

      const { mockHost } = createMockHost({
        headers: { 'x-correlation-id': 'sentry-cid-456' },
      });
      const internalError = new Error('Unexpected crash in payments');

      filterWithSentry.catch(internalError, mockHost);

      expect(mockSentryService.captureException).toHaveBeenCalledTimes(1);
      expect(mockSentryService.captureException).toHaveBeenCalledWith(
        internalError,
        expect.objectContaining({
          correlationId: 'sentry-cid-456',
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        }),
      );
    });
  });

  describe('Client IP logging (BUG-011)', () => {
    const captureClientIp = (reqOverwrites: Record<string, unknown>) => {
      const mockSentryService = { captureException: jest.fn() };
      const filterWithSentry = new HttpExceptionFilter(
        mockSentryService as unknown as SentryService,
      );
      const { mockHost } = createMockHost(reqOverwrites);
      filterWithSentry.catch(new Error('boom'), mockHost);
      const [, context] = mockSentryService.captureException.mock.calls[0] as [
        unknown,
        { clientIp: string },
      ];
      return context.clientIp;
    };

    it('uses request.ip (trust-proxy aware) instead of a spoofed X-Forwarded-For header', () => {
      expect(
        captureClientIp({
          ip: '203.0.113.7',
          headers: { 'x-forwarded-for': '6.6.6.6' },
          socket: { remoteAddress: '10.0.0.1' },
        }),
      ).toBe('203.0.113.7');
    });

    it('falls back to the socket address and never to X-Forwarded-For when request.ip is missing', () => {
      expect(
        captureClientIp({
          headers: { 'x-forwarded-for': '6.6.6.6' },
          socket: { remoteAddress: '10.0.0.1' },
        }),
      ).toBe('10.0.0.1');
      expect(
        captureClientIp({ headers: { 'x-forwarded-for': '6.6.6.6' } }),
      ).toBe('UNKNOWN_IP');
    });
  });

  describe('BE-005 / SEC-B5 / SEC-B6 / SEC-R1 hardening', () => {
    afterEach(() => {
      delete process.env.RENDER;
      delete process.env.RENDER_SERVICE_ID;
      delete process.env.VERCEL;
    });

    it('masks 5xx error stack and details on cloud hosting even when NODE_ENV is not production (SEC-R1)', () => {
      process.env.RENDER = 'true';
      const { mockHost, mockStatus, mockJson } = createMockHost();

      filter.catch(new Error('sensitive db connection error'), mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          errorCode: ErrorCode.ERR_INTERNAL_SERVER_ERROR,
          details: {},
        }),
      );
    });

    it('maps Express PayloadTooLargeError to HTTP 413 ERR_PAYLOAD_TOO_LARGE instead of 500 (SEC-B5)', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();
      const payloadError = Object.assign(
        new Error('request entity too large'),
        {
          name: 'PayloadTooLargeError',
          type: 'entity.too.large',
          status: 413,
        },
      );

      filter.catch(payloadError, mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.PAYLOAD_TOO_LARGE);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
          errorCode: ErrorCode.ERR_PAYLOAD_TOO_LARGE,
        }),
      );
    });

    it('maps CORS rejection Error to HTTP 403 ERR_FORBIDDEN instead of 500 (SEC-B6)', () => {
      const { mockHost, mockStatus, mockJson } = createMockHost();

      filter.catch(new Error('Not allowed by CORS'), mockHost);

      expect(mockStatus).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
      expect(mockJson).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: HttpStatus.FORBIDDEN,
          errorCode: ErrorCode.ERR_FORBIDDEN,
        }),
      );
    });
  });
});

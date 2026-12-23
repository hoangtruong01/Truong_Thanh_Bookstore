import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserDocument } from './schemas/user.schema';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { CartService } from '../cart/cart.service';
import { PaginatedResult, paginate } from '../../common/dto/pagination.dto';
import { UserRole, StaffPermission, LoyaltyTier } from '../../common/enums';
import {
  CreateStaffUserDto,
  UpdateUserRoleDto,
  UpdateUserPermissionsDto,
  UpdateUserStatusDto,
  UserQueryDto,
} from './dto/user.dto';
import { SecurityAuditService } from '../../common/audit/security-audit.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuditAction, AuditEntityType } from '../audit-logs/audit-log.types';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel('User') private userModel: Model<UserDocument>,
    @Optional()
    @InjectModel(Product.name)
    private productModel?: Model<ProductDocument>,
    @Optional()
    @Inject(forwardRef(() => CartService))
    private cartService?: CartService,
    @Optional()
    private securityAuditService?: SecurityAuditService,
    @Optional()
    private auditLogs?: AuditLogsService,
  ) {}

  sanitizeUser<T = any>(user: T): T {
    if (!user) return user;
    const obj =
      typeof (user as any).toObject === 'function'
        ? (user as any).toObject()
        : { ...(user as any) };
    delete obj.password;
    delete obj.refreshTokenHash;
    delete obj.resetOtp;
    delete obj.resetOtpExpiry;
    delete obj.resetOtpAttempts;
    return obj as T;
  }

  async findById(id: string): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }
    const user = await this.userModel.findById(id).select('-password').exec();
    if (!user) throw new NotFoundException('User not found');
    return this.sanitizeUser(user);
  }

  async findByIdWithPassword(id: string): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.userModel
      .findById(id)
      .select('+password +refreshTokenHash')
      .exec();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel
      .findOne({ email: email.toLowerCase().trim() })
      .select('+password +resetOtp +resetOtpExpiry +resetOtpAttempts')
      .exec();
  }

  async findByEmailWithPassword(email: string): Promise<UserDocument | null> {
    return this.userModel
      .findOne({ email: email.toLowerCase().trim() })
      .select('+password +resetOtp +resetOtpExpiry +resetOtpAttempts')
      .exec();
  }

  async create(data: Partial<User>): Promise<UserDocument> {
    const user = new this.userModel(data);
    return user.save();
  }

  async update(id: string, data: Partial<User>): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }
    const user = await this.userModel
      .findByIdAndUpdate(id, data, { returnDocument: 'after' })
      .exec();
    if (!user) throw new NotFoundException('User not found');
    return this.sanitizeUser(user);
  }

  // ── RBAC User Management Methods ──

  async findAllUsers(
    query: UserQueryDto,
  ): Promise<PaginatedResult<UserDocument>> {
    const { page = 1, limit = 10, role, status, search } = query;
    const filter: any = {};

    if (role) {
      filter.role = role;
    }

    if (status !== undefined) {
      filter.status = status;
    }

    if (search) {
      const safeSearch = search
        .substring(0, 100)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { fullName: { $regex: safeSearch, $options: 'i' } },
        { email: { $regex: safeSearch, $options: 'i' } },
        { phone: { $regex: safeSearch, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select(
          '-password -refreshTokenHash -resetOtp -resetOtpExpiry -resetOtpAttempts',
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.userModel.countDocuments(filter).exec(),
    ]);

    const sanitizedData = data.map((u) => this.sanitizeUser(u));
    return paginate(sanitizedData, total, page, limit);
  }

  async createStaffOrAdmin(
    dto: CreateStaffUserDto,
    actor: UserRole | string | { role: UserRole | string; _id?: string },
    actorIdParam?: string,
  ): Promise<UserDocument> {
    const actorRole =
      typeof actor === 'object' && actor !== null ? actor.role : actor;
    const actorId =
      typeof actor === 'object' && actor !== null ? actor._id : actorIdParam;
    const existing = await this.findByEmail(dto.email);
    if (existing) {
      throw new BadRequestException('Email này đã được sử dụng');
    }

    const assignedRole = dto.role || UserRole.STAFF;

    // Hierarchy check: Only SUPER_ADMIN can create ADMIN or SUPER_ADMIN
    if (
      (assignedRole === UserRole.ADMIN ||
        assignedRole === UserRole.SUPER_ADMIN) &&
      String(actorRole) !== String(UserRole.SUPER_ADMIN)
    ) {
      throw new ForbiddenException(
        'Chỉ Super Admin mới có quyền tạo tài khoản Admin hoặc Super Admin',
      );
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const user = new this.userModel({
      fullName: dto.fullName,
      email: dto.email.toLowerCase().trim(),
      password: hashedPassword,
      phone: dto.phone,
      role: assignedRole,
      permissions: assignedRole === UserRole.STAFF ? dto.permissions || [] : [],
      status: true,
    });

    const saved = await user.save();
    this.securityAuditService?.logAccountCreated({
      actorId: actorId ? String(actorId) : undefined,
      actorRole: typeof actorRole === 'string' ? actorRole : undefined,
      targetUserId: String(saved._id),
      email: saved.email,
      newRole: assignedRole,
      permissions: saved.permissions ? [...saved.permissions] : [],
    });
    await this.auditLogs?.record({
      entityType: AuditEntityType.USER,
      entityId: String(saved._id),
      entityLabel: saved.fullName,
      action: AuditAction.USER_CREATE,
      actorId: actorId ? String(actorId) : undefined,
      changes: [
        { field: 'role', label: 'Vai trò', before: null, after: assignedRole },
        {
          field: 'permissions',
          label: 'Quyền',
          before: [],
          after: saved.permissions ? [...saved.permissions] : [],
        },
      ],
    });
    return this.sanitizeUser(saved);
  }

  async updateRole(
    targetUserId: string,
    roleOrDto: UserRole | UpdateUserRoleDto | { role: UserRole },
    actorRoleOrActor:
      | UserRole
      | string
      | { role: UserRole | string; _id?: string },
    actorIdParam?: string,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }

    const newRole =
      typeof roleOrDto === 'object' && roleOrDto !== null
        ? roleOrDto.role
        : roleOrDto;
    let actorRole: UserRole;
    let actorId = actorIdParam;

    if (typeof actorRoleOrActor === 'object' && actorRoleOrActor !== null) {
      actorRole = actorRoleOrActor.role as UserRole;
      actorId = actorRoleOrActor._id;
    } else {
      actorRole = actorRoleOrActor as UserRole;
    }

    if (actorId && targetUserId === actorId.toString()) {
      throw new ForbiddenException(
        'Không thể tự thay đổi vai trò của chính mình',
      );
    }

    const targetUser = await this.userModel.findById(targetUserId).exec();
    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    // Protect SUPER_ADMIN
    if (
      targetUser.role === UserRole.SUPER_ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        'Chỉ Super Admin mới có quyền chỉnh sửa tài khoản Super Admin',
      );
    }

    // Only SUPER_ADMIN can promote to SUPER_ADMIN
    if (
      newRole === UserRole.SUPER_ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        'Chỉ Super Admin mới có quyền thăng cấp thành Super Admin',
      );
    }

    // Regular ADMIN can only manage STAFF and CUSTOMER roles
    if (actorRole === UserRole.ADMIN) {
      if (
        targetUser.role === UserRole.ADMIN ||
        targetUser.role === UserRole.SUPER_ADMIN
      ) {
        throw new ForbiddenException(
          'Admin không có quyền thay đổi vai trò của quản trị viên khác',
        );
      }
      if (newRole === UserRole.ADMIN || newRole === UserRole.SUPER_ADMIN) {
        throw new ForbiddenException(
          'Chỉ Super Admin mới có quyền gán vai trò Admin hoặc Super Admin',
        );
      }
    }

    const previousRole = targetUser.role;
    const previousRolePermissions = [...(targetUser.permissions || [])];
    targetUser.role = newRole;
    if (newRole !== UserRole.STAFF) {
      targetUser.permissions = [];
    }

    const updated = await targetUser.save();
    this.securityAuditService?.logRoleAssignment({
      actorId: actorId ? String(actorId) : undefined,
      actorRole: typeof actorRole === 'string' ? actorRole : undefined,
      targetUserId,
      newRole,
    });
    await this.auditLogs?.record({
      entityType: AuditEntityType.USER,
      entityId: targetUserId,
      entityLabel: targetUser.fullName,
      action: AuditAction.USER_ROLE_CHANGE,
      actorId: actorId ? String(actorId) : undefined,
      changes: [
        {
          field: 'role',
          label: 'Vai trò',
          before: previousRole,
          after: newRole,
        },
        ...(previousRolePermissions.length && newRole !== UserRole.STAFF
          ? [
              {
                field: 'permissions',
                label: 'Quyền',
                before: previousRolePermissions,
                after: [],
              },
            ]
          : []),
      ],
    });
    return this.sanitizeUser(updated);
  }

  async updatePermissions(
    targetUserId: string,
    permissionsOrDto:
      | StaffPermission[]
      | UpdateUserPermissionsDto
      | { permissions: StaffPermission[] },
    actorRoleOrActor?:
      | UserRole
      | string
      | { role: UserRole | string; _id?: string },
    actorIdParam?: string,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }

    const permissions = Array.isArray(permissionsOrDto)
      ? permissionsOrDto
      : permissionsOrDto.permissions;
    let actorRole = actorRoleOrActor;
    let actorId = actorIdParam;

    if (typeof actorRoleOrActor === 'object' && actorRoleOrActor !== null) {
      actorRole = actorRoleOrActor.role;
      actorId = actorRoleOrActor._id;
    }

    if (actorId && targetUserId === actorId.toString()) {
      throw new ForbiddenException(
        'Không thể tự thay đổi quyền của chính mình',
      );
    }

    const targetUser = await this.userModel.findById(targetUserId).exec();
    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (targetUser.role !== UserRole.STAFF) {
      throw new BadRequestException(
        'Chỉ có thể gán quyền cho tài khoản nhân viên (STAFF)',
      );
    }

    const previousPermissions = [...(targetUser.permissions || [])];
    targetUser.permissions = permissions;
    const updated = await targetUser.save();
    this.securityAuditService?.logPermissionChange({
      actorId: actorId ? String(actorId) : undefined,
      actorRole: typeof actorRole === 'string' ? actorRole : undefined,
      targetUserId,
      previousPermissions,
      newPermissions: [...permissions],
    });
    await this.auditLogs?.record({
      entityType: AuditEntityType.USER,
      entityId: targetUserId,
      entityLabel: targetUser.fullName,
      action: AuditAction.USER_PERMISSIONS_CHANGE,
      actorId: actorId ? String(actorId) : undefined,
      changes: [
        {
          field: 'permissions',
          label: 'Quyền',
          before: previousPermissions,
          after: [...permissions],
        },
      ],
    });
    return this.sanitizeUser(updated);
  }

  async updateStatus(
    targetUserId: string,
    statusOrDto: boolean | UpdateUserStatusDto | { status: boolean },
    actorRoleOrActor:
      | UserRole
      | string
      | { role: UserRole | string; _id?: string },
    actorIdParam?: string,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }

    const status =
      typeof statusOrDto === 'object' && statusOrDto !== null
        ? statusOrDto.status
        : statusOrDto;
    let actorRole: UserRole;
    let actorId = actorIdParam;

    if (typeof actorRoleOrActor === 'object' && actorRoleOrActor !== null) {
      actorRole = actorRoleOrActor.role as UserRole;
      actorId = actorRoleOrActor._id;
    } else {
      actorRole = actorRoleOrActor as UserRole;
    }

    if (actorId && targetUserId === actorId.toString()) {
      throw new ForbiddenException(
        'Không thể tự khóa tài khoản của chính mình',
      );
    }

    const targetUser = await this.userModel.findById(targetUserId).exec();
    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    // Cannot lock SUPER_ADMIN
    if (targetUser.role === UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Không thể khóa tài khoản Super Admin');
    }

    if (
      targetUser.role === UserRole.ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        'Chỉ Super Admin mới có quyền khóa tài khoản Admin',
      );
    }

    const previousStatus = targetUser.status;
    targetUser.status = status;
    const updated = await targetUser.save();
    this.securityAuditService?.logAccountStatusChange({
      actorId: actorId ? String(actorId) : undefined,
      actorRole: typeof actorRole === 'string' ? actorRole : undefined,
      targetUserId,
      status,
    });
    await this.auditLogs?.record({
      entityType: AuditEntityType.USER,
      entityId: targetUserId,
      entityLabel: targetUser.fullName,
      action: status ? AuditAction.USER_UNLOCK : AuditAction.USER_LOCK,
      actorId: actorId ? String(actorId) : undefined,
      changes: [
        {
          field: 'status',
          label: 'Trạng thái',
          before: previousStatus,
          after: status,
        },
      ],
    });
    return this.sanitizeUser(updated);
  }

  async deleteUser(
    targetUserId: string,
    actorRoleOrActor:
      | UserRole
      | string
      | { role: UserRole | string; _id?: string },
    actorIdParam?: string,
  ): Promise<{ success: boolean; message: string }> {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('ID người dùng không đúng định dạng');
    }

    let actorRole = actorRoleOrActor;
    let actorId = actorIdParam;

    if (typeof actorRoleOrActor === 'object' && actorRoleOrActor !== null) {
      actorRole = actorRoleOrActor.role;
      actorId = actorRoleOrActor._id;
    }

    if (actorId && targetUserId === actorId.toString()) {
      throw new ForbiddenException('Không thể tự xóa tài khoản của chính mình');
    }

    const targetUser = await this.userModel.findById(targetUserId).exec();
    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (targetUser.role === UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Không thể xóa tài khoản Super Admin');
    }

    if (
      targetUser.role === UserRole.ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        'Chỉ Super Admin mới có quyền xóa tài khoản Admin',
      );
    }

    await this.userModel.findByIdAndDelete(targetUserId).exec();
    this.securityAuditService?.logAccountDeleted({
      actorId: actorId ? String(actorId) : undefined,
      actorRole: typeof actorRole === 'string' ? actorRole : undefined,
      targetUserId,
      email: targetUser.email,
      targetRole: targetUser.role,
    });
    await this.auditLogs?.record({
      entityType: AuditEntityType.USER,
      entityId: targetUserId,
      entityLabel: targetUser.fullName,
      action: AuditAction.USER_DELETE,
      actorId: actorId ? String(actorId) : undefined,
      changes: [
        {
          field: 'role',
          label: 'Vai trò',
          before: targetUser.role,
          after: null,
        },
      ],
    });
    return { success: true, message: 'Xóa tài khoản thành công' };
  }

  // ── Loyalty and Wishlist methods ──

  async getWishlist(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .populate({
        path: 'wishlist',
        match: { isDeleted: { $ne: true } },
        select:
          'name slug description price discountPrice stock images brand sku rating sold status isFeatured',
      })
      .exec();

    if (!user) throw new NotFoundException('User not found');

    const validProducts = (user.wishlist || []).filter((p: any) => p && p._id);
    const validIds = validProducts.map((p: any) => p._id.toString());

    // Clean up any stale/deleted references from wishlist
    if (user.wishlist && user.wishlist.length !== validProducts.length) {
      await this.userModel.findByIdAndUpdate(userId, {
        wishlist: validProducts.map((p: any) => p._id),
      });
    }

    return {
      products: validProducts,
      ids: validIds,
      total: validProducts.length,
    };
  }

  async toggleWishlist(userId: string, productId: string) {
    if (!Types.ObjectId.isValid(productId)) {
      throw new BadRequestException('ID sản phẩm không hợp lệ');
    }

    const user = await this.findById(userId);
    const wishlist = (user.wishlist || []).map((id) => id.toString());
    const index = wishlist.indexOf(productId);
    let isInWishlist = false;

    if (index > -1) {
      wishlist.splice(index, 1);
      isInWishlist = false;
    } else {
      wishlist.push(productId);
      isInWishlist = true;
    }

    const objectIdList = wishlist.map((id) => new Types.ObjectId(id));
    await this.userModel.findByIdAndUpdate(userId, { wishlist: objectIdList });

    return {
      wishlist,
      isInWishlist,
      total: wishlist.length,
    };
  }

  async removeFromWishlist(userId: string, productId: string) {
    if (!Types.ObjectId.isValid(productId)) {
      throw new BadRequestException('ID sản phẩm không hợp lệ');
    }

    const user = await this.findById(userId);
    const wishlist = (user.wishlist || [])
      .map((id) => id.toString())
      .filter((id) => id !== productId);

    const objectIdList = wishlist.map((id) => new Types.ObjectId(id));
    await this.userModel.findByIdAndUpdate(userId, { wishlist: objectIdList });

    return {
      wishlist,
      isInWishlist: false,
      total: wishlist.length,
    };
  }

  async moveToCart(userId: string, productId: string) {
    if (!Types.ObjectId.isValid(productId)) {
      throw new BadRequestException('ID sản phẩm không hợp lệ');
    }

    // Add to cart if CartService is available
    if (this.cartService) {
      await this.cartService.addToCart(userId, { productId, quantity: 1 });
    }

    // Remove from wishlist
    await this.removeFromWishlist(userId, productId);

    return {
      success: true,
      message: 'Đã chuyển sản phẩm vào giỏ hàng thành công',
    };
  }

  async addLoyaltyPoints(
    userId: string,
    points: number,
    session?: ClientSession,
  ): Promise<{
    user: UserDocument;
    tierUpgraded: boolean;
    newTier: string;
    oldTier: string;
  } | null> {
    const query = this.userModel.findById(userId);
    if (session) query.session(session);
    const user = await query.exec();
    if (!user) return null;

    const oldTier = user.loyaltyTier || LoyaltyTier.BRONZE;
    const currentPoints = user.loyaltyPoints || 0;
    const newPoints = currentPoints + points;

    let newTier: LoyaltyTier = LoyaltyTier.BRONZE;
    if (newPoints >= 10000) newTier = LoyaltyTier.DIAMOND;
    else if (newPoints >= 5000) newTier = LoyaltyTier.GOLD;
    else if (newPoints >= 2000) newTier = LoyaltyTier.SILVER;
    else newTier = LoyaltyTier.BRONZE;

    const tierHierarchy = [
      LoyaltyTier.BRONZE,
      LoyaltyTier.SILVER,
      LoyaltyTier.GOLD,
      LoyaltyTier.DIAMOND,
    ];
    const oldIndex = tierHierarchy.indexOf(oldTier);
    const newIndex = tierHierarchy.indexOf(newTier);
    const tierUpgraded = newIndex > oldIndex;

    user.loyaltyPoints = newPoints;
    user.loyaltyTier = newTier;
    const savedUser = await user.save(session ? { session } : undefined);

    return {
      user: savedUser,
      tierUpgraded,
      newTier,
      oldTier,
    };
  }

  async deductLoyaltyPoints(
    userId: string,
    points: number,
    session?: ClientSession,
  ): Promise<UserDocument | null> {
    const query = this.userModel.findById(userId);
    if (session) query.session(session);
    const user = await query.exec();
    if (!user) return null;
    user.loyaltyPoints = Math.max(0, (user.loyaltyPoints || 0) - points);
    return user.save(session ? { session } : undefined);
  }

  /**
   * PRODUCT-01: Atomically spends loyalty points with anti-double-spending guard.
   * Checks that the user has at least `points` before decrementing.
   */
  async spendLoyaltyPoints(
    userId: string,
    points: number,
    session?: ClientSession,
  ): Promise<UserDocument | null> {
    if (points <= 0) return this.findById(userId);
    const query = this.userModel.findOneAndUpdate(
      {
        _id: userId,
        loyaltyPoints: { $gte: points },
      },
      {
        $inc: { loyaltyPoints: -points },
      },
      { returnDocument: 'after' },
    );
    if (session) query.session(session);
    return await query.exec();
  }

  /**
   * PRODUCT-01: Refunds spent loyalty points when an order is CANCELLED or RETURNED.
   */
  async refundLoyaltyPoints(
    userId: string,
    points: number,
    session?: ClientSession,
  ): Promise<UserDocument | null> {
    if (points <= 0) return this.findById(userId);
    const query = this.userModel.findOneAndUpdate(
      { _id: userId },
      {
        $inc: { loyaltyPoints: points },
      },
      { returnDocument: 'after' },
    );
    if (session) query.session(session);
    return await query.exec();
  }

  async getLoyaltyInfo(userId: string) {
    const user = await this.findById(userId);
    const currentTier = user.loyaltyTier || LoyaltyTier.BRONZE;
    const currentPoints = user.loyaltyPoints || 0;

    const tiers = [
      { tier: LoyaltyTier.BRONZE, minPoints: 0, discountPercent: 0 },
      { tier: LoyaltyTier.SILVER, minPoints: 2000, discountPercent: 5 },
      { tier: LoyaltyTier.GOLD, minPoints: 5000, discountPercent: 10 },
      { tier: LoyaltyTier.DIAMOND, minPoints: 10000, discountPercent: 15 },
    ];

    let nextTier = null;
    let pointsToNextTier = 0;

    const currentTierIndex = tiers.findIndex((t) => t.tier === currentTier);
    if (currentTierIndex !== -1 && currentTierIndex < tiers.length - 1) {
      nextTier = tiers[currentTierIndex + 1];
      pointsToNextTier = Math.max(0, nextTier.minPoints - currentPoints);
    }

    return {
      points: currentPoints,
      tier: currentTier,
      tiers,
      nextTier: nextTier ? nextTier.tier : null,
      pointsToNextTier,
    };
  }
}

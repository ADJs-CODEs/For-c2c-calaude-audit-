import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  Default,
  AllowNull,
  CreatedAt,
} from "sequelize-typescript";

export type AuditAction =
  | "ROLE_CHANGE"
  | "DOCUMENT_ACCESS"
  | "DOCUMENT_DELETE"
  | "DOCUMENT_PERMANENT_DELETE"
  | "PAYMENT_CAPTURED"
  | "PAYMENT_FAILED"
  | "PAYMENT_REFUNDED"
  | "ADMIN_API_ACCESS"
  | "USER_LOGIN"
  | "USER_REGISTER"
  | "PASSWORD_RESET"
  | "PROFILE_UPDATE";

@Table({
  tableName: "audit_logs",
  timestamps: false,
})
export class AuditLogCustomer extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  id!: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  actorId!: string;

  @AllowNull(true)
  @Column(DataType.STRING)
  actorEmail?: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  action!: AuditAction;

  @AllowNull(true)
  @Column(DataType.JSONB)
  metadata?: Record<string, any>;

  @AllowNull(true)
  @Column(DataType.STRING)
  ipAddress?: string;

  @AllowNull(true)
  @Column(DataType.STRING)
  userAgent?: string;

  @CreatedAt
  @Column(DataType.DATE)
  createdAt!: Date;
}
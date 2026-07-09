import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  Default,
  AllowNull,
  CreatedAt,
  UpdatedAt,
} from "sequelize-typescript";

/**
 * InterviewPrepPromptCategory Model
 * Stores categories for interview preparation prompts
 */
@Table({
  tableName: "interview_prep_prompt_categories",
  timestamps: true,
  indexes: [
    {
      name: "idx_interview_prep_prompt_category_title",
      fields: ["title"],
    },
    {
      name: "idx_interview_prep_prompt_category_index",
      fields: ["index"],
    },
  ],
})
export class InterviewPrepPromptCategory extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  id!: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  title!: string;

  @AllowNull(false)
  @Default([])
  @Column(DataType.JSONB)
  prompts!: Array<string>;

  @AllowNull(false)
  @Column(DataType.INTEGER)
  index!: number;

  @Column(DataType.UUID)
  current?: string;

  @CreatedAt
  createdAt!: Date;

  @UpdatedAt
  updatedAt!: Date;
}

/**
 * InterviewPrepCheckCVPromptCategory Model
 * 
 * Stores categories for interview preparation prompts with CV check functionality
 */
@Table({
  tableName: "interview_prep_check_cv_prompt_categories",
  timestamps: true,
  indexes: [
    {
      name: "idx_interview_prep_check_cv_prompt_category_title",
      fields: ["title"],
    },
    {
      name: "idx_interview_prep_check_cv_prompt_category_index",
      fields: ["index"],
    },
  ],
})
export class InterviewPrepCheckCVPromptCategory extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  id!: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  title!: string;

  @AllowNull(false)
  @Default([])
  @Column(DataType.JSONB)
  prompts!: Array<string>;

  @AllowNull(false)
  @Column(DataType.INTEGER)
  index!: number;

  @Column(DataType.UUID)
  current?: string;

  @AllowNull(false)
  @Default("question")
  @Column(DataType.ENUM("question", "answer", "check"))
  mode!: "question" | "answer" | "check";

  @CreatedAt
  createdAt!: Date;

  @UpdatedAt
  updatedAt!: Date;
}
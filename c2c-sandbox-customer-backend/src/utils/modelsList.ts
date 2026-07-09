import { JCTrigger } from "../models/v1/jctrigger.model";
import { Aggregator } from "../models/v1/aggregator.model";
import { Application } from "../models/v1/application.model";
import { ApplicationSummary } from "../models/v1/customer-summary.model";
import BlacklistedToken from "../models/v1/blacklistedToken.model";
import { CustomerService } from "../models/v1/customer-service.model";
import { Feature } from "../models/v1/feature.model";
import { InterviewPrepQuestionAnswer } from "../models/v1/interview-prep.model";
import { Location } from "../models/v1/location.model";
import OTPToken from "../models/v1/otpToken.model";
import { Partner } from "../models/v1/partner.model";
import { Plan } from "../models/v1/plan.model";
import { Profile } from "../models/v1/profile.model";
import { Referrer } from "../models/v1/referrer.model";
import { Resource } from "../models/v1/resources.model";
import { SalesConsultant } from "../models/v1/sales-consultant.model";
import { Session } from "../models/v1/session.model";
import { Upload } from "../models/v1/upload.model";
import { UploadRecycle } from "../models/v1/upload-recycle.model";
import { UserPermission } from "../models/v1/user-permissions.model";
import { User } from "../models/v1/user.model";
import { Credentials } from "../models/v1/credentials.model";
import { Schedule } from "../models/v1/schedule.model";
import { ClientAvailability } from "../models/v1/client-availability.model";
import { InterviewPrepEvidence } from "../models/v1/interview-prep-evidence.model";
import { Message } from "../models/v1/message.model";
import { Chat } from "../models/v1/chat.model";
import { SupportConversation } from "../models/v1/chat-message.model";
import { SupportSession } from "../models/v1/support-session.model";
import { CvRevamp } from "../models/v1/cv-revamp.model";
import { VCSPrompt } from "../models/v1/keyword-population.model";
import { VCS } from "../models/v1/keyword-population.model";
import { Setting } from "../models/v1/settings.model";
import { InterviewPrepPromptCategory } from "../models/v1/interview-prep-category.model";
import { InterviewPrepCheckCVPromptCategory } from "../models/v1/interview-prep-category.model";
import { UserPreferenceHistory } from "../models/v1/user-preference-history.model";
import { MissingInfoRequest } from "../models/v1/missing-info-request.model";
import { AuditLogCustomer } from "../models/v1/audit-log.model";

export const modelList = [
  User,
  AuditLogCustomer,
  Credentials,
  UserPermission,
  Profile,
  OTPToken,
  Plan,
  Feature,
  Location,
  Aggregator,
  Application,
  ApplicationSummary,
  CustomerService,
  InterviewPrepQuestionAnswer,
  Partner,
  Referrer,
  Resource,
  SalesConsultant,
  Session,
  Upload,
  UploadRecycle,
  JCTrigger,
  BlacklistedToken,
  Schedule,
  ClientAvailability,
  InterviewPrepEvidence,
  Message,
  Chat,
  SupportSession,
  SupportConversation,
  CvRevamp,
  VCSPrompt,
  VCS,
  Setting,
  InterviewPrepPromptCategory,
  InterviewPrepCheckCVPromptCategory,
  UserPreferenceHistory,
  MissingInfoRequest,
];

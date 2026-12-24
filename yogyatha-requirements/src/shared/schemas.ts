import { z } from 'zod';
import type {
  AuditEntry,
  CallNote,
  FieldDefinition,
  FormConfigRecord,
  FormDefinition,
  ListOptionRecord,
  ListRecord,
  PhotoRef,
  Requirement,
  UserRecord,
} from './types';
import { isValidMapLink, mobileError, normaliseMobile } from './validation';

export const partySchema = z.enum(['buyer', 'seller', 'builder']);
export const roleSchema = z.enum(['staff', 'admin']);
export const waitingOnSchema = z.enum(['team', 'customer', 'md', 'none']);

export const baseRecordShape = {
  id: z.string().min(1),
  version: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
  deletedAt: z.string().optional(),
  deletedBy: z.string().optional(),
};

/** The error text is the one from the design: "This number has only 8 digits. A mobile number needs 10." */
const checkMobile = (value: string, ctx: z.RefinementCtx) => {
  const message = mobileError(value);
  if (message) ctx.addIssue({ code: 'custom', message });
};
const mobile = z.string().superRefine(checkMobile);
const optionalMobile = z
  .string()
  .optional()
  .superRefine((v, ctx) => {
    if (v) checkMobile(v, ctx);
  });

/** Stored as 10 digits, no spaces. */
const storedMobile = mobile.transform(normaliseMobile);
const storedOptionalMobile = optionalMobile.transform((v) => (v ? normaliseMobile(v) : undefined));

/** A calendar day, YYYY-MM-DD. */
export const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export const requirementSchema = z.object({
  ...baseRecordShape,
  number: z.string().min(1),
  createdBy: z.string().optional(),
  party: partySchema,
  name: z.string().min(1),
  locationText: z.string(),
  locationId: z.string().optional(),
  gpsUrl: z.string().optional(),
  builderText: z.string().optional(),
  builderId: z.string().optional(),
  contact: mobile,
  altContact: optionalMobile,
  stage: z.string().min(1),
  waitingOn: waitingOnSchema,
  handledBy: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
  formVersion: z.number().int().min(0),
  followUpOn: z.string().regex(dayPattern).optional(),
  importId: z.string().optional(),
  importFile: z.string().optional(),
}) satisfies z.ZodType<Requirement>;

/** What the form sends when the user presses Save changes. Everything the server stamps is left out. */
export const requirementValuesSchema = z.object({
  party: partySchema,
  name: z.string().trim().min(1, 'Name is required'),
  locationText: z.string().trim().min(1, 'Location is required'),
  locationId: z.string().optional(),
  gpsUrl: z
    .string()
    .optional()
    .refine((v) => !v || isValidMapLink(v), 'Enter a map link or coordinates like 12.98, 80.21'),
  builderText: z.string().optional(),
  builderId: z.string().optional(),
  contact: storedMobile,
  altContact: storedOptionalMobile,
  stage: z.string().min(1),
  waitingOn: waitingOnSchema.optional(),
  handledBy: z.string().min(1),
  data: z.record(z.string(), z.unknown()).default({}),
  formVersion: z.number().int().min(0).default(0),
  /** Empty means no follow-up date. */
  followUpOn: z.union([z.literal(''), z.string().regex(dayPattern, 'Choose a date')]).optional(),
});
export type RequirementValues = z.infer<typeof requirementValuesSchema>;
export type RequirementValuesInput = z.input<typeof requirementValuesSchema>;

/** A draft can be incomplete. Only the types are checked. */
export const requirementDraftSchema = z.object({
  party: partySchema.optional(),
  name: z.string().optional(),
  locationText: z.string().optional(),
  locationId: z.string().optional(),
  gpsUrl: z.string().optional(),
  builderText: z.string().optional(),
  builderId: z.string().optional(),
  contact: z.string().optional(),
  altContact: z.string().optional(),
  stage: z.string().optional(),
  waitingOn: waitingOnSchema.optional(),
  handledBy: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  formVersion: z.number().int().min(0).optional(),
  followUpOn: z.string().optional(),
  /** Call notes typed on a record that is not saved yet. They are added when the record is shared. */
  pendingNotes: z
    .array(z.object({ callWith: partySchema, body: z.string(), notedAt: z.string() }))
    .optional(),
  /** Pictures added to a record that is not saved yet. Their files wait on this PC. They become photos when the record is shared. */
  pendingPhotos: z.array(z.object({ id: z.string(), caption: z.string() })).optional(),
});
export type RequirementDraft = z.infer<typeof requirementDraftSchema>;

export const callNoteSchema = z.object({
  ...baseRecordShape,
  requirementId: z.string(),
  callWith: partySchema,
  body: z.string().min(1),
  notedAt: z.string(),
}) satisfies z.ZodType<CallNote>;

export const photoRefSchema = z.object({
  ...baseRecordShape,
  requirementId: z.string(),
  caption: z.string(),
  driveFileId: z.string(),
  thumbDriveFileId: z.string().optional(),
  position: z.number().int(),
}) satisfies z.ZodType<PhotoRef>;

export const userRecordSchema = z.object({
  ...baseRecordShape,
  name: z.string(),
  team: z.string(),
  role: roleSchema,
  email: z.string(),
  active: z.boolean(),
}) satisfies z.ZodType<UserRecord>;

export const listRecordSchema = z.object({
  ...baseRecordShape,
  key: z.string(),
  name: z.string(),
  allowNew: z.boolean(),
  mode: z.enum(['fixed', 'autoMatch']),
}) satisfies z.ZodType<ListRecord>;

export const listOptionSchema = z.object({
  ...baseRecordShape,
  listKey: z.string(),
  label: z.string().min(1),
  value: z.string().min(1),
  position: z.number().int(),
  status: z.enum(['active', 'pending', 'archived']),
  aliases: z.array(z.string()),
  meta: z.record(z.string(), z.unknown()),
}) satisfies z.ZodType<ListOptionRecord>;

export const inputTypeSchema = z.enum([
  'shortText',
  'longText',
  'number',
  'priceRange',
  'mobile',
  'dropdown',
  'autoMatch',
  'mapLink',
  'date',
  'yesNo',
  'photos',
  'file',
  'partySwitch',
  'chips',
  'multiField',
]);

export const fieldDefinitionSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  input: inputTypeSchema,
  hint: z.string().optional(),
  prefix: z.string().optional(),
  required: z.boolean(),
  shown: z.boolean(),
  locked: z.boolean().optional(),
  listKey: z.string().optional(),
  allowNew: z.boolean().optional(),
  rules: z
    .object({
      digits: z.number().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      pattern: z.string().optional(),
    })
    .optional(),
  showInList: z.boolean().optional(),
  aiSearchable: z.boolean().optional(),
  storeIn: z.enum(['column', 'data', 'none']),
  columnName: z.string().optional(),
  group: z.string().optional(),
  groupLabel: z.string().optional(),
}) satisfies z.ZodType<FieldDefinition>;

export const formDefinitionSchema = z.object({
  party: partySchema,
  version: z.number().int().min(0),
  fields: z.array(fieldDefinitionSchema),
}) satisfies z.ZodType<FormDefinition>;

export const formConfigSchema = z.object({
  ...baseRecordShape,
  party: partySchema,
  published: formDefinitionSchema,
  draft: formDefinitionSchema.nullable(),
  publishedAt: z.string(),
  publishedBy: z.string(),
}) satisfies z.ZodType<FormConfigRecord>;

export const auditEntrySchema = z.object({
  ...baseRecordShape,
  at: z.string(),
  userId: z.string(),
  computerId: z.string(),
  action: z.enum(['create', 'update', 'delete', 'restore', 'purge', 'publishForm', 'export']),
  entity: z.string(),
  entityId: z.string(),
  summary: z.string(),
}) satisfies z.ZodType<AuditEntry>;

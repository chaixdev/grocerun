import { z } from "zod";

export const CreateListSchema = z.object({
  storeId: z.string().min(1, "Store ID is required"),
  name: z.string().optional(),
});

export type CreateListDto = z.infer<typeof CreateListSchema>;

export const UpdateItemSchema = z.object({
  itemId: z.string().min(1, "Item ID is required"),
  name: z.string().min(1, "Name is required"),
  sectionId: z.string().optional(),
  defaultUnit: z.string().optional(),
  note: z.string().optional(),
});

export type UpdateItemDto = z.infer<typeof UpdateItemSchema>;

export const SearchItemsSchema = z.object({
  storeId: z.string().min(1, "Store ID is required"),
  query: z.string().min(1),
});

export type SearchItemsDto = z.infer<typeof SearchItemsSchema>;

export const GetTopItemsSchema = z.object({
  storeId: z.string().min(1, "Store ID is required"),
  limit: z.number().min(1).max(20).default(5),
  threshold: z.number().min(0).default(1),
});

export type GetTopItemsDto = z.infer<typeof GetTopItemsSchema>;

// Lists Domain
export const AddItemSchema = z.object({
  listId: z.string(),
  name: z.string().min(1),
  sectionId: z.string().nullable().optional(),
  quantity: z.number().min(0.1).default(1),
  unit: z.string().optional(),
  itemId: z.string().min(1).optional(),
  listItemId: z.string().min(1).optional(),
  idempotentMerge: z.boolean().optional(),
});

export type AddItemDto = z.infer<typeof AddItemSchema>;

// Nested REST route body: listId comes from the URL path.
export const AddListItemSchema = AddItemSchema.omit({ listId: true });

export type AddListItemDto = z.infer<typeof AddListItemSchema>;

export const UpdateListItemSchema = z.object({
  isChecked: z.boolean().optional(),
  quantity: z.number().min(0.1, "Quantity must be at least 0.1").optional(),
  unit: z.string().nullable().optional(),
  purchasedQuantity: z.number().nullable().optional(),
});

export type UpdateListItemDto = z.infer<typeof UpdateListItemSchema>;

export const ToggleItemSchema = z.object({
  listItemId: z.string().min(1, "Item ID is required"),
  isChecked: z.boolean(),
  purchasedQuantity: z.number().optional(),
});

export type ToggleItemDto = z.infer<typeof ToggleItemSchema>;

export const UpdateQuantitySchema = z.object({
  listItemId: z.string().min(1, "Item ID is required"),
  quantity: z.number().min(0.1, "Quantity must be at least 0.1"),
  unit: z.string().optional(),
});

export type UpdateQuantityDto = z.infer<typeof UpdateQuantitySchema>;

export const RemoveItemSchema = z.object({
  listItemId: z.string().min(1, "Item ID is required"),
});

export type RemoveItemDto = z.infer<typeof RemoveItemSchema>;

export const ListIdSchema = z.object({
  listId: z.string().min(1, "List ID is required"),
});

export type ListIdDto = z.infer<typeof ListIdSchema>;

// Sections Domain
export const CreateSectionSchema = z.object({
  name: z.string().min(1, "Name is required"),
  storeId: z.string().min(1, "Store ID is required"),
  order: z.number().optional(),
});

export type CreateSectionDto = z.infer<typeof CreateSectionSchema>;

export const UpdateSectionSchema = z.object({
  id: z.string().min(1, "ID is required"),
  name: z.string().min(1, "Name is required"),
});

export type UpdateSectionDto = z.infer<typeof UpdateSectionSchema>;

export const DeleteSectionSchema = z.object({
  id: z.string().min(1, "ID is required"),
});

export type DeleteSectionDto = z.infer<typeof DeleteSectionSchema>;

export const ReorderSectionsSchema = z.object({
  storeId: z.string().min(1, "Store ID is required"),
  orderedIds: z.array(z.string().min(1)).min(1),
});

export type ReorderSectionsDto = z.infer<typeof ReorderSectionsSchema>;

// Stores Domain
export const CreateStoreSchema = z.object({
  name: z.string().min(1, "Name is required"),
  location: z.string().optional(),
  householdId: z.string().min(1, "Household ID is required"),
});

export type CreateStoreDto = z.infer<typeof CreateStoreSchema>;

export const UpdateStoreSchema = z.object({
  name: z.string().min(1, "Name is required"),
  location: z.string().optional(),
  imageUrl: z.string().optional(),
});

export type UpdateStoreDto = z.infer<typeof UpdateStoreSchema>;

// Households Domain
export const CreateHouseholdSchema = z.object({
  name: z.string().min(1, "Name is required"),
});

export type CreateHouseholdDto = z.infer<typeof CreateHouseholdSchema>;

export const UpdateHouseholdSchema = z.object({
  name: z.string().min(1, "Name is required"),
});

export type UpdateHouseholdDto = z.infer<typeof UpdateHouseholdSchema>;

export const RemoveMemberParamsSchema = z.object({
  id: z.string().min(1, "Household ID is required"),
  memberUserId: z.string().min(1, "Member user ID is required"),
});
export type RemoveMemberParamsDto = z.infer<typeof RemoveMemberParamsSchema>;

// Invitations Domain
export const CreateInvitationSchema = z.object({
  householdId: z.string().min(1, "Household ID is required"),
});

export type CreateInvitationDto = z.infer<typeof CreateInvitationSchema>;

export const JoinHouseholdSchema = z.object({
  token: z.string().min(1, "Token is required"),
});

export type JoinHouseholdDto = z.infer<typeof JoinHouseholdSchema>;

export const RevokeInvitationSchema = z.object({
  invitationId: z.string().min(1, "Invitation ID is required"),
});

export type RevokeInvitationDto = z.infer<typeof RevokeInvitationSchema>;

// Users Domain
export const UpdateProfileSchema = z.object({
  name: z.string().min(1, "Name is required"),
  image: z.string().optional(),
});

export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>;

// ---------------------------------------------------------------------------
// Sync — Pull params
// ---------------------------------------------------------------------------

export const SyncPullParamsSchema = z.object({
  updatedAt: z.string().datetime().optional(),
  id: z.string().optional(),
  batchSize: z.string()
    .regex(/^\d+$/, "batchSize must be a positive integer")
    .optional(),
});

export type SyncPullParamsDto = z.infer<typeof SyncPullParamsSchema>;

// ---------------------------------------------------------------------------
// Sync — Push list item document (per-row newDocumentState shape)
// ---------------------------------------------------------------------------

export const SyncPushListItemSchema = z.object({
  id: z.string().min(1),
  listId: z.string().min(1),
  itemId: z.string().min(1),
  isChecked: z.boolean(),
  quantity: z.number().int().min(0),
  unit: z.string().optional().nullable(),
  purchasedQuantity: z.number().int().optional().nullable(),
  updatedAt: z.string().datetime(),
  _deleted: z.boolean().optional(),
});

export type SyncPushListItemDto = z.infer<typeof SyncPushListItemSchema>;

// ---------------------------------------------------------------------------
// Sync — Push item document (per-row newDocumentState shape)
// ---------------------------------------------------------------------------

export const SyncPushItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  storeId: z.string().min(1),
  sectionId: z.string().optional().nullable(),
  defaultUnit: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
  purchaseCount: z.number().int().min(0).optional(),
  lastPurchased: z.string().datetime().optional().nullable(),
  updatedAt: z.string().datetime(),
  _deleted: z.boolean().optional(),
});

export type SyncPushItemDto = z.infer<typeof SyncPushItemSchema>;

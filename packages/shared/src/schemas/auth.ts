import { z } from 'zod';
import { emailSchema, optionalText, passwordSchema, personNameSchema, timeZoneSchema } from './common.js';

const tokenSchema = z.string().trim().min(20, 'Invalid or expired link').max(256, 'Invalid or expired link');

export const registerSchema = z.strictObject({
  firstName: personNameSchema,
  lastName: personNameSchema,
  email: emailSchema,
  password: passwordSchema,
  organizationName: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(80, 'Use at most 80 characters')
    .refine((v) => !/[<>]/.test(v), 'Contains invalid characters'),
});

export const loginSchema = z.strictObject({
  email: emailSchema,
  // Don't apply the password policy on login: old passwords must still work.
  password: z.string().min(1, 'Password is required').max(128),
});

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });

export const resetPasswordSchema = z.strictObject({ token: tokenSchema, password: passwordSchema });

export const verifyEmailSchema = z.strictObject({ token: tokenSchema });

export const acceptInviteSchema = z.strictObject({
  token: tokenSchema,
  firstName: personNameSchema,
  lastName: personNameSchema,
  password: passwordSchema,
});

export const inviteTokenParamsSchema = z.strictObject({ token: tokenSchema });

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password you have not used here',
  });

export const updateProfileSchema = z.strictObject({
  firstName: personNameSchema.optional(),
  lastName: personNameSchema.optional(),
  title: optionalText(80),
  phone: optionalText(32),
  timezone: timeZoneSchema.nullable().optional(),
});

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
export type AcceptInviteInput = z.input<typeof acceptInviteSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

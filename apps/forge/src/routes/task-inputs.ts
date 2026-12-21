import { executorTypes, taskCollaborationModes } from "@forge/db";
import { z } from "zod";
import { isLocalPreview } from "../workspace/task-preview.js";

export const strategySchema = z.enum(["quick", "plan", "loop", "pair", "analysis"]);
export const taskEnvironment = {
  snapshot: z.boolean().optional(),
  setupCommand: z.string().trim().optional(),
  previewUrl: z.string().trim().refine(value => !value || isLocalPreview(value)).optional(),
  previewSelector: z.string().trim().optional()
};

export const taskCollaboratorSchema = z.object({
  executorType: z.enum(executorTypes),
  id: z.string().trim().min(1).optional(),
  label: z.string().trim().min(1).optional(),
  localCliPreset: z.string().trim().nullable().optional(),
  modelConfigId: z.string().trim().nullable().optional(),
  role: z.string().trim().nullable().optional()
});

export const createDirectTaskSchema = z.object({
  ...taskEnvironment,
  strategy: strategySchema.default("quick"),
  isolated: z.boolean().default(false),
  body: z.string().trim().min(1),
  collaborationMode: z.enum(taskCollaborationModes).optional(),
  collaborators: z.array(taskCollaboratorSchema).optional(),
  executorType: z.enum(executorTypes).optional(),
  localCliPreset: z.string().trim().nullable().optional(),
  projectId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().min(1),
  verifyCommands: z.array(z.string().trim().min(1)).optional()
});

export const updateDirectTaskSchema = z.object({
  body: z.string().trim().min(1).optional(),
  collaborationMode: z.enum(taskCollaborationModes).optional(),
  collaborators: z.array(taskCollaboratorSchema).optional(),
  executorType: z.enum(executorTypes).optional(),
  localCliPreset: z.string().trim().nullable().optional(),
  title: z.string().trim().min(1).optional(),
  verifyCommands: z.array(z.string().trim().min(1)).optional()
});

export const runDirectTaskSchema = z.object({
  consumePending: z.boolean().optional(),
  collaborationMode: z.enum(taskCollaborationModes).optional(),
  collaborators: z.array(taskCollaboratorSchema).optional(),
  executorType: z.enum(executorTypes).optional(),
  feedback: z.string().trim().optional(),
  localCliPreset: z.string().trim().nullable().optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  verifyCommands: z.array(z.string().trim().min(1)).optional()
});

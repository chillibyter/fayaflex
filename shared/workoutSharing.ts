import { z } from "zod";

export const workoutShareCandidateSchema = z.object({
  id: z.string(),
  workoutType: z.string(),
  durationMinutes: z.number().nullable(),
  calories: z.number().nullable(),
  content: z.string(),
  occurredAt: z.string().datetime(),
});
export const workoutShareSuggestionSchema = z.object({ candidate: workoutShareCandidateSchema.nullable() });
export const workoutShareResultSchema = z.object({ id: z.string(), created: z.boolean() });
export type WorkoutShareCandidate = z.infer<typeof workoutShareCandidateSchema>;

export function workoutSharePrompt(workout: WorkoutShareCandidate) {
  const type = workout.workoutType.replace(/_/g, " ").trim();
  const stats = [
    workout.durationMinutes && workout.durationMinutes > 0 ? `${workout.durationMinutes} min` : null,
    workout.calories && workout.calories > 0 ? `${workout.calories} cal` : null,
  ].filter(Boolean).join(", ");
  return `Share your ${type} session${stats ? ` (${stats})` : ""}?`;
}

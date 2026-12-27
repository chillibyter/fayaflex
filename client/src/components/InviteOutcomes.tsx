import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "@/lib/queryClient";

const week = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const outcomes = z
  .array(
    z.union([
      z.object({ week, status: z.literal("unavailable") }),
      z
        .object({
          week,
          status: z.enum(["partial", "pending", "complete"]),
          accepted: z.number().int().nonnegative(),
          replied: z.number().int().nonnegative(),
        })
        .refine((row) => row.replied <= row.accepted),
    ]),
  )
  .length(4);

export default function InviteOutcomes({ owner }: { owner: string }) {
  const report = useQuery({
    queryKey: ["/api/admin/invite-outcomes", owner],
    gcTime: 0,
    retry: false,
    queryFn: async () =>
      outcomes.parse(
        await (await apiRequest("GET", "/api/admin/invite-outcomes")).json(),
      ),
  });
  return (
    <section
      className="space-y-3 rounded-xl p-5"
      style={{ background: "var(--surface)" }}
      aria-label="Team invitation outcomes"
    >
      <h2 className="heading-md">Team invitations and first replies</h2>
      <p className="body-sm">
        By week of joining (Monday, SAST). Each accepted link or code counts
        once per new membership. Replies count joins where another teammate
        commented on the new member’s own timeline post within seven days of
        joining.
      </p>
      {report.isFetching ? (
        <p role="status">Loading invitation outcomes…</p>
      ) : report.isError || !report.data ? (
        <p role="alert">
          Invitation report unavailable.{" "}
          <button className="underline" onClick={() => report.refetch()}>
            Retry
          </button>
        </p>
      ) : (
        <ul className="space-y-3">
          {report.data.map((row) => (
            <li key={row.week} className="border-t pt-2">
              <strong>Week of {row.week}</strong> ·{" "}
              {row.status === "unavailable"
                ? "History unavailable"
                : row.status === "partial"
                  ? "Partial week"
                  : row.status === "pending"
                    ? "Reply window still open"
                    : "Complete"}
              {row.status !== "unavailable" && (
                <p>
                  {row.accepted} accepted · {row.replied} received a first reply
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="body-sm">
        Compare completed weeks only. History starts at the first recorded
        acceptance. Shares aren’t sent invites. Automatic posts, reactions,
        self-replies and platform owners are excluded.
      </p>
    </section>
  );
}

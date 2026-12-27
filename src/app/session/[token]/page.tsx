import { SessionPlayerClient } from "@/components/SessionPlayerClient";

export const dynamic = "force-dynamic";

export default async function SessionPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SessionPlayerClient token={token} />;
}

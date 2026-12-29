import { redirect } from "next/navigation";
import { CustomerDashboardClient } from "@/components/CustomerDashboardClient";
import { getCurrentUser } from "@/lib/user-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/dashboard");
  }
  return <CustomerDashboardClient />;
}

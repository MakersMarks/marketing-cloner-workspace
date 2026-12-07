import { redirect } from "next/navigation";
import { HubApp } from "@/components/hub/HubApp";
import { getCurrentUser } from "@/lib/server/auth";
import { getBootstrap } from "@/lib/server/data";
import type { Bootstrap } from "@/lib/types";
import "./hub/hub.css";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // node:sqlite rows have null prototypes; normalize before crossing the RSC boundary.
  const initialData = JSON.parse(JSON.stringify(getBootstrap(user))) as Bootstrap;
  return <HubApp initialData={initialData} />;
}

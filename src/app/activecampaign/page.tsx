import type { Metadata } from "next";
import { ActiveCampaignPage } from "@/components/sites/activecampaign/ActiveCampaignPage";

export const metadata: Metadata = {
  title: "Marketing automation for any business | ActiveCampaign",
  description:
    "Go beyond marketing automation with ActiveCampaign's autonomous marketing platform.",
};

export default function Page() {
  return <ActiveCampaignPage />;
}

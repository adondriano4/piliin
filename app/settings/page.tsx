import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsManager from "@/components/SettingsManager";
import SuggestionBox from "@/components/SuggestionBox";
import DonateBox from "@/components/DonateBox";
import AccountSettings from "@/components/AccountSettings";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Settings",
  description: "Choose the preferred and excluded keywords Piliin uses to scan OnlineJobs.ph.",
};

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <>
      <SettingsManager user={user} />
      <SuggestionBox user={user} />
      <DonateBox user={user} />
      <AccountSettings initialUser={user} />
    </>
  );
}

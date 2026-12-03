"use client";

import { LogsTab } from "@/components/companion";
import { TopBar } from "@/components/ui";

export default function Logs() {
  return (
    <div>
      <TopBar title="返事の速さと費用" back="/me" />
      <LogsTab />
    </div>
  );
}

import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { FamilyPanel } from "./Family";
import { Ledger } from "./Ledger";
import { startSession } from "./startup";
import { manualOnly, owner } from "./mode";

if (owner) startSession();
export default function Manual() {
  const [initial, first] = useState(owner);
  const [family, select] = useState<{ id: string; name: string; analysisUntil?: number }>();
  if (!manualOnly) throw Error("Manual test build required");
  return (
    <SafeAreaProvider>
      {family ? (
        <Ledger
          family={family.id}
          name={family.name}
          analysisUntil={family.analysisUntil}
          start={false}
          close={() => {
            first(false);
            select(undefined);
          }}
        />
      ) : (
        <FamilyPanel initial={initial} open={select} />
      )}
    </SafeAreaProvider>
  );
}

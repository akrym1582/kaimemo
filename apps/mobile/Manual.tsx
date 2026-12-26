import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { FamilyPanel } from "./Family";
import { Ledger } from "./Ledger";
import { manualOnly } from "./mode";

export default function Manual() {
  const [family, select] = useState<{ id: string; name: string }>();
  if (!manualOnly) throw Error("Manual test build required");
  return (
    <SafeAreaProvider>
      {family ? (
        <Ledger
          family={family.id}
          name={family.name}
          start={false}
          close={() => select(undefined)}
        />
      ) : (
        <FamilyPanel open={select} />
      )}
    </SafeAreaProvider>
  );
}

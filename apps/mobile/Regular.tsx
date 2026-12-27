import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { FamilyPanel } from "./Family";
import { Ledger } from "./Ledger";
import { mode } from "./mode";
import { startSession } from "./startup";

if (mode !== "regular" && mode !== "local") throw Error("Invalid entry");
startSession();
export default function Regular() {
  const [family, select] = useState<{ id: string; name: string }>();
  const [initial, first] = useState(true);
  return (
    <SafeAreaProvider>
      {family ? (
        <Ledger
          family={family.id}
          name={family.name}
          start={false}
          close={() => {
            first(false);
            select(undefined);
          }}
        />
      ) : (
        <FamilyPanel open={select} initial={initial} />
      )}
    </SafeAreaProvider>
  );
}
